#!/usr/bin/env python3
"""End-to-end tests for the website and dashboard, in demo mode (no Firebase needed).

Run from the repo root:
    pip install playwright && python -m playwright install chromium   # once
    python tests/e2e/run.py            # all tests
    python tests/e2e/run.py checkout   # only tests whose name contains "checkout"

It serves public/ on a free local port, opens Chromium and walks through what the shop does every day:
booking online, the booking alert, checkout (cash and split bill), coupons, payslips, the owner's two-step
code, offline checkout, and a keyboard / screen-reader check. Exit code 1 if anything fails.
"""
import asyncio, functools, http.server, os, re, socket, sys, threading, pathlib
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parents[2] / 'public'
DASH = 'r3al-hq-7m2k'

def serve():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]; s.close()
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    h = functools.partial(Quiet, directory=str(ROOT))
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', port), h)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return f'http://127.0.0.1:{port}/'

BASE = serve(); D = BASE + DASH + '/'
TESTS, results = [], []
def t(fn): TESTS.append(fn); return fn
def check(cond, msg):
    if not cond: raise AssertionError(msg)

# ---------- helpers ----------
STORE = "Object.keys(localStorage).find(k=>{try{return localStorage[k].includes('\"public/info\"')}catch(e){return false}})"
async def store_get(pg, prefix):
    return await pg.evaluate(f"""p => {{ const m=new Map(JSON.parse(localStorage[{STORE}])); return [...m].filter(([k])=>k.startsWith(p)).map(([k,v])=>({{_id:k.split('/')[1],...v}})); }}""", prefix)
async def store_edit(pg, js):  # js gets m (Map of the demo database); runs in a second tab so the dashboard hears it
    p2 = await pg.context.new_page(); await p2.goto(BASE + 'terms.html'); await p2.wait_for_timeout(500)
    await p2.evaluate(f"() => {{ const K={STORE}; const m=new Map(JSON.parse(localStorage[K])); {js}; localStorage[K]=JSON.stringify([...m]); }}")
    await p2.close(); await pg.wait_for_timeout(900)
async def sign_in(pg, email):
    await pg.goto(D + 'login.html'); await pg.wait_for_timeout(600)
    await pg.evaluate("localStorage.setItem('rb-demo-user','out')"); await pg.goto(D + 'login.html'); await pg.wait_for_timeout(1000)
    await pg.fill('#si-email', email); await pg.fill('#si-pass', 'x'); await pg.click('#si-form button[type=submit]'); await pg.wait_for_timeout(1600)
    if await pg.locator('#tf-form').count():
        await pg.click('[data-act=tfSend][data-via=email]'); await pg.wait_for_timeout(300)
        code = re.search(r'(\d{6})', await pg.locator('#tf-help').inner_text()).group(1)
        await pg.fill('#tf-code', code); await pg.click('#tf-form button[type=submit]'); await pg.wait_for_timeout(1600)
async def yes(pg):
    await pg.wait_for_selector('.rb-confirm:not([hidden]) [data-rbc=yes]', timeout=3000); await pg.click('.rb-confirm [data-rbc=yes]'); await pg.wait_for_timeout(150)

async def ring_up(pg, n_items=1):
    await pg.goto(D + '#checkout'); await pg.wait_for_timeout(900)
    for i in range(n_items): await pg.locator('[data-act=posAdd]').nth(i).click(); await pg.wait_for_timeout(150)
    sel = pg.locator('select[data-bind="pos.barberId"]').first
    if await sel.count(): await sel.select_option(index=1)
async def latest_sale(pg):
    sales = await store_get(pg, 'sales/'); return sorted(sales, key=lambda s: s.get('at') or 0)[-1]

# ---------- tests ----------
@t
async def booking_online_and_alert(c):
    desk = await c.new_page(); await sign_in(desk, 'airyl@demo.realbarbers'); await desk.goto(D + '#schedule'); await desk.wait_for_timeout(1200)
    await desk.mouse.click(600, 300)
    site = await c.new_page(); await site.goto(BASE); await site.wait_for_timeout(1500)
    r = await site.evaluate("""async () => { const fb = await import('./assets/fb.js'); const i = (await fb.db.doc('public/info').get()).data();
      const svc = i.services.find(s => s.active !== false && !s.addOn) || i.services[0];
      for (let k = 1; k <= 10; k++) { const d = new Date(Date.now() + 8*3600e3 + k*864e5).toISOString().slice(0,10);
        for (const time of ['10:00','11:00','13:00','14:00','15:00','16:00','17:00']) {
          try { return { ok: true, ...(await fb.call('createBooking', { serviceIds: [svc.id], barberId: '', date: d, time, name: 'Test Client', phone: '09171230000', email: 'test@example.com', consent: true, payMethod: 'online' })), d, time }; } catch (e) { if (!/taken|closed|past|available|time/i.test(e.message)) return { ok: false, err: e.message }; } } }
      return { ok: false, err: 'no free time found' }; }""")
    check(r.get('ok'), f"booking failed: {r.get('err')}")
    appt = [a for a in await store_get(site, 'appointments/') if a.get('name') == 'Test Client']
    check(appt and appt[0]['date'] == r['d'], 'booking not saved')
    # paid online in demo → the booking is real: mark it booked from another tab and the desk hears it
    await store_edit(desk, f"const a=m.get('appointments/{appt[0]['_id']}'); a.status='booked'; m.set('appointments/{appt[0]['_id']}', a)")
    await desk.wait_for_timeout(800)
    titles = await desk.locator('.alert-txt b').all_inner_texts()
    check(any('online booking' in x.lower() for x in titles), f'no booking alert, saw {titles}')

@t
async def checkout_cash(c):
    pg = await c.new_page(); await sign_in(pg, 'airyl@demo.realbarbers'); await ring_up(pg)
    await pg.fill('#pos-cash', '1000'); await pg.wait_for_timeout(300)
    await pg.locator('[data-act=posComplete]').click(); await pg.wait_for_timeout(900)
    s = await latest_sale(pg)
    check(s['method'] == 'Cash' and s['cash'] == 1000 and s['total'] > 0, f'bad cash sale {s}')
    check('Change' in await pg.locator('#modal').inner_text(), 'receipt has no change line')

