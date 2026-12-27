// My visits: clients log in with their mobile number and a code sent by text, then see their bookings,
// past visits, receipts and loyalty card, and can book the same again in one tap.
import { db, call, demo, demoBar } from './fb.js';
import { confirmBox } from './confirm-box.js';
import { installCard, netBanner, registerSW } from './pwa.js';
import { $, esc, money, fmtDate, fmtTime, MONTHS, STARTER, brand, BACK_IC, fmtBday, phNow, loyaltyState, loyaltySummary } from './shared.js';

const KEY = 'rb-session';
const S = { info: { ...STARTER }, allVisits: false, session: '', step: 'phone', via: 'phone', email: '', phone: '', code: '', busy: false, err: '', demoCode: '', data: null, loading: false };
try { S.session = localStorage.getItem(KEY) || ''; } catch (_) {}
try { const me = JSON.parse(localStorage.getItem('rb-me') || 'null'); if (me && me.phone) S.phone = me.phone; if (me && me.email) S.email = me.email; if (localStorage.getItem('rb-login-via') === 'email') S.via = 'email'; } catch (_) {}
const shop = () => S.info.shop || STARTER.shop;
const m = n => money(n, shop().currency || '₱');

function shell(inner) {
  return `${demoBar ? demoBar('') : ''}<header class="site-head"><div class="wrap head-in"><a class="wordmark" href="./">${brand(shop().wordmark || shop().name)}</a><nav class="site-nav"><a class="btn btn-accent btn-sm" href="./#book">Book now</a></nav></div></header>
  <main class="wrap acct"><a class="pop-back page-back-link" href="./">${BACK_IC}<span>Back to the website</span></a>${inner}</main>
  <footer class="site-foot"><div class="wrap"><span>${esc(shop().name)} · ${esc(shop().phone || '')}</span><span><a href="terms.html">Booking Terms</a> · <a href="privacy.html">Privacy Policy</a></span></div></footer>`;
}
function render() {
  const a = document.activeElement, id = a && a.id;
  $('#app').innerHTML = shell(S.session ? home() : login());
  if (id) document.getElementById(id)?.focus();
}

function login() {
  const code = S.step === 'code', em = S.via === 'email';
  return `<section class="acct-login acct-card">
    <p class="eyebrow">My visits</p><h1>${code ? 'Enter your code' : em ? 'Log in with your email' : 'Log in with your number'}</h1>
    <p class="muted">${code ? (em ? `We emailed a 6-digit code to <b>${esc(S.email)}</b>. It expires in 10 minutes. Not there after a minute? Check Spam or Promotions.` : `If <b>${esc(S.phone)}</b> has a booking or visit with us, we texted it a 6-digit code. It expires in 10 minutes. No text after a minute? Use the number you booked with.`) : `See your bookings, receipts and loyalty card, and book the same again in one tap. Use the ${em ? 'email' : 'number'} you book with.`}</p>
    ${code ? '' : `<div class="seg acct-via" role="group" aria-label="Log in with"><button type="button" data-act="via" data-v="phone" aria-pressed="${!em}">Mobile number</button><button type="button" data-act="via" data-v="email" aria-pressed="${em}">Email</button></div>`}
    <form id="login-form" class="stack" novalidate>
      ${code ? `<div class="field"><label for="ac-code">Code</label><input id="ac-code" class="code-in" inputmode="numeric" autocomplete="one-time-code" maxlength="6" value="${esc(S.code)}" placeholder="••••••" required></div>
        ${S.demoCode ? `<p class="demo-code">Demo: no ${em ? 'email' : 'text'} is sent. Your code is <b>${esc(S.demoCode)}</b>.</p>` : ''}`
      : em ? `<div class="field"><label for="ac-email">Email</label><input id="ac-email" type="email" inputmode="email" autocomplete="email" value="${esc(S.email)}" placeholder="name@gmail.com" required></div>`
      : `<div class="field"><label for="ac-phone">Mobile number</label><input id="ac-phone" type="tel" inputmode="tel" autocomplete="tel" value="${esc(S.phone)}" placeholder="0917 123 4567" required></div>`}
      ${S.err ? `<p class="err" role="alert">${esc(S.err)}</p>` : ''}
      <button class="btn btn-accent btn-lg" type="submit" ${S.busy ? 'disabled' : ''}>${S.busy ? '<span class="spinner"></span>' : code ? 'Log in' : em ? 'Email me a code' : 'Text me a code'}</button>
      ${code ? `<div class="row" style="justify-content:space-between"><button type="button" class="link-btn" data-act="back">Use another ${em ? 'email' : 'number'}</button><button type="button" class="link-btn" data-act="resend">Send a new code</button></div>` : ''}
    </form>
    ${demo && !code ? `<p class="muted small">Demo: try ${em ? 'marco.reyes@example.com' : '0917 000 0100'} (Marco Reyes).</p>` : ''}
  </section>`;
}

