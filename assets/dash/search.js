// Dashboard · Search in the side menu. Finds pages, sections inside a page (e.g. "13th month", "PhilHealth",
// "opening hours"), records (clients, staff, services, products, suppliers, upcoming bookings) and quick actions
// (new walk-in, + expense...). Only what this person is allowed to open is listed.
// Open it with the box in the menu, or press "/" or Ctrl+K (⌘K) anywhere. Arrow keys move, Enter opens, Esc closes.
// The results list lives outside #app, so the dashboard re-drawing every few seconds never closes it.
import { tabFor } from './pagetabs.js';
import { esc, fmtTime } from '../shared.js';
import { ACT, S, TABS } from './state.js';
import { fmtDate, icon, money, render, services, staffAll, today } from './core.js';
import { allowedTabs, can, isBoss, navTabs } from './access.js';

// Sections inside each page: [the panel's heading (start of it), other words people might type]
const SECTIONS = {
  overview: [['Needs attention', 'alerts problems to do'], ['Today’s chairs', 'chairs barbers now in chair'], ['Sales, last 14 days', 'chart sales trend'], ['This month', 'month totals'], ['Barbers this week', 'leaderboard'], ['GCash screenshots to check', 'deposit proof gcash verify'], ['Text to confirm', 'sms confirm reminder'], ['Bookings, next 7 days', 'upcoming week forecast'], ['Today hour by hour', 'rush peak hours'], ['Staff today', 'who is in working attendance'], ['How clients paid', 'payment mix cash gcash'], ['Top services', 'best sellers popular'], ['Stock running low', 'low stock reorder'], ['Income vs costs, 6 months', 'profit trend monthly'], ['Sales by day of the week', 'weekday best day'], ['New and returning clients', 'retention repeat new customers'], ['Average ticket', 'average sale tip'], ['No-shows and cancellations', 'noshow cancel'], ['Services and products', 'product sales retail'], ['Where clients come from', 'source online walk-in qr'], ['Busiest hours', 'heatmap peak']],
  schedule: [['Calendar', 'calendar view barber columns timeline'], ['Walk-in queue', 'walkin queue waiting line'], ['Who’s in', 'present attendance today'], ['Day check', 'end of day check'], ['Bookings on a day off', 'conflict day off clash'], ['GCash screenshots to check', 'deposit proof']],
  checkout: [['Ticket', 'pos ring up sale cart'], ['Held sales', 'hold park saved sale'], ['Today’s sales', 'sales today receipts']],
  clients: [['Due for a trim', 'remind follow up overdue'], ['Birthdays coming up', 'birthday greet']],
  team: [['Team members', 'staff list barbers employees roster'], ['Time in and out', 'timeclock clock in out late overtime ot dtr'], ['Schedule changes', 'shift swap change request'], ['Leave', 'vacation sick leave day off'], ['How each person is paid', 'pay plan rate commission'], ['Pay and commissions', 'commission earnings'], ['Pay vs what each person brings in', 'cost earnings profit per barber'], ['Payout history', 'payouts paid']],
  money: [['Expenses', 'expense bills spending'], ['Sales', 'sales list receipts'], ['Income vs expenses', 'profit loss net'], ['Payments received', 'cash gcash card maya methods'], ['Where money went', 'expense categories'], ['Fees & tax', 'vat fees charges bir'], ['Expense requests', 'reimburse request approve'], ['Breakdown', 'breakdown'], ['Top services', 'best sellers']],
  payroll: [['Payslips', 'payslip salary sweldo net pay cutoff'], ['Contributions to remit', 'sss philhealth pag-ibig pagibig hdmf government deductions contributions remit'], ['Holidays for pay', 'holiday pay rates regular special event overtime'], ['13th month', '13th month thirteenth bonus december'], ['Cash advances', 'vale advance loan utang']],
  reports: [['Next 7 days forecast', 'forecast predict'], ['Time in the chair', 'chair time minutes'], ['What each service leaves', 'margin supplies cost per service'], ['This month vs last month', 'compare growth'], ['Best barbers', 'top barbers ranking'], ['Best services', 'popular services'], ['Barbers: returning clients', 'retention no-show'], ['Busiest hours and days', 'peak heatmap busy'], ['Coupons, promos and discounts', 'promo coupon discount'], ['System evaluation', 'iso 25010 survey']],
  website: [['Homepage photo', 'hero banner image'], ['Announcement bar', 'announcement notice'], ['Promos & events', 'promo event'], ['Fresh from the chair', 'gallery photos haircuts'], ['Facebook photos', 'facebook'], ['Reviews', 'reviews testimonials'], ['Star rating', 'google rating stars'], ['Ratings from customers', 'feedback'], ['Questions (FAQ)', 'faq questions'], ['Team photos', 'barber photos']],
  setup: [['Shop details', 'name address phone contact'], ['Opening hours', 'hours open close schedule holiday hours'], ['Online booking rules', 'booking deposit rules cancel'], ['Services & prices', 'menu price list services'], ['Promo codes', 'coupon code'], ['Payments & tax', 'gcash maya card fees vat tax'], ['Who can use this dashboard', 'access permissions sign-in accounts users'], ['Owner PIN', 'pin lock'], ['Time clock', 'kiosk pin clock'], ['Two-step sign-in', '2fa security code'], ['Import from Excel', 'import excel csv upload'], ['Backups', 'backup export restore']],
  help: [['Ring up a sale', 'how to checkout'], ['Payroll, contributions and the payroll lock', 'how payroll'], ['Suppliers and ordering stock', 'how order'], ['Cash shifts and closing the day', 'how close'], ['Team training', 'training']],
};
// extra words for whole pages
const PAGE_WORDS = { overview: 'home dashboard today', schedule: 'bookings appointments calendar queue', checkout: 'pos cashier sell pay', money: 'income expenses sales finance', team: 'staff barbers employees', clients: 'customers', stock: 'inventory products supplies suppliers orders', website: 'site homepage', setup: 'settings', payroll: 'salary payslips', reports: 'analytics stats', activity: 'log history audit', help: 'guide how to manual', kiosk: 'time clock tablet' };
// quick actions: [label, act, page it needs, words]
const ACTIONS = [['New walk-in', 'newWalkin', 'schedule', 'add walkin client queue'], ['New booking', 'newBooking', 'schedule', 'add appointment reserve'], ['Add an expense', 'newExpense', 'money', 'new expense bill'], ['Give a cash advance', 'newAdvance', 'payroll', 'vale new advance'], ['Add a client', 'newClient', 'clients', 'new customer'], ['Add a staff member', 'newStaff', 'team', 'new barber employee hire'], ['Add a supplier', 'supNew', 'stock', 'new distributor supplier'], ['Add a service', 'newService', 'setup', 'new service price']];