@t
async def checkout_split_bill(c):
    pg = await c.new_page(); await sign_in(pg, 'airyl@demo.realbarbers'); await ring_up(pg)
    await pg.locator('[data-act=posMethod][data-v=Split]').click(); await pg.wait_for_timeout(200)
    check(await pg.locator('[data-act=posComplete]').is_disabled(), 'complete should wait for the cash part')
    await pg.fill('#pos-scash', '100'); await pg.wait_for_timeout(300)
    await pg.locator('[data-act=posComplete]').click(); await pg.wait_for_timeout(900)
    s = await latest_sale(pg)
    check(s['method'] == 'Split' and s['split'][0] == {'m': 'Cash', 'amt': 100} and round(s['split'][0]['amt'] + s['split'][1]['amt'], 2) == round(s['total'] - (s.get('depositCredit') or 0), 2), f'bad split {s}')
    await pg.keyboard.press('Escape'); await pg.goto(D + '#schedule/check'); await pg.wait_for_timeout(900)
    txt = await pg.locator('.daycheck').inner_text()
    check('Cash' in txt and 'GCash' in txt, 'day check missing methods')

@t
async def coupon_used_at_checkout(c):
    pg = await c.new_page(); await sign_in(pg, 'airyl@demo.realbarbers')
    cust = (await store_get(pg, 'customers/'))[0]
    await store_edit(pg, f"const x=m.get('customers/{cust['_id']}'); x.coupons=[...(x.coupons||[]),{{id:'cpTEST',kind:'amount',value:100,note:'Test',used:false}}]; m.set('customers/{cust['_id']}', x)")
    await ring_up(pg)
    await pg.fill('#pos-name', cust['name']); await pg.fill('#pos-phone', cust.get('phone') or ''); await pg.wait_for_timeout(600)
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
    btn = pg.locator('[data-act=posCoupon][data-id=cpTEST]'); check(await btn.count(), 'coupon not offered at checkout')
    await btn.click(); await pg.wait_for_timeout(300)
    await pg.locator('[data-act=posComplete]').click(); await pg.wait_for_timeout(1000)
    s = await latest_sale(pg); check(s.get('discount') == 100 and s.get('couponId') == 'cpTEST', f'coupon not applied {s}')
    x = [k for k in await store_get(pg, 'customers/') if k['_id'] == cust['_id']][0]
    check([cp for cp in x['coupons'] if cp['id'] == 'cpTEST'][0].get('used') is True, 'coupon not marked used')

@t
async def payslips_add_up(c):
    pg = await c.new_page(); await sign_in(pg, 'alex@demo.realbarbers'); await pg.goto(D + '#payroll/slips'); await pg.wait_for_timeout(1500)
    head = await pg.evaluate("""() => [...document.querySelector('.tbl').tHead.rows[0].cells].map(th => th.innerText.trim().toLowerCase())""")
    rows = await pg.evaluate("""() => [...document.querySelector('.tbl').tBodies[0].rows].map(tr => [...tr.cells].map(td => td.innerText.trim())).filter(r => r.length >= 10)""")
    check(len(rows) > 2, 'no payslips')
    n = lambda v: 0 if v in ('', '—') else float(re.sub(r'[^\d.]', '', v.split('\n')[0]) or 0) * (-1 if v.strip().startswith(('−', '-')) else 1)
    col = lambda r, name: r[head.index(name)] if name in head else ''
    for r in rows:  # earnings (+ kept DP) and deductions by column name; the net must match
        dp = re.search(r'\+ ₱([\d,.]+) kept DP', col(r, 'commission')); dpv = float(dp.group(1).replace(',', '')) if dp else 0
        gross = n(col(r, 'base pay')) + n(col(r, 'commission')) + dpv + n(col(r, 'tips')) + n(col(r, 'holiday & ot'))
        net = gross + n(col(r, 'late')) + n(col(r, 'vale')) + n(col(r, 'gov’t')) + n(col(r, 'tax'))
        check(abs(net - n(col(r, 'net pay'))) < 1.01, f'payslip for {r[0].splitlines()[0]} does not add up: {list(zip(head, r))}')

@t
async def owner_two_step(c):
    pg = await c.new_page()
    await pg.goto(D + 'login.html'); await pg.wait_for_timeout(600); await pg.evaluate("localStorage.setItem('rb-demo-user','out'); Object.keys(localStorage).filter(k=>k.startsWith('rb-2fa-')).forEach(k=>localStorage.removeItem(k))")
    await pg.goto(D + 'login.html'); await pg.wait_for_timeout(1000)
    await pg.fill('#si-email', 'alex@demo.realbarbers'); await pg.fill('#si-pass', 'x'); await pg.click('#si-form button[type=submit]'); await pg.wait_for_timeout(1600)
    check(await pg.locator('#tf-form').count() == 1, 'owner was not asked for a code')
    await pg.goto(D + '#money'); await pg.wait_for_timeout(1600)
    check('login.html' in pg.url, 'dashboard opened without the code')
    await pg.click('[data-act=tfSend][data-via=email]'); await pg.wait_for_timeout(300)
    await pg.fill('#tf-code', '000000'); await pg.click('#tf-form button[type=submit]'); await pg.wait_for_timeout(400)
    check('isn’t right' in await pg.locator('.si-err').inner_text(), 'wrong code accepted')
    code = re.search(r'(\d{6})', await pg.locator('#tf-help').inner_text()).group(1)
    await pg.fill('#tf-code', code); await pg.click('#tf-form button[type=submit]'); await pg.wait_for_timeout(1800)
    check(pg.url.endswith('#money'), f'not sent to the page asked for: {pg.url}')