// ---------- My visits: Home · Visits · Coupons · Profile ----------
const SV = { pin: '<path d="M10 18s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10Z"/><circle cx="10" cy="8" r="2.2"/>', cal: '<rect x="3" y="4.5" width="14" height="12.5" rx="2"/><path d="M3 8.5h14M7 2.5v4M13 2.5v4M10 11v4M8 13h4"/>',
  edit: '<path d="M12.5 4.5l3 3L7 16H4v-3l8.5-8.5Z"/>', receipt: '<path d="M5 2.5h10v15l-2-1.3-1.5 1.3-1.5-1.3-1.5 1.3L7 16.2l-2 1.3v-15Z"/><path d="M7.5 7h5M7.5 10h5"/>',
  again: '<path d="M16 10a6 6 0 1 1-1.8-4.3M16 3.5v3.2h-3.2"/>', gift: '<rect x="3" y="8" width="14" height="9" rx="1.5"/><path d="M2.5 8h15M10 8v9M10 8c-1-2.8-4.5-4-4.5-1.5S10 8 10 8Zm0 0c1-2.8 4.5-4 4.5-1.5S10 8 10 8Z"/>',
  cut: '<circle cx="5.5" cy="14.5" r="2.5"/><circle cx="14.5" cy="14.5" r="2.5"/><path d="M7.3 12.7 15 3M12.7 12.7 5 3"/>', home: '<path d="M3 9.5 10 3.5l7 6V17H3V9.5Z"/><path d="M8 17v-5h4v5"/>',
  hist: '<path d="M3.5 10a6.5 6.5 0 1 0 1.9-4.6M3.5 3.5v3h3"/><path d="M10 6.5V10l2.5 1.8"/>', ticket: '<path d="M3 6.5V5h14v1.5a2 2 0 0 0 0 4V12h0v3H3v-1.5a2 2 0 0 0 0-4V6.5Z"/><path d="M12 5v10" stroke-dasharray="1.6 1.6"/>',
  user: '<circle cx="10" cy="7" r="3.2"/><path d="M3.5 17c.8-3.2 3.4-5 6.5-5s5.7 1.8 6.5 5"/>', ok: '<circle cx="10" cy="10" r="7"/><path d="m7 10.2 2 2 4-4.2"/>', star: '<path d="m10 2.8 2.2 4.6 5 .6-3.7 3.4 1 5-4.5-2.5-4.5 2.5 1-5L2.8 8l5-.6L10 2.8Z"/>',
  chev: '<path d="m8 5 5 5-5 5"/>', cake: '<path d="M3.5 17h13v-5.5a1.5 1.5 0 0 0-1.5-1.5H5a1.5 1.5 0 0 0-1.5 1.5V17Z"/><path d="M3.5 13.5c1.5 1 3 1 4.3 0 1.4 1 2.8 1 4.3 0 1.4 1 2.9 1 4.4 0M10 10V7.5M10 5.5c-.8-.9-.8-1.8 0-3 .8 1.2.8 2.1 0 3Z"/>' };