const Q = { el: null, input: null, items: [], i: 0, pal: null };
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, '').replace(/[^a-z0-9₱@.+ -]/g, ' ');
// score: every word typed must appear; earlier and whole-word matches rank higher
function score(q, title, words = '') {
  const t = norm(title), w = norm(words), all = t + ' ' + w, parts = norm(q).split(/\s+/).filter(Boolean);
  if (!parts.length) return 0; let s = 0;
  for (const p of parts) { const i = all.indexOf(p); if (i < 0) return 0; s += i === 0 ? 30 : t.includes(p) ? (new RegExp('(^|\\s)' + p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(t) ? 20 : 12) : 6; }
  return s + (t.startsWith(norm(q)) ? 25 : 0);
}
const tabName = id => (TABS.find(t => t[0] === id) || [, id])[1];

export function results(q) {
  q = String(q || '').trim(); if (!q) return [];
  const tabs = allowedTabs(), has = id => tabs.includes(id), out = [], digits = q.replace(/\D/g, '');
  const add = (s, item, bonus = 0) => { if (s > 0) out.push({ ...item, s: s + bonus }); };
  for (const [id, label] of navTabs()) add(score(q, label, PAGE_WORDS[id]), { kind: 'Page', label, sub: 'Open the page', icon: id, go: { tab: id } }, 15);
  for (const [tab, list] of Object.entries(SECTIONS)) if (has(tab)) for (const [h, w] of list) add(score(q, h, w), { kind: 'Section', label: h, sub: tabName(tab), icon: tab, go: { tab, head: h } });
  for (const [label, act, tab, w] of ACTIONS) if (has(tab) && ACT[act] && (tab !== 'payroll' || isBoss()) && (act !== 'newService' || isBoss())) add(score(q, label, w), { kind: 'Action', label, sub: tabName(tab), icon: tab, go: { tab, act } }, 5);
  if (q.length >= 2) {
    if (has('clients')) for (const c of S.customers || []) { const ph = String(c.phone || ''); const s = score(q, c.name, ph) || (digits.length >= 4 && ph.replace(/\D/g, '').includes(digits) ? 18 : 0); add(s, { kind: 'Client', label: c.name || ph, sub: [ph, c.visits ? `${c.visits} visits` : ''].filter(Boolean).join(' · '), icon: 'clients', go: { tab: 'clients', act: 'openClient', id: c.id } }); }
    if (has('team')) for (const b of staffAll()) add(score(q, b.name, `${b.title || ''} ${b.email || ''}`), { kind: 'Staff', label: b.name, sub: b.title || 'Staff', icon: 'team', go: isBoss() ? { tab: 'team', act: 'editStaff', id: b.id } : { tab: 'team' } });
    if (has('setup') || has('checkout')) for (const v of services()) add(score(q, v.name, v.cat || ''), { kind: 'Service', label: v.name, sub: `${money(v.price)}${v.mins ? ` · ${v.mins} min` : ''}`, icon: 'setup', go: isBoss() && has('setup') ? { tab: 'setup', act: 'editService', id: v.id } : { tab: has('setup') ? 'setup' : 'checkout', head: has('setup') ? 'Services & prices' : '' } });
    if (has('stock')) {
      for (const it of S.inventory || []) add(score(q, it.name, `${it.cat || ''} ${it.sku || ''}`), { kind: 'Product', label: it.name, sub: `${it.stock ?? 0} in stock${it.stock <= it.reorder ? ' · low' : ''}`, icon: 'stock', go: { tab: 'stock', act: can('stock') ? 'editItem' : '', id: it.id } });
      for (const sp of S.suppliers || []) add(score(q, sp.name, `${sp.contact || ''} ${sp.phone || ''}`), { kind: 'Supplier', label: sp.name, sub: sp.contact || sp.phone || 'Supplier', icon: 'stock', go: { tab: 'stock', act: 'supEdit', id: sp.id } });
    }
    if (has('schedule')) { const t0 = today(); for (const a of (S.appointments || []).filter(a => a.date >= t0 && ['booked', 'pending_payment', 'waiting'].includes(a.status))) add(score(q, a.name || a.customerName || '', a.phone || '') * 0.9, { kind: 'Booking', label: a.name || a.customerName || 'Booking', sub: `${fmtDate(a.date)}${a.start ? ' · ' + fmtTime(a.start) : ''}`, icon: 'schedule', go: { tab: 'schedule', act: 'editAppt', id: a.id } }); }
  }
  const order = { Action: 0, Page: 1, Section: 2 };
  return out.sort((a, b) => b.s - a.s || (order[a.kind] ?? 3) - (order[b.kind] ?? 3) || a.label.localeCompare(b.label)).slice(0, 12);
}

// ---------- going to a result ----------
function jumpTo(head) {
  const t0 = Date.now(), want = norm(head);
  (function look() {
    const h = [...document.querySelectorAll('#main h2, #main summary')].find(x => norm(x.textContent).startsWith(want));
    if (h) { const box = h.closest('.panel, details, section') || h; if (box.tagName === 'DETAILS') box.open = true; box.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); box.classList.remove('found'); void box.offsetWidth; box.classList.add('found'); setTimeout(() => box.classList.remove('found'), 2200); const f = h.closest('.panel-h, summary') || h; if (!f.hasAttribute('tabindex') && f.tagName !== 'SUMMARY') f.setAttribute('tabindex', '-1'); f.focus({ preventScroll: true }); return; }
    if (Date.now() - t0 < 2500) setTimeout(look, 120);
  })();
}
export function go(item) {
  close(); const g = item.go; S.navQ = ''; const box = document.getElementById('nav-q'); if (box) { box.value = ''; box.blur(); } if (S.navOpen) { S.navOpen = false; document.body.classList.remove('no-scroll'); }
  const sub = g.head ? tabFor(g.tab, g.head) : '', dest = '#' + g.tab + (sub ? '/' + sub : '');
  const here = location.hash === dest || (!sub && location.hash.split('/')[0] === '#' + g.tab);
  if (!here) location.hash = dest; else render();
  setTimeout(() => {
    if (g.act && ACT[g.act]) { const el = document.createElement('button'); if (g.id) el.dataset.id = g.id; ACT[g.act](el); }
    else if (g.head) jumpTo(g.head);
    else { const m = document.getElementById('main'); if (m) { window.scrollTo({ top: 0 }); m.focus({ preventScroll: true }); } }
  }, here ? 30 : 260);
}