@t
async def offline_checkout_syncs(c):
    pg = await c.new_page(); await sign_in(pg, 'airyl@demo.realbarbers')
    await store_edit(pg, "const i=m.get('public/info'); i.shop.orEnabled=true; i.shop.orPrefix='OR-'; m.set('public/info', i)")
    await pg.goto(D + '#checkout'); await pg.wait_for_timeout(2000); await pg.reload(); await pg.wait_for_timeout(1500)
    await c.set_offline(True); await pg.wait_for_timeout(300)
    check(await pg.locator('#netbar').is_visible(), 'no offline bar')
    await ring_up(pg); await pg.locator('[data-act=posComplete]').click(); await pg.wait_for_timeout(900)
    s = await latest_sale(pg); check(s.get('orPending') and not s.get('orNo'), 'offline sale should wait for its receipt number')
    await pg.keyboard.press('Escape'); await pg.reload(); await pg.wait_for_timeout(2000)
    check(await pg.locator('.page-head').count(), 'dashboard did not open offline')
    await c.set_offline(False); await pg.wait_for_timeout(2500)
    s = [x for x in await store_get(pg, 'sales/') if x['_id'] == s['_id']][0]
    check(s.get('orNo', '').startswith('OR-') and not s.get('orPending'), f'receipt number not given after reconnect {s}')

@t
async def keyboard_and_screen_reader(c):
    pg = await c.new_page(); await sign_in(pg, 'alex@demo.realbarbers'); await pg.goto(D + '#schedule'); await pg.wait_for_timeout(1200)
    await pg.keyboard.press('Tab'); first = await pg.evaluate("document.activeElement.textContent.trim()")
    check('Skip to' in first, f'first Tab should reach the skip link, got {first!r}')
    await pg.keyboard.press('Enter'); await pg.wait_for_timeout(200)
    check(await pg.evaluate("document.activeElement.id") == 'main', 'skip link does not move focus to the page')
    # a pop-up: focus goes in, Tab stays inside, Escape closes and focus returns to the button
    await pg.locator('[data-act=newBooking]').first.focus(); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(400)
    check(await pg.evaluate("document.querySelector('#modal').contains(document.activeElement)"), 'focus did not move into the pop-up')
    check(await pg.evaluate("!!document.querySelector('#modal [role=dialog][aria-modal=true][aria-labelledby]')"), 'pop-up is not announced as a dialog')
    for _ in range(40): await pg.keyboard.press('Tab')
    check(await pg.evaluate("document.querySelector('#modal').contains(document.activeElement)"), 'Tab escaped the pop-up')
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
    check(await pg.evaluate("document.activeElement && document.activeElement.dataset.act") == 'newBooking', 'focus did not return to the button')
    missing = await pg.evaluate("""() => [...document.querySelectorAll('button, a[href], input, select, textarea')].filter(e => e.offsetParent && !(e.getAttribute('aria-label') || e.textContent.trim() || e.title || (e.labels && e.labels.length) || e.getAttribute('aria-labelledby') || e.placeholder)).map(e => e.outerHTML.slice(0, 80))""")
    check(not missing, f'controls with no name: {missing[:5]}')

# WCAG contrast for every visible piece of text: 4.5:1, or 3:1 for large text (24px, or 18.7px bold)
@t
async def schedules_and_holidays(c):
    pg = await c.new_page(); await pg.goto(BASE); await pg.wait_for_timeout(1500)
    r = await pg.evaluate("""async () => { const fb = await import('./assets/fb.js'), sh = await import('./assets/shared.js');
      const I = (await fb.db.doc('public/info').get()).data(), reg = I.services.filter(s => s.id === 'h9'), dlx = I.services.filter(s => s.id === 'h1');
      const next = dow => { for (let i = 1; i <= 14; i++) { const d = sh.addDays(sh.phNow().date, i); if (sh.dowOf(d) === dow && !(sh.hoursFor(I, d) || {}).closed && !(I.specialHours || []).some(x => x.date === d)) return d; } };
      const times = (svc, b, d) => sh.availableTimes(I, { services: svc, date: d, barberId: b }, {}, Date.parse(d + 'T00:00:00+08:00') - 864e5).filter(x => x.barbers.includes(b)).map(x => x.time);
      return { edMon: times(reg, 'ed', next(1)), edWed: times(reg, 'ed', next(3)), angMon: times(dlx, 'angelo', next(1)), angWed: times(dlx, 'angelo', next(3)),
        xmas: sh.hoursFor(I, '2026-12-25'), eve: sh.hoursFor(I, '2026-12-24'), ahead: sh.bookableDates(I).length, fee: I.services.find(s => s.id === 'h5').price, perm: I.services.find(s => s.id === 'f17') }; }""")
    check(r['edMon'] and r['edMon'][0] == '09:00' and r['edMon'][-1] == '16:00', f"Joe Ed Monday 9–6: bookable 9 AM to 4 PM, got {r['edMon']}")
    check(r['edWed'] == [], f"Joe Ed is off on Wednesday, got {r['edWed']}")
    check(r['angMon'] and r['angMon'][0] == '10:00' and r['angMon'][-1] == '18:00', f"Angelo 10–7: bookable 10 AM to 6 PM, got {r['angMon']}")
    check(r['angWed'] == [], 'Angelo is off on Wednesday')
    check(r['xmas']['closed'] and r['eve']['close'] == '15:00', f"holiday hours wrong: {r['xmas']}, {r['eve']}")
    check(r['ahead'] == 61, f"booking window should be 60 days, got {r['ahead']}")
    check(r['fee'] == 150 and r['perm'] and r['perm']['priceFrom'], 'Basic Hair Art ₱150 and Hair Perming (starts at) expected')