const I = (n, c = '') => `<svg class="ic ${c}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SV[n]}</svg>`;
const TABS = [['home', 'Home', 'home'], ['visits', 'Visits', 'hist'], ['coupons', 'Coupons', 'ticket'], ['profile', 'Profile', 'user']];
const tabOf = () => { const h = (location.hash || '').slice(1); return TABS.some(t => t[0] === h) ? h : 'home'; };
const bookLink = a => a && (a.svc.length || a.barber) ? `./?${[a.svc.length ? 'svc=' + a.svc.join(',') : '', a.barber ? 'barber=' + encodeURIComponent(a.barber) : ''].filter(Boolean).join('&')}#book` : '';
const mapUrl = () => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent((shop().name || '') + ' ' + (shop().address || ''))}`;
const daysTo = date => { const t = phNow().date; return Math.round((new Date(date + 'T00:00:00Z') - new Date(t + 'T00:00:00Z')) / 864e5); };
const whenChip = u => { const n = daysTo(u.date); return n <= 0 ? 'Today' : n === 1 ? 'Tomorrow' : `in ${n} days`; };
const greet = () => { const h = Number(phNow().min) / 60; return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; };
const sinceText = d => { if (!d) return ''; const days = daysTo(d) * -1; return days >= 365 ? `${Math.floor(days / 365)} yr${days >= 730 ? 's' : ''}` : days >= 30 ? `${Math.floor(days / 30)} mo` : 'New'; };
const bookingLink = u => u.token ? `booking.html?id=${encodeURIComponent(u.id)}&t=${encodeURIComponent(u.token)}` : '';
function icsFor(u) { // a calendar file for the next visit, made in the browser
  const [y, mo, d] = u.date.split('-').map(Number), [h, mi] = String(u.time || '10:00').split(':').map(Number);
  const z = n => String(n).padStart(2, '0'), st = new Date(Date.UTC(y, mo - 1, d, h - 8, mi)), en = new Date(st.getTime() + 60 * 6e4), f = x => x.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//R3AL Barbers//EN', 'BEGIN:VEVENT', `UID:${u.id}@realbarbers`, `DTSTAMP:${f(new Date())}`, `DTSTART:${f(st)}`, `DTEND:${f(en)}`,
    `SUMMARY:${(shop().name || 'Barbershop')}: ${(u.services.join(' + ') || 'Haircut').replace(/[,;]/g, ' ')}`, `LOCATION:${String(shop().address || '').replace(/[,;]/g, ' ')}`,
    `DESCRIPTION:${u.barberName ? 'With ' + u.barberName + '. ' : ''}Please arrive 5 minutes early.`, 'BEGIN:VALARM', 'TRIGGER:-PT2H', 'ACTION:DISPLAY', 'DESCRIPTION:Haircut in 2 hours', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
}

function home() {
  if (S.loading && !S.data) return `<div class="mv"><div class="mv-skel"></div><div class="mv-skel tall"></div><div class="mv-skel"></div><p class="muted small" style="text-align:center"><span class="spinner"></span> Loading your visits…</p></div>`;
  if (!S.data) return `<div class="acct-card"><p class="err">${esc(S.err || 'Couldn’t load your visits.')}</p><button class="btn" data-act="reload">Try again</button></div>`;
  const tab = tabOf(), d = S.data;
  const nav = `<nav class="mv-tabs" aria-label="My visits">${TABS.map(([k, label, ic]) => `<a href="#${k}" aria-current="${k === tab ? 'page' : 'false'}">${I(ic)}<span>${label}${k === 'coupons' && (d.coupons || []).length ? ` <b class="mv-count">${d.coupons.length}</b>` : ''}</span></a>`).join('')}</nav>`;
  return `<div class="mv">${nav}${({ home: mvHome, visits: mvVisits, coupons: mvCoupons, profile: mvProfile })[tab](d)}</div>`;
}
function loyCard(d) {
  const L = d.loyalty; if (!L || !L.every) return '';
  const st = loyaltyState(L, L.visits), n = Math.min(L.every, 12);
  return `<section class="mv-loy" aria-label="Loyalty card"><div class="mv-loy-top"><span class="mv-loy-name">${esc((shop().wordmark || 'R3AL') .split(' ')[0])} CARD</span><span class="mv-loy-count">${st.k}/${L.every}</span></div>
    <div class="mv-stamps">${Array.from({ length: n }, (_, i) => { const last = i === n - 1; return `<span class="${i < st.k ? 'on' : ''}${last ? ' gift' : ''}">${i < st.k ? I('ok') : last ? I('gift') : i + 1}</span>`; }).join('')}</div>
    <p class="mv-loy-line">${esc(st.line || 'Every visit gets a stamp')}</p><p class="mv-loy-sub">${esc(loyaltySummary(L).replace(/^v/, 'V'))}.</p></section>`;
}
function nextCard(u) {
  const link = bookingLink(u), walk = u.source === 'walk-in', dt = new Date(u.date + 'T00:00:00');
  const head = walk ? `Walk-in${u.queueNo ? ' #' + u.queueNo : ''} · today` : `${dt.toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric' })} · ${fmtTime(u.time)}`;
  const pend = u.status === 'pending_payment';
  return `<section class="mv-next${pend ? ' pend' : ''}"><div class="mv-next-top"><span class="eyebrow">Next visit</span><span class="mv-chip">${esc(whenChip(u))}</span></div>
    <h2>${esc(head)}</h2><p class="muted">${esc(u.services.join(' + ') || 'Visit')}${u.barberName ? ' · with ' + esc(u.barberName) : walk ? ' · next free barber' : ''}${u.people > 1 ? ' · 2 people' : ''}</p>
    ${pend ? `<p class="mv-note warn">Waiting for your down payment. Your slot is only held for a short time.</p>` : u.paid ? `<p class="mv-note good">${I('ok')} Down payment received</p>` : ''}
    <div class="mv-acts">${pend && link ? `<a class="btn btn-accent" href="${esc(link)}">Pay down payment</a>` : `<a class="btn" href="${esc(mapUrl())}" target="_blank" rel="noopener">${I('pin')} Directions</a>${walk ? '' : `<button type="button" class="btn" data-act="ics" data-id="${esc(u.id)}">${I('cal')} Calendar</button>`}${link ? `<a class="btn" href="${esc(link)}">${I('edit')} Manage</a>` : ''}`}</div></section>`;
}
function mvHome(d) {
  const first = String(d.name || '').split(' ')[0] || 'there', again = bookLink(d.again), next = d.upcoming[0], more = d.upcoming.slice(1);
  const fav = d.favBarber;
  return `<section class="mv-hi"><div><p class="eyebrow">${greet()}</p><h1>${esc(first)}</h1></div><a class="mv-av" href="#profile" aria-label="Your profile">${esc(String(d.name || '?').split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase())}</a></section>
    ${next ? nextCard(next) : `<section class="mv-next empty"><span class="eyebrow">Next visit</span><h2>Nothing booked yet</h2><p class="muted">Pick a time that suits you. It takes about a minute.</p></section>`}
    ${more.length ? `<section class="acct-card"><h2>Also booked</h2>${more.map(u => { const l = bookingLink(u); return `<div class="mv-also"><div><b>${esc(fmtDate(u.date, true))} · ${esc(fmtTime(u.time))}</b><div class="muted small">${esc(u.services.join(' + ') || 'Visit')}${u.barberName ? ' · ' + esc(u.barberName) : ''}</div></div>${l ? `<a class="btn btn-sm" href="${esc(l)}">${u.status === 'pending_payment' ? 'Pay' : 'Manage'}</a>` : ''}</div>`; }).join('')}</section>` : ''}
    <div class="mv-book">${again ? `<a class="btn btn-accent btn-lg" href="${esc(again)}">${I('again')} Book the same again</a>` : ''}<a class="btn btn-lg" href="./#book">Book something new</a></div>
    ${loyCard(d)}
    ${fav ? `<a class="mv-fav" href="./?barber=${encodeURIComponent(fav.id)}#book"><span class="mv-fav-ic">${I('cut')}</span><span><small class="eyebrow">Your barber</small><b>${esc(fav.name)}</b></span><span class="muted small">Book with ${esc(fav.name.split(' ')[0])} ${I('chev')}</span></a>` : ''}
    ${(d.coupons || []).length ? `<a class="mv-ticket mini" href="#coupons"><span><b>${esc(d.coupons[0].label)}</b><small>${d.coupons.length > 1 ? `You have ${d.coupons.length} coupons` : 'You have a coupon'}</small></span>${I('chev')}</a>` : ''}
    ${d.birthday ? `<p class="mv-bday">${I('cake')} Birthday ${esc(fmtBday(d.birthday))}: your haircut is on us that week.</p>` : ''}`;
}
function mvVisits(d) {
  const shown = S.allVisits ? d.visits : d.visits.slice(0, 8), g = shop().googleUrl;
  const groups = []; shown.forEach(v => { const k = (v.date || '').slice(0, 7), last = groups[groups.length - 1]; if (last && last.k === k) last.list.push(v); else groups.push({ k, list: [v] }); });
  const mon = k => { const [y, mo] = k.split('-').map(Number); return `${MONTHS[mo - 1]} ${y}`; };
  return `<section class="mv-head"><h1>Your visits</h1></section>
    <div class="mv-stats"><div><b>${d.visitCount}</b><small>visit${d.visitCount === 1 ? '' : 's'}</small></div><div><b>${esc(sinceText(d.since) || '–')}</b><small>with us</small></div><div><b>${esc(d.favBarber ? d.favBarber.name.split(' ')[0] : '–')}</b><small>usual barber</small></div></div>
    ${d.visits.length ? groups.map(gr => `<p class="eyebrow mv-mon">${esc(mon(gr.k))}</p><div class="mv-tl">${gr.list.map((v, i) => { const re = bookLink(v.again);
      return `<article class="mv-visit"><div class="mv-visit-top"><b>${esc(v.services.join(' + ') || 'Visit')}</b><span class="num">${m(v.total)}</span></div><p class="muted small">${esc(fmtDate(v.date, true))}${v.barberName ? ' · ' + esc(v.barberName) : ''}</p>
        <div class="mv-acts sm">${v.receipt ? `<a class="btn btn-sm" href="receipt.html?id=${encodeURIComponent(v.receipt.id)}&t=${encodeURIComponent(v.receipt.t)}">${I('receipt')} Receipt</a>` : ''}${re ? `<a class="btn btn-sm" href="${esc(re)}">${I('again')} Rebook</a>` : ''}${g && gr === groups[0] && i === 0 ? `<a class="btn btn-sm btn-ghost" href="${esc(g)}" target="_blank" rel="noopener">${I('star')} Review us</a>` : ''}</div></article>`; }).join('')}</div>`).join('')
    : `<div class="acct-card"><p class="muted">Your visits show here after your first cut.</p><a class="btn btn-accent" href="./#book" style="justify-self:start">Book now</a></div>`}
    ${d.visits.length > 8 && !S.allVisits ? `<button type="button" class="btn" data-act="allVisits">Show all ${d.visits.length} visits</button>` : ''}`;
}
function mvCoupons(d) {
  const L = d.loyalty, st = L && L.every ? loyaltyState(L, L.visits) : null, cps = d.coupons || [];
  return `<section class="mv-head"><h1>Coupons</h1><p class="muted small">Show this page at checkout. Each coupon is used once.</p></section>
    ${cps.length ? cps.map(cp => `<div class="mv-ticket"><div><b>${esc(cp.label)}</b><small>${esc(cp.note || 'Use it on your next visit')}</small>${cp.expires ? `<small>Until ${esc(fmtDate(cp.expires))}</small>` : ''}</div><span class="mv-ticket-stub">Show at<br>checkout</span></div>`).join('')
      : `<div class="acct-card mv-empty"><p>No coupons right now.</p><p class="muted small">The shop sends them for birthdays, promos and loyalty rewards.</p></div>`}
    ${st && st.ahead ? `<p class="eyebrow mv-mon">Coming up</p><div class="mv-reward">${I('gift')}<div><b>${esc(st.ahead.label.replace(/^./, c => c.toUpperCase()))}</b><small class="muted">${st.ahead.in === 1 ? 'On your next visit' : `After ${st.ahead.in - 1} more visit${st.ahead.in - 1 === 1 ? '' : 's'}`}</small></div></div>` : ''}
    ${d.birthday ? `<div class="mv-reward">${I('cake')}<div><b>Birthday haircut on us</b><small class="muted">The week of ${esc(fmtBday(d.birthday))}</small></div></div>` : `<div class="mv-reward">${I('cake')}<div><b>Birthday treat</b><small class="muted">Add your birthday the next time you book to get it.</small></div></div>`}`;
}
function mvProfile(d) {
  const row = (k, v) => `<div class="mv-prow"><small class="eyebrow">${k}</small><span>${v ? esc(v) : '<span class="muted">Not set</span>'}</span></div>`;
  return `<section class="mv-head"><h1>Profile</h1></section>
    <section class="acct-card">${row('Name', d.name)}${row('Mobile', d.phone)}${row('Email', d.email)}${row('Birthday', d.birthday ? fmtBday(d.birthday) : '')}
      <p class="muted small">Need to change these? Update them on your next booking or call ${esc(shop().phone || 'the shop')}.</p></section>
    <section class="acct-card"><h2>Visit us</h2><p>${esc(shop().address || '')}</p><div class="mv-acts"><a class="btn" href="${esc(mapUrl())}" target="_blank" rel="noopener">${I('pin')} Directions</a>${shop().googleUrl ? `<a class="btn" href="${esc(shop().googleUrl)}" target="_blank" rel="noopener">${I('star')} Review us on Google</a>` : ''}</div></section>
    <button type="button" class="btn mv-logout" data-act="logout">Log out</button>`;
}