// ---------- the list ----------
function listEl() {
  if (Q.el) return Q.el;
  const el = document.createElement('div'); el.id = 'nav-results'; el.className = 'nav-results'; el.setAttribute('role', 'listbox'); el.setAttribute('aria-label', 'Search results'); el.hidden = true;
  el.addEventListener('mousedown', e => e.preventDefault()); // keep focus in the box
  el.addEventListener('click', e => { const o = e.target.closest('[role=option]'); if (o) go(Q.items[+o.dataset.i]); });
  el.addEventListener('mousemove', e => { const o = e.target.closest('[role=option]'); if (o && +o.dataset.i !== Q.i) { Q.i = +o.dataset.i; paintSel(); } });
  document.body.appendChild(el); return (Q.el = el);
}
const hl = (text, q) => { let h = esc(text); for (const p of norm(q).split(/\s+/).filter(x => x.length > 1)) { const i = norm(text).indexOf(p); if (i >= 0 && norm(text).length === String(text).length) { const raw = String(text); h = esc(raw.slice(0, i)) + '<mark>' + esc(raw.slice(i, i + p.length)) + '</mark>' + esc(raw.slice(i + p.length)); break; } } return h; };
function paint() {
  const el = listEl(), inp = Q.input; if (!inp) return; const q = inp.value;
  Q.items = results(q); Q.i = Math.min(Q.i, Math.max(0, Q.items.length - 1));
  if (!q.trim()) { close(); return; }
  el.innerHTML = Q.items.length ? Q.items.map((it, i) => `<div role="option" id="nr-${i}" data-i="${i}" class="nr-item" aria-selected="${i === Q.i}"><span class="nr-ic" aria-hidden="true">${icon(it.icon)}</span><span class="nr-txt"><b>${hl(it.label, q)}</b><small>${esc(it.sub || '')}</small></span><span class="nr-kind">${it.kind}</span></div>`).join('') + '<p class="nr-foot" aria-hidden="true"><kbd>↑</kbd><kbd>↓</kbd> move · <kbd>Enter</kbd> open · <kbd>Esc</kbd> close</p>'
    : `<p class="nr-empty">Nothing found for “${esc(q)}”. Try a name, a phone number, or a word like “payslip”, “PhilHealth” or “hours”.</p>`;
  el.hidden = false; place(); inp.setAttribute('aria-expanded', 'true'); paintSel();
  const live = document.getElementById('nav-live'); if (live) live.textContent = Q.items.length ? `${Q.items.length} result${Q.items.length > 1 ? 's' : ''}` : 'No results';
}
function paintSel() { if (!Q.el) return; Q.el.querySelectorAll('[role=option]').forEach(o => o.setAttribute('aria-selected', String(+o.dataset.i === Q.i))); const cur = Q.el.querySelector(`#nr-${Q.i}`); if (Q.input) Q.input.setAttribute('aria-activedescendant', cur ? cur.id : ''); if (cur) cur.scrollIntoView({ block: 'nearest' }); }
function place() {
  const r = Q.input.getBoundingClientRect(), el = Q.el, vw = innerWidth, w = Math.min(vw - 16, Math.max(r.width, 380));
  let left = r.left; if (left + w > vw - 8) left = Math.max(8, vw - 8 - w);
  el.style.width = w + 'px'; el.style.left = left + 'px'; el.style.top = (r.bottom + 6) + 'px'; el.style.maxHeight = Math.max(200, innerHeight - r.bottom - 20) + 'px';
}
export function close() {
  if (Q.el) Q.el.hidden = true; if (Q.input) { Q.input.setAttribute('aria-expanded', 'false'); Q.input.removeAttribute('aria-activedescendant'); }
  if (Q.pal) { Q.pal.remove(); Q.pal = null; Q.input = null; }
}
// the menu is shrunk to icons, hidden (phone) or this is the kiosk: a box at the top of the screen instead
function palette() {
  close(); const p = document.createElement('div'); p.className = 'nav-pal'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', 'Search the dashboard');
  p.innerHTML = `<div class="nav-pal-box nav-search"><span class="ns-ic" aria-hidden="true">${icon('search')}</span><label class="sr" for="nav-pal-q">Search the dashboard</label><input id="nav-pal-q" type="search" autocomplete="off" spellcheck="false" placeholder="Search pages, clients, staff, settings…" role="combobox" aria-controls="nav-results" aria-expanded="false" aria-autocomplete="list"></div>`;
  p.addEventListener('mousedown', e => { if (e.target === p) { e.preventDefault(); close(); } });
  document.body.appendChild(p); Q.pal = p; Q.input = p.querySelector('input'); Q.input.focus();
}
export function openSearch() {
  const box = document.getElementById('nav-q');
  const r = box && box.getBoundingClientRect();
  const visible = box && box.offsetParent !== null && !document.querySelector('.admin.mini') && r.width > 60 && r.left >= 0 && r.right <= innerWidth && r.bottom > 0 && r.top < innerHeight && getComputedStyle(box).visibility !== 'hidden';
  if (visible) { box.focus(); box.select(); } else palette();
}