@t
async def evaluation_survey_and_results(c):
    pg = await c.new_page(); await pg.goto(BASE + 'evaluate.html'); await pg.wait_for_timeout(1200)
    await pg.locator('input[name=group][value=staff]').check(); await pg.wait_for_timeout(200)
    qs = await pg.evaluate("[...document.querySelectorAll('.ev-q')].map(q=>q.id.slice(2))")
    check(len(qs) >= 15 and not any(q.startswith('ma') for q in qs), f'staff should get the non-technical statements, got {qs}')
    await pg.click('.ev-submit button'); await pg.wait_for_timeout(200)
    check('answer every' in await pg.locator('.ev-err').inner_text(), 'missing answers not caught')
    for q in qs: await pg.locator(f'input[name={q}][value="4"]').check()
    await pg.locator('#ev-consent').check(); await pg.click('.ev-submit button'); await pg.wait_for_timeout(800)
    check(await pg.locator('.ev-thanks').count(), 'no thank-you after sending')
    saved = [e for e in await store_get(pg, 'evaluations/') if not e.get('sample')]
    check(len(saved) == 1 and saved[0]['group'] == 'staff' and set(saved[0]['answers'].values()) == {4}, f'answers not saved right: {saved}')
    d = await c.new_page(); await sign_in(d, 'alex@demo.realbarbers'); await d.goto(D + '#reports/eval'); await d.wait_for_timeout(1500)
    sec = d.locator('[data-rep=evaluation]'); check(await sec.count(), 'no evaluation panel on Reports')
    await d.select_option('#ev-g', 'staff'); await d.wait_for_timeout(400)
    check('staff' in (await sec.locator('.kpi').nth(1).inner_text()), 'group filter did not apply')
    btn = sec.locator('[data-act=evClearSamples]'); await btn.click(); await yes(d); await d.wait_for_timeout(1200)
    left = await store_get(d, 'evaluations/'); check(len(left) == 1 and not left[0].get('sample'), f'samples not removed: {len(left)} left')
    await d.select_option('#ev-g', ''); await d.wait_for_timeout(300)
    k = await d.locator('[data-rep=evaluation] .kpi').first.inner_text(); check('4.00' in k and 'Agree (Very good)' in k, f'overall mean wrong: {k}')

@t
async def no_show_model(c):
    pg = await c.new_page(); await sign_in(pg, 'alex@demo.realbarbers'); await pg.goto(D + '#reports'); await pg.wait_for_timeout(1800)
    sec = pg.locator('[data-rep=accuracy]'); check(await sec.count(), 'no accuracy panel')
    txt = await sec.inner_text()
    auc = float(re.search(r'Tells no-shows apart \(AUC\)\s*([\d.]+)', txt).group(1)); check(auc > 0.6, f'model AUC too low: {auc}')
    check('Learned model' in txt and 'Old rule' in txt, 'comparison table missing')
    await pg.goto(D + '#schedule'); await pg.wait_for_timeout(1200)
    tags = await pg.locator('.risk').all_inner_texts()
    check(any(re.search(r'\d+% chance', t) for t in tags), f'risk tags should show the model chance, got {tags}')

CONTRAST_JS = """() => {
  const rgb = s => { const m = s.match(/[\\d.]+/g); if (!m) return [0,0,0,0]; const v = m.map(Number); if (s.startsWith('color(')) { const [r,g,b,al] = v; return [r*255, g*255, b*255, al === undefined ? 1 : al]; } return v; }; // rgb() or color(srgb ...) from color-mix
  const lum = ([r,g,b]) => { const f = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126*f(r) + 0.7152*f(g) + 0.0722*f(b); };
  const mix = (top, bot) => { const a = top[3] === undefined ? 1 : top[3]; return [0,1,2].map(i => top[i]*a + bot[i]*(1-a)); };
  const bgOf = el => { const stack = []; for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.backgroundImage !== 'none' && !/gradient/.test(cs.backgroundImage)) return null; const c = rgb(cs.backgroundColor); if (c[3] === undefined || c[3] > 0) stack.push(c); if (c[3] === undefined || c[3] >= 1) break; }
    let out = [255,255,255]; const root = rgb(getComputedStyle(document.body).backgroundColor); out = root.slice(0,3); for (let i = stack.length - 1; i >= 0; i--) out = mix(stack[i], out); return out; };
  const bad = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const seen = new Set();
  while (walker.nextNode()) {
    const n = walker.currentNode, el = n.parentElement; if (!el || seen.has(el) || !n.textContent.trim()) continue; seen.add(el);
    if (el.closest('[aria-hidden=true],.sr-only,[hidden],svg,option,.skip-link,.demo-bar,.stars')) continue; // .stars: a graphic with a text label (3:1 rule, checked by eye)
    const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
    const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || +cs.opacity === 0) continue;
    if (el.closest('button:disabled,[disabled],.locked')) continue; // disabled controls are exempt
    const bg = bgOf(el); if (!bg) continue; // text on a photo: checked by eye
    let op = 1; for (let e = el; e; e = e.parentElement) op *= +getComputedStyle(e).opacity;
    if (op < 0.95) continue; // still fading in (page animations); see the wait above
    const fc = rgb(cs.color), fg = mix([fc[0],fc[1],fc[2], (fc[3] === undefined ? 1 : fc[3]) * op], bg);
    const L1 = lum(fg), L2 = lum(bg), ratio = (Math.max(L1,L2) + 0.05) / (Math.min(L1,L2) + 0.05);
    const size = parseFloat(cs.fontSize), bold = +cs.fontWeight >= 700, large = size >= 24 || (bold && size >= 18.66);
    if (ratio < (large ? 3 : 4.5) - 0.05) bad.push(`${ratio.toFixed(2)} "${n.textContent.trim().slice(0, 40)}" <${el.tagName.toLowerCase()} class="${el.className}">`);
  }
  return [...new Set(bad)];
}"""
@t
async def contrast_both_themes(c):
    pg = await c.new_page(); await sign_in(pg, 'alex@demo.realbarbers')
    tabs = await pg.evaluate("[...document.querySelectorAll('.side-nav a')].map(a=>a.getAttribute('href').slice(1))")
    problems = []
    for theme in ('light', 'dark'):
        await pg.evaluate(f"localStorage.setItem('rb-theme','{theme}')")
        await pg.reload(); await pg.wait_for_timeout(1500)  # the theme is read when the page loads
        for tab in tabs:
            await pg.goto(D + '#' + tab); await pg.wait_for_timeout(1400)
            problems += [f'[{theme}] {tab}: {x}' for x in await pg.evaluate(CONTRAST_JS)]
        await pg.goto(D + 'login.html'); await pg.wait_for_timeout(800)
        problems += [f'[{theme}] login: {x}' for x in await pg.evaluate(CONTRAST_JS)]
    for scheme in ('light', 'dark'):  # the public site follows the device setting
        await pg.emulate_media(color_scheme=scheme)
        for page in ['', 'booking.html', 'account.html', 'terms.html', 'privacy.html', 'evaluate.html']:
            await pg.goto(BASE + page); await pg.wait_for_timeout(900)
            await pg.evaluate('document.querySelectorAll("[data-reveal],.reveal").forEach(e=>e.classList.add("in","shown","is-in"))'); await pg.mouse.wheel(0, 20000); await pg.wait_for_timeout(900)
            problems += [f'[{scheme}] /{page}: {x}' for x in await pg.evaluate(CONTRAST_JS)]
    if problems and os.environ.get('RB_REPORT'): pathlib.Path(os.environ['RB_REPORT']).write_text('\n'.join(problems))
    check(not problems, f'{len(problems)} low-contrast texts:\n  ' + '\n  '.join(problems[:60]))