async function load() {
  S.loading = true; render();
  try { S.data = await call('myAccount', { session: S.session }); S.err = ''; }
  catch (e) {
    if (e.code === 'unauthenticated' || /log in/i.test(e.message || '')) { S.session = ''; try { localStorage.removeItem(KEY); } catch (_) {} S.step = 'phone'; S.err = e.message; }
    else S.err = e.message || 'Couldn’t load your visits.';
  }
  S.loading = false; render();
}
async function sendCode() {
  S.busy = true; S.err = ''; render();
  try { const r = await call('requestCode', S.via === 'email' ? { email: S.email } : { phone: S.phone }); S.demoCode = r.demoCode || ''; S.step = 'code'; S.code = ''; }
  catch (e) { S.err = e.message || 'Couldn’t send a code. Try again.'; }
  S.busy = false; render();
}

document.addEventListener('submit', async e => {
  if (e.target.id !== 'login-form') return; e.preventDefault();
  if (S.step === 'phone') { if (S.via === 'email') S.email = $('#ac-email').value.trim(); else S.phone = $('#ac-phone').value.trim(); return sendCode(); }
  S.code = $('#ac-code').value.trim(); S.busy = true; S.err = ''; render();
  try { const r = await call('verifyCode', S.via === 'email' ? { email: S.email, code: S.code } : { phone: S.phone, code: S.code }); S.session = r.session; try { localStorage.setItem(KEY, r.session); } catch (_) {} S.busy = false; S.step = 'phone'; return load(); }
  catch (err) { S.err = err.message || 'That code isn’t right.'; }
  S.busy = false; render();
});
document.addEventListener('input', e => { if (e.target.id === 'ac-code' && e.target.value.replace(/\D/g, '').length === 6) $('#login-form').requestSubmit(); });
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const act = el.dataset.act;
  if (act === 'via') { S.via = el.dataset.v === 'email' ? 'email' : 'phone'; S.err = ''; try { localStorage.setItem('rb-login-via', S.via); } catch (_) {} render(); const f = $(S.via === 'email' ? '#ac-email' : '#ac-phone'); if (f) f.focus(); }
  if (act === 'back') { S.step = 'phone'; S.err = ''; S.demoCode = ''; render(); }
  if (act === 'resend') sendCode();
  if (act === 'reload') load();
  if (act === 'allVisits') { S.allVisits = true; render(); }
  if (act === 'ics') { const u = (S.data && S.data.upcoming || []).find(x => x.id === el.dataset.id); if (!u) return; const url = URL.createObjectURL(new Blob([icsFor(u)], { type: 'text/calendar' })), a = document.createElement('a'); a.href = url; a.download = 'real-barbers-visit.ics'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000); }
  if (act === 'logout') { if (!(await confirmBox('Log out?', 'You’ll need a code by text or email to see your visits again on this phone.', 'Log out'))) return; const t = S.session; S.session = ''; S.data = null; try { localStorage.removeItem(KEY); } catch (_) {} render(); call('logoutClient', { session: t }).catch(() => {}); }
  if (act === 'resetDemo') { const fb = await import('./fb.js'); fb.resetDemo(); }
});

addEventListener('hashchange', () => { if (S.session && S.data) { render(); scrollTo(0, 0); } });
render();
db.doc('public/info').get().then(s => { if (s.exists) { S.info = { ...STARTER, ...s.data(), shop: { ...STARTER.shop, ...(s.data().shop || {}) } }; render(); } }).catch(() => {});
if (S.session) load();
registerSW('sw.js'); netBanner(); installCard();