document.addEventListener('input', e => { const t = e.target; if (t.id !== 'nav-q' && t.id !== 'nav-pal-q') return; Q.input = t; Q.i = 0; if (t.id === 'nav-q') S.navQ = t.value; paint(); });
document.addEventListener('focusin', e => { if (e.target.id === 'nav-q') { Q.input = e.target; if (e.target.value.trim()) paint(); } });
document.addEventListener('focusout', e => { if (e.target.id === 'nav-q' || e.target.id === 'nav-pal-q') setTimeout(() => { const a = document.activeElement; if (!a || (a.id !== 'nav-q' && a.id !== 'nav-pal-q')) close(); }, 120); });
document.addEventListener('keydown', e => {
  const t = e.target, inBox = t && (t.id === 'nav-q' || t.id === 'nav-pal-q');
  if (inBox) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (Q.el && Q.el.hidden) paint(); const n = Q.items.length; if (n) { Q.i = (Q.i + (e.key === 'ArrowDown' ? 1 : -1) + n) % n; paintSel(); } return; }
    if (e.key === 'Enter') { e.preventDefault(); if (Q.items[Q.i]) go(Q.items[Q.i]); return; }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); const had = Q.el && !Q.el.hidden; if (t.id === 'nav-q' && !had) { t.value = ''; S.navQ = ''; t.blur(); } close(); return; }
    return;
  }
  const typing = t && (t.matches('input, textarea, select, [contenteditable]'));
  if (!S.canAdmin || !document.getElementById('modal')?.hidden) return;
  if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !typing && !e.altKey && !e.ctrlKey && !e.metaKey)) { e.preventDefault(); openSearch(); }
}, true);
addEventListener('hashchange', () => close());
addEventListener('resize', () => { if (Q.el && !Q.el.hidden && Q.input) place(); });
document.addEventListener('scroll', e => { if (Q.el && !Q.el.hidden && Q.input && !Q.el.contains(e.target)) place(); }, true);
Object.assign(ACT, { navSearch() { openSearch(); } });