NAMES_JS = """() => {
  const vis = e => e.offsetParent !== null || getComputedStyle(e).position === 'fixed';
  const named = e => (e.getAttribute('aria-label') || '').trim() || (e.getAttribute('aria-labelledby') && document.getElementById(e.getAttribute('aria-labelledby'))) || e.textContent.trim() || e.title || (e.labels && e.labels.length) || (e.querySelector && e.querySelector('img[alt]:not([alt=""])')) || (e.type === 'submit' || e.type === 'button' ? e.value : '');
  const out = [];
  document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab]').forEach(e => { if (vis(e) && !named(e)) out.push('no name: ' + e.outerHTML.slice(0, 90)); });
  document.querySelectorAll('img').forEach(e => { if (vis(e) && !e.hasAttribute('alt')) out.push('img without alt: ' + e.outerHTML.slice(0, 90)); });
  const ids = {}; document.querySelectorAll('[id]').forEach(e => { ids[e.id] = (ids[e.id] || 0) + 1; }); Object.entries(ids).filter(([, n]) => n > 1).forEach(([id]) => out.push('duplicate id: ' + id));
  if (!document.documentElement.lang) out.push('page has no lang');
  if (!document.querySelector('h1')) out.push('page has no h1');
  return out;
}"""
@t
async def names_and_labels(c):
    pg = await c.new_page(); await sign_in(pg, 'alex@demo.realbarbers')
    tabs = await pg.evaluate("[...document.querySelectorAll('.side-nav a')].map(a=>a.getAttribute('href').slice(1))")
    problems = []
    for tab in tabs:
        await pg.goto(D + '#' + tab); await pg.wait_for_timeout(900)
        problems += [f'{tab}: {x}' for x in await pg.evaluate(NAMES_JS)]
    check(await pg.evaluate("document.querySelector('#toast').getAttribute('role')") in ('status', 'alert'), 'toast messages are not announced')
    await pg.evaluate("localStorage.setItem('rb-demo-user','out')")  # signed out, so the sign-in page stays put
    for page in ['', 'booking.html', 'account.html', 'terms.html', 'privacy.html', 'evaluate.html', DASH + '/login.html']:
        await pg.goto(BASE + page); await pg.wait_for_timeout(1000)
        problems += [f'/{page}: {x}' for x in await pg.evaluate(NAMES_JS)]
    problems = sorted(set(problems))
    check(not problems, f'{len(problems)} problems:\n  ' + '\n  '.join(problems[:60]))

@t
async def held_sale_fees_and_vat(c):
    pg = await c.new_page(); await sign_in(pg, 'alex@demo.realbarbers')
    await pg.goto(D + '#setup/payments'); await pg.wait_for_timeout(1000)
    f = pg.locator('form[data-form=payTax]')
    await f.locator('input[name="pct_Card"]').fill('3'); await f.locator('select[name="client_Card"]').select_option('1'); await f.locator('input[value=vat]').check()
    await f.locator('button[type=submit]').click(); await pg.wait_for_timeout(700)
    await pg.goto(D + '#checkout'); await pg.wait_for_timeout(900)
    check(await pg.locator('.held-panel').count() == 1, 'the sample held sale shows')
    await pg.click('[data-act=posResume]'); await pg.wait_for_timeout(400)
    check(await pg.locator('.held-panel').count() == 0 or 'Jerome' not in await pg.locator('.held-panel').inner_text(), 'resuming takes it off the held list')
    await pg.click('[data-act=posMethod][data-v=Card]'); await pg.wait_for_timeout(200)
    await pg.click('[data-act=posComplete]'); await pg.wait_for_timeout(1300)
    s = await latest_sale(pg)
    check(abs(s['surcharge'] - 13.47) < 0.01 and abs(s['total'] - 462.47) < 0.01, f"card fee added to the bill: {s.get('surcharge')} {s.get('total')}")
    check(s['tax']['type'] == 'vat' and abs(s['tax']['vat'] + s['tax']['vatable'] - 462.47) < 0.02, f"VAT split: {s.get('tax')}")
    check('VAT (12%)' in await pg.locator('.receipt').inner_text(), 'the receipt shows the VAT')
    held = await store_get(pg, 'held/'); check(not held, 'the held ticket is gone after the sale')

@t
async def supplier_order_and_receive(c):
    pg = await c.new_page(); await sign_in(pg, 'alex@demo.realbarbers')
    await pg.goto(D + '#stock'); await pg.wait_for_timeout(1000)
    check(await pg.locator('.order-banner').count() >= 1, 'low stock asks to order')
    await pg.locator('.order-banner [data-act=poNew]').first.click(); await pg.wait_for_timeout(500)
    check(await pg.locator('.po-tbl tbody tr').count() >= 1, 'the low items are filled in')
    await pg.click('button[type=submit][value=send]'); await pg.wait_for_timeout(700)
    await pg.locator('[data-act=poSend]').first.click(); await yes(pg); await pg.wait_for_timeout(700)
    o = sorted(await store_get(pg, 'orders/'), key=lambda x: x.get('createdAt', 0))[-1]
    check(o['status'] == 'sent' and o['no'].startswith('PO-'), f"order sent: {o.get('status')}")
    item = [i for i in await store_get(pg, 'inventory/') if i['_id'] == o['items'][0]['itemId']][0]
    await pg.click('[data-act=poReceive]'); await pg.wait_for_timeout(300); await pg.locator('form[data-form=poReceive] input[value=now]').check()
    await pg.click('form[data-form=poReceive] button[type=submit]'); await pg.wait_for_timeout(900)
    after = [i for i in await store_get(pg, 'inventory/') if i['_id'] == item['_id']][0]
    check(after['stock'] == item['stock'] + o['items'][0]['qty'], f"stock went up: {item['stock']} → {after['stock']}")
    exps = [e for e in await store_get(pg, 'expenses/') if e.get('orderId') == o['_id']]
    check(len(exps) == 1 and exps[0]['cat'] == 'Stock purchase', 'paying records the stock purchase')

@t
async def contributions_and_payroll_lock(c):
    pg = await c.new_page(); await sign_in(pg, 'alex@demo.realbarbers')
    await pg.goto(D + '#payroll/gov'); await pg.wait_for_timeout(1300)
    check(await pg.locator('h2:has-text("Contributions to remit")').count() == 1, 'contributions panel')
    await pg.goto(D + '#payroll/slips'); await pg.wait_for_timeout(1000); await pg.click('[data-act=payAll]'); await pg.wait_for_timeout(400)
    await pg.select_option('select[name=m_lyndon]', 'GCash'); check(await pg.locator('input[name=r_lyndon]').is_visible(), 'online shows a reference box')
    await pg.fill('input[name=r_lyndon]', '7012345678'); await pg.check('input[name=d_angelo]'); await pg.click('form[data-form=payAll] button[type=submit]'); await pg.wait_for_timeout(2500)
    slips = await store_get(pg, 'payslips/'); lyn = [x for x in slips if x['staffId'] == 'lyndon'][0]
    check(lyn['method'] == 'GCash' and lyn['ref'] == '7012345678' and not lyn['fromDrawer'], f'paid by GCash with the reference: {lyn.get("method")}')
    cashers = [x for x in slips if x['method'] == 'Cash' and x.get('fromDrawer')]
    close = [x for x in await store_get(pg, 'closings/') if x.get('drawerOut')]
    want = sum(x.get('toPay', x['net']) for x in cashers); got = sum(x['amount'] for x in close[0]['drawerOut']) if close else 0
    check(cashers and abs(got - want) < 0.02, f'cash from the drawer is noted for Close the day (drawer {got}, payslips left to pay {want}, {[(x["staffId"], x["net"], x.get("toPay")) for x in cashers]})')
    await pg.goto(D + '#overview'); await pg.wait_for_timeout(900); await pg.click('[data-act=closeDay]'); await pg.wait_for_timeout(500)
    # (when daily payouts already covered the whole cutoff, nothing is left to take from the drawer)
    check(want == 0 or await pg.locator('#modal :text("Staff pay from the drawer")').count() == 1, 'Close the day subtracts staff pay taken from the drawer')
    await pg.keyboard.press('Escape'); await pg.goto(D + '#payroll/slips'); await pg.wait_for_timeout(1300)
    check(lyn['gov']['ee'] > 0 and not lyn.get('wtax') and abs(lyn['net'] - (lyn['gross'] - lyn['fines'] - sum(a['amount'] for a in lyn.get('adv', [])) - lyn['gov']['ee'])) < 0.02, 'contributions come off the net pay, and no withholding tax')
    await pg.click('[data-act=payLock]'); await yes(pg); await pg.wait_for_timeout(700)
    check(await pg.locator('.lock-banner').count() == 1, 'payroll locked')
    cut = (await store_get(pg, 'paylocks/'))[0]['_id']; d = cut[:8] + ('05' if cut.endswith('-1') else '20')
    await store_edit(pg, f"m.set('expenses/lk1', {{ date: '{d}', cat: 'Supplies', desc: 'Locked test', amount: 10, method: 'Cash' }})")
    await pg.goto(D + '#money/expenses'); await pg.wait_for_timeout(300); await pg.click('[data-act=period][data-v=custom]'); await pg.fill('#p-from', d); await pg.fill('#p-to', d); await pg.wait_for_timeout(600)
    await pg.locator('tr:has-text("Locked test") [data-act=editExpense]').click(); await pg.wait_for_timeout(400)
    check(await pg.locator('form[data-form=expense]').count() == 0 and 'locked' in (await pg.locator('#toast').inner_text()).lower(), 'a locked period can’t be edited')

@t
async def kiosk_pin_and_schedule_change(c):
    pg = await c.new_page(); await sign_in(pg, 'airyl@demo.realbarbers')
    # the sample data may already have Renz timed in today (during shop hours); start from no record
    await store_edit(pg, "[...m.keys()].filter(k => k.startsWith('timeclock/') && k.endsWith('_renz') && !m.get(k).out).forEach(k => m.delete(k))")
    await pg.goto(D + '#kiosk'); await pg.wait_for_timeout(1000)
    await pg.click('[data-act=kioskWho][data-id=renz]'); await pg.wait_for_timeout(200)
    for k in '2468': await pg.click(f'[data-act=kioskKey][data-k="{k}"]'); await pg.wait_for_timeout(60)
    await pg.wait_for_timeout(800)
    check('Renz' in await pg.locator('.kiosk-msg').inner_text(), 'the kiosk timed Renz in')
    recs = [x for x in await store_get(pg, 'timeclock/') if x.get('staffId') == 'renz' and x.get('via') == 'kiosk']
    check(len(recs) == 1, 'a kiosk time record')
    p2 = await c.new_page(); await sign_in(p2, 'alex@demo.realbarbers'); await p2.goto(D + '#team/schedule'); await p2.wait_for_timeout(1200)
    await p2.click('[data-act=shiftDecide][data-v=approved]'); await p2.wait_for_timeout(1500)
    vin = [x for x in await store_get(p2, 'staff/') if x['_id'] == 'vince'][0]
    info = [x for x in await store_get(p2, 'public/') if x['_id'] == 'info'][0]
    pub = [b for b in info['barbers'] if b['id'] == 'vince'][0]
    check(vin.get('dates') and pub.get('dates') == vin['dates'], 'the extra day reaches the staff record and the website')

@t
async def help_page_every_role(c):
    for email, n in [('alex@demo.realbarbers', 10), ('airyl@demo.realbarbers', 6), ('vince@demo.realbarbers', 3)]:
        pg = await c.new_page(); await sign_in(pg, email); await pg.goto(D + '#help'); await pg.wait_for_timeout(900)
        check(await pg.locator('.guide').count() == n, f'{email}: {n} guides')
        await pg.close()

@t
async def supplies_fix_sale_and_access(c):
    pg = await c.new_page(); await sign_in(pg, 'alex@demo.realbarbers')
    st = lambda: store_get(pg, 'inventory/')
    b0 = {i['_id']: i['stock'] for i in await st()}
    await pg.goto(D + '#checkout'); await pg.wait_for_timeout(900)
    await pg.click('[data-act=posAdd][data-ref=h9]'); await pg.click('[data-act=posAdd][data-ref=h4]'); await pg.select_option('#pos-barber', 'reymart')
    await pg.click('[data-act=posComplete]'); await pg.wait_for_timeout(1300)
    b1 = {i['_id']: i['stock'] for i in await st()}
    check(b1['i7'] == b0['i7'] - 1 and abs(b1['i8'] - (b0['i8'] - 0.5)) < 1e-9, 'Hair Color took its tube and half a developer')
    s = await latest_sale(pg)
    await pg.click('.modal [data-act=editSale]'); await pg.wait_for_timeout(400)
    await pg.locator('#se-lines [data-act=seDel]').nth(1).click(); await pg.select_option('#se-method', 'GCash'); await pg.fill('#se-why', 'Client skipped the color')
    await pg.click('form[data-form=saleEdit] button[value=save]'); await pg.wait_for_timeout(1300)
    s2 = [x for x in await store_get(pg, 'sales/') if x['_id'] == s['_id']][0]; b2 = {i['_id']: i['stock'] for i in await st()}
    check(s2['total'] == 249 and s2['method'] == 'GCash' and len(s2['edits']) == 1 and s2.get('orNo', '') == s.get('orNo', ''), 'the sale is fixed in place')
    check(b2['i7'] == b0['i7'], 'removing the color put the tube back')
    p2 = await c.new_page(); await sign_in(p2, 'airyl@demo.realbarbers'); await p2.goto(D + '#checkout'); await p2.wait_for_timeout(900)
    await p2.locator('[data-act=editSale]').first.click(); await p2.wait_for_timeout(300)
    await p2.select_option('#se-method', 'Maya'); await p2.fill('#se-why', 'Paid by Maya')
    await p2.click('form[data-form=saleEdit] button[value=ask]'); await p2.wait_for_timeout(800)
    req = await store_get(p2, 'saleEdits/'); check(len(req) == 1 and req[0]['status'] == 'requested', 'the receptionist’s fix waits for the owner')
    await pg.goto(D + '#money/sales'); await pg.wait_for_timeout(1000); await pg.click('[data-act=seApprove]'); await pg.wait_for_timeout(1100)
    s3 = [x for x in await store_get(pg, 'sales/') if x['_id'] == req[0]['saleId']][0]; check(s3['method'] == 'Maya', 'the owner approved it')
    await pg.goto(D + '#team/pay'); await pg.wait_for_timeout(900); await pg.click('[data-act=editStaff][data-id=airyl]'); await pg.wait_for_timeout(400)
    await pg.locator('.perm-set summary').click(); await pg.locator('input[name=perm][value=stock]').check(); await pg.fill('#m-discmax', '10'); await pg.click('[data-act=saveAccess]'); await pg.wait_for_timeout(700)
    p3 = await c.new_page(); await sign_in(p3, 'airyl@demo.realbarbers'); await p3.goto(D + '#stock'); await p3.wait_for_timeout(1000)
    check(await p3.locator('.locked-page').count() == 0 and await p3.locator('[data-act=stockView]').count() >= 3, 'extra access opens Inventory for her')
    await p3.goto(D + '#checkout'); await p3.wait_for_timeout(700); await p3.click('[data-act=posAdd][data-ref=h9]'); await p3.select_option('#pos-barber', 'reymart'); await p3.click('[data-act=posDisc][data-v=sc]'); await p3.click('[data-act=posComplete]'); await p3.wait_for_timeout(500)
    check(await p3.locator('form[data-form=pin]').count() == 1, 'a discount over her limit needs the owner')

@t
async def day_off_conflicts_partial_delivery_13th(c):
    pg = await c.new_page(); await sign_in(pg, 'alex@demo.realbarbers')
    appts = [a for a in await store_get(pg, 'appointments/') if a.get('status') == 'booked' and a.get('barberId') and a.get('source') != 'walk-in' and a['date'] >= __import__('datetime').date.today().isoformat()]
    a = sorted(appts, key=lambda x: x['date'])[0]
    await store_edit(pg, f"m.set('leaves/lv_t', {{ staffId: '{a['barberId']}', from: '{a['date']}', to: '{a['date']}', paid: true, note: 'test' }})")
    await pg.goto(D + '#schedule'); await pg.wait_for_timeout(1000)
    check(await pg.locator('h2:has-text("Bookings on a day off")').count() == 1, 'a booking on a leave day is flagged')
    await pg.goto(D + '#stock'); await pg.wait_for_timeout(800)
    await pg.locator('.order-banner [data-act=poNew]').first.click(); await pg.wait_for_timeout(400)
    await pg.locator('#po-q0').fill('10'); await pg.click('button[type=submit][value=send]'); await pg.wait_for_timeout(700)
    await pg.locator('[data-act=poSend]').first.click(); await yes(pg); await pg.wait_for_timeout(600)
    await pg.click('[data-act=poReceive]'); await pg.wait_for_timeout(300); await pg.fill('#rc-q0', '6')
    await pg.click('form[data-form=poReceive] button[type=submit]'); await pg.wait_for_timeout(1000)
    orders = await store_get(pg, 'orders/'); rest = [o for o in orders if o.get('parentId')]
    check(len(rest) == 1 and rest[0]['items'][0]['qty'] == 4 and rest[0]['status'] == 'confirmed', f'the 4 that didn’t arrive stay on order: {rest}')
    await pg.goto(D + '#payroll/holidays'); await pg.wait_for_timeout(1300)
    check(await pg.locator('h2:has-text("Holidays for pay")').count() == 1, 'payroll shows the holidays'); await pg.click('.page-tabs a:has-text("13th month")'); await pg.wait_for_timeout(900); check(await pg.locator('h2:has-text("13th month pay")').count() == 1 and await pg.locator('h2:has-text("Holidays for pay")').count() == 0, 'the 13th month tab shows only the 13th month')
    await pg.locator('[data-act=pay13]').first.click(); await pg.wait_for_timeout(400)
    await pg.click('form[data-form=pay13] .seg-opt:has-text("Bank")'); await pg.click('form[data-form=pay13] button[type=submit]'); await pg.wait_for_timeout(700)
    check(any(p.get('bonus13') and p.get('method') == 'Bank transfer' for p in await store_get(pg, 'payouts/')), '13th month marked paid by bank transfer')

@t
async def search_and_owner_set_pay(c):
    pg = await c.new_page(); await sign_in(pg, 'alex@demo.realbarbers'); await pg.goto(D + '#overview'); await pg.wait_for_timeout(1200)
    # search: "/" focuses the box in the menu, a section result jumps to the panel
    await pg.keyboard.press('/'); check(await pg.evaluate("document.activeElement.id") == 'nav-q', '"/" focuses the search box')
    await pg.keyboard.type('philhealth'); await pg.wait_for_timeout(200)
    first = await pg.locator('#nav-results [role=option]').first.inner_text(); check('Contributions' in first, f'top result for philhealth: {first}')
    await pg.keyboard.press('Enter'); await pg.wait_for_timeout(1400)
    check(pg.url.endswith('#payroll/gov'), f'went to the payroll contributions tab: {pg.url}'); check(await pg.locator('.panel.found h2:has-text("Contributions")').count() == 1, 'the contributions panel is highlighted')
    check(await pg.locator('summary:has-text("Where these amounts come from")').count() == 1, 'the deductions explain where they come from')
    name = (await store_get(pg, 'customers/'))[0]['name']
    await pg.keyboard.press('Control+k'); await pg.keyboard.type(name.split()[0]); await pg.wait_for_timeout(200)
    opts = await pg.locator('#nav-results [role=option]').all_inner_texts()
    await pg.locator('#nav-results [role=option]', has=pg.locator('.nr-kind', has_text='Client')).first.click(); await pg.wait_for_timeout(1500)
    check(pg.url.endswith('#clients') and name.split()[0].lower() in (await pg.evaluate("document.getElementById('modal').hidden ? '' : document.getElementById('modal').innerText")).lower(), f'a client result opens the client: {pg.url} {opts}')
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
    # payslip: change amounts and add a bonus
    await pg.goto(D + '#payroll/slips'); await pg.wait_for_timeout(1300)
    await pg.locator('[data-act=cutPrev]').click(); await pg.wait_for_timeout(700)
    await pg.locator('[data-act=viewSlip]').first.click(); await pg.wait_for_timeout(500)
    before = float(re.sub(r'[^0-9.]', '', (await pg.locator('#modal .ps-net b').first.inner_text()) or '0') or 0)
    await pg.click('#modal [data-act=slipAdjust]'); await pg.wait_for_timeout(400)
    await pg.click('[data-act=ajAdd]'); await pg.fill('#aj-l0', 'Christmas bonus'); await pg.fill('#aj-a0', '1000'); await pg.fill('#aj-note', 'From the owner')
    await pg.click('form[data-form=slipAdjust] button[type=submit]'); await pg.wait_for_timeout(900)
    adj = await store_get(pg, 'slipAdjust/'); check(len(adj) == 1 and adj[0]['extras'][0]['amount'] == 1000, f'saved the change: {adj}')
    await pg.locator('[data-act=viewSlip]').first.click(); await pg.wait_for_timeout(500)
    txt = await pg.locator('#modal').inner_text(); check('Christmas bonus' in txt and 'From the owner' in txt, 'the payslip shows the bonus and note')
    after = float(re.sub(r'[^0-9.]', '', (await pg.locator('#modal .ps-net b').first.inner_text()) or '0') or 0)
    check(abs(after - before - 1000) < 0.01, f'net went up by the bonus: {before} → {after}')
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
    # 13th month set by hand
    await pg.goto(D + '#payroll/13th'); await pg.wait_for_timeout(1000)
    await pg.locator('[data-act=edit13]').first.click(); await pg.wait_for_timeout(400)
    await pg.fill('#a13-amt', '12345'); await pg.click('form[data-form=adj13] button[type=submit]'); await pg.wait_for_timeout(800)
    check(any(a.get('amount') == 12345 for a in await store_get(pg, 'slipAdjust/')), '13th month amount saved')
    check(await pg.locator('text=₱12,345').count() >= 1, 'the 13th month table shows the new amount')
    # shop event with its own pay
    await pg.goto(D + '#payroll/holidays'); await pg.wait_for_timeout(1000)
    await pg.select_option('#ph-type', 'event'); check(await pg.locator('#ph-w').is_visible(), 'event pay fields show for a shop event')
    await pg.fill('#ph-date', '2026-12-28'); await pg.fill('#ph-label', 'Shop anniversary'); await pg.fill('#ph-w', '150')
    await pg.click('form[data-form=payHoliday] button[type=submit]'); await pg.wait_for_timeout(900)
    info = (await store_get(pg, 'public/'))[0]; h = info['policy']['holidays']['2026-12-28']
    check(h['type'] == 'event' and h['workedPct'] == 150, f'shop event saved: {h}')

async def main():
    only = sys.argv[1] if len(sys.argv) > 1 else ''
    async with async_playwright() as p:
        b = await p.chromium.launch()
        for fn in TESTS:
            if only and only not in fn.__name__: continue
            c = await b.new_context(viewport={'width': 1366, 'height': 900}); errs = []
            c.on('weberror', lambda e: errs.append(str(e.error)))
            await c.add_init_script("try{sessionStorage.setItem('rb-intro','1');sessionStorage.setItem('rb-intro-skip','1')}catch(e){}")  # skip the loading screen
            try:
                await fn(c); check(not errs, f'page errors: {errs[:3]}'); results.append((fn.__name__, None)); print('ok  ', fn.__name__)
            except Exception as e:
                results.append((fn.__name__, e)); print('FAIL', fn.__name__, '-', str(e)[:4000])
            await c.close()
        await b.close()
    bad = [r for r in results if r[1]]
    print(f'\n{len(results) - len(bad)} passed, {len(bad)} failed'); sys.exit(1 if bad else 0)

asyncio.run(main())
