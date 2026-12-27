// Staff sign-in page (the dashboard's own login, at the same unlisted address as the dashboard).
// Signs in with email and password, checks the account has dashboard access (admins/{uid}), then opens the dashboard.
import { db, call, login, logout, resetPassword, onAuth, demo } from './fb.js';
import { $, esc, STARTER, brand, themeBtn, phNow, fmtTime, DAYS, MONTHS } from './shared.js';
// eye icon for show / hide password (crossed out while the password is showing)
const EYE = on => on ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 5.1A10.5 10.5 0 0 1 12 5c6 0 9.5 7 9.5 7a17.6 17.6 0 0 1-3.2 4.2M6.6 6.6C4 8.3 2.5 12 2.5 12S6 19 12 19c1.9 0 3.6-.6 5-1.5"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>' : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7z"/><circle cx="12" cy="12" r="3"/></svg>';

const next = (() => { const n = new URLSearchParams(location.search).get('next') || ''; return /^#[\w-]*$/.test(n) ? n : ''; })();
const S = { busy: false, err: '', msg: '', show: false, checking: true, email: '', two: null, uid: '', fp: null };
const devKey = uid => 'rb-2fa-' + uid;
try { S.email = localStorage.getItem('rb-last-email') || ''; } catch (_) {}
const shop = STARTER.shop;
let hours = STARTER.hours;
db.doc('public/info').get().then(d => { if (d.exists && Array.isArray(d.data().hours)) { hours = d.data().hours; tick(); } }).catch(() => {});
// shop status and the time, in Philippine time
function status() {
  const n = phNow(), h = hours.find(x => x.d === n.dow) || {}, fmt = t => fmtTime(t).replace(':00', '');
  if (!h.closed && h.open && n.time >= h.open && n.time < h.close) return { open: true, text: `Open now · until ${fmt(h.close)}` };
  if (!h.closed && h.open && n.time < h.open) return { open: false, text: `Opens at ${fmt(h.open)}` };
  for (let i = 1; i <= 7; i++) { const x = hours.find(y => y.d === (n.dow + i) % 7); if (x && !x.closed && x.open) return { open: false, text: `Closed · opens ${i === 1 ? 'tomorrow' : DAYS[x.d]} ${fmt(x.open)}` }; }
  return { open: false, text: 'Closed' };
}
// Philippine time: morning until noon, afternoon until 6 PM, evening after (and before 5 AM)
const greet = () => { const m = phNow().min; return m >= 300 && m < 720 ? 'Good morning' : m >= 720 && m < 1080 ? 'Good afternoon' : 'Good evening'; };
// A verse for the day (King James Version, public domain); a new one each day
const VERSES = [
  ['And whatsoever ye do, do it heartily, as to the Lord, and not unto men.', 'Colossians 3:23'],
  ['I can do all things through Christ which strengtheneth me.', 'Philippians 4:13'],
  ['Commit thy works unto the LORD, and thy thoughts shall be established.', 'Proverbs 16:3'],
  ['This is the day which the LORD hath made; we will rejoice and be glad in it.', 'Psalm 118:24'],
  ['They are new every morning: great is thy faithfulness.', 'Lamentations 3:23'],
  ['Be strong and of a good courage; be not afraid, neither be thou dismayed: for the LORD thy God is with thee whithersoever thou goest.', 'Joshua 1:9'],
  ['And let us not be weary in well doing: for in due season we shall reap, if we faint not.', 'Galatians 6:9'],
  ['Trust in the LORD with all thine heart; and lean not unto thine own understanding.', 'Proverbs 3:5'],
  ['They shall run, and not be weary; and they shall walk, and not faint.', 'Isaiah 40:31'],
  ['Seest thou a man diligent in his business? he shall stand before kings.', 'Proverbs 22:29'],
  ['Establish thou the work of our hands upon us; yea, the work of our hands establish thou it.', 'Psalm 90:17'],
  ['Whatsoever thy hand findeth to do, do it with thy might.', 'Ecclesiastes 9:10']
];
const verse = () => { const d = new Date(phNow().date + 'T00:00:00'), n = Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 864e5); return VERSES[n % VERSES.length]; };
const dateLine = () => { const n = phNow(), d = new Date(n.date + 'T00:00:00'); return `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`; };
function tick() {
  const c = $('#si-clock'), st = $('#si-status'), g = $('#si-greet'); if (!c) return;
  c.textContent = fmtTime(phNow().time); const x = status(); st.textContent = x.text; st.parentElement.classList.toggle('open', x.open);
  if (g) g.textContent = greet();
}
setInterval(tick, 20000);

const IC = {
  mail: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2.5" y="4.5" width="15" height="11" rx="2"/><path d="m3 5.5 7 5.5 7-5.5"/></svg>',
  lock: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="4" y="9" width="12" height="8" rx="2"/><path d="M7 9V6.5a3 3 0 0 1 6 0V9"/></svg>',
  arrow: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12 5l-5 5 5 5"/></svg>'
};
// Owner two-step: a 6-digit code by email or text the first time the owner signs in on a device
function twoStep() {
  const t = S.two;
  return `<form id="tf-form" class="si-form" novalidate aria-labelledby="tf-h">
    <h2 class="si-h2" id="tf-h">Two-step check</h2>
    <p class="si-sub">The owner’s account needs a code on a new device.${t.to ? ` We sent it to <b>${esc(t.to)}</b>.` : ' Where should we send it?'}</p>
    <div class="si-chips tf-via" role="group" aria-label="Send the code by">
      <button type="button" data-act="tfSend" data-via="email" ${S.busy ? 'disabled' : ''}><b>${t.to && t.via === 'email' ? 'Send again' : 'Email me'}</b><span>${esc(t.email || 'your email')}</span></button>
      ${t.phone ? `<button type="button" data-act="tfSend" data-via="sms" ${S.busy ? 'disabled' : ''}><b>${t.to && t.via === 'sms' ? 'Send again' : 'Text me'}</b><span>${esc(t.phone)}</span></button>` : ''}
    </div>
    ${t.to ? `<label class="si-field" for="tf-code"><span class="si-lbl">6-digit code</span><span class="si-in tf-in"><input id="tf-code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]*" maxlength="6" placeholder="••••••" required aria-describedby="tf-help"></span></label>
    <p class="si-help" id="tf-help">${t.demoCode ? `Demo: no email or text is sent. Your code is <b>${esc(t.demoCode)}</b>.` : 'Check spam if the email doesn’t show up in a minute. The code works for 10 minutes.'}</p>
    <label class="si-check"><input type="checkbox" id="tf-remember" ${t.remember ? 'checked' : ''}> Remember this device for 30 days</label>` : ''}
    ${S.err ? `<p class="si-err" role="alert">${esc(S.err)}</p>` : ''}${S.msg ? `<p class="si-ok" role="status">${esc(S.msg)}</p>` : ''}
    ${t.to ? `<button class="si-btn" type="submit" ${S.busy ? 'disabled' : ''}>${S.busy ? '<span class="spinner"></span> Checking…' : 'Verify and open the dashboard'}</button>` : ''}
    <button type="button" class="si-link" data-act="tfCancel">Use a different account</button>
  </form>`;
}
// Forgot password: its own window. Ask for the email, send the shop's reset email, then "check your email" with
// Resend (after a minute), Open Gmail, Use a different email and Back to sign in.
const WAIT = 60;
function forgotBox() {
  const f = S.fp; if (!f) return '';
  const left = Math.max(0, Math.ceil((f.until - Date.now()) / 1000)), gmail = /@gmail\.com$/i.test(f.email);
  const body = f.step === 'sent' ? `
      <div class="fp-ic ok" aria-hidden="true">${IC.mail}</div>
      <h2 class="si-h2" id="fp-h">Check your email</h2>
      <p class="si-sub">If <b>${esc(f.email)}</b> has a dashboard sign-in, a link to set a new password is on its way from ${esc(shop.name)}.</p>
      <ul class="fp-tips"><li>It can take a minute. Look in <b>Spam</b> or <b>Promotions</b> too.</li><li>The link works for <b>1 hour</b>, and only once.</li><li>Asked more than once? Use the <b>newest</b> email.</li></ul>
      ${demo ? '<p class="si-help">Demo: no email is sent.</p>' : ''}
      ${f.err ? `<p class="si-err" role="alert">${esc(f.err)}</p>` : ''}${f.note ? `<p class="si-ok" role="status">${esc(f.note)}</p>` : ''}
      <div class="fp-actions">
        ${gmail ? '<a class="si-btn" href="https://mail.google.com/" target="_blank" rel="noopener">Open Gmail</a>' : ''}
        <button type="button" class="si-btn ${gmail ? 'si-btn-ghost' : ''}" id="fp-resend" data-act="fpSend" ${left || f.busy ? 'disabled' : ''}>${f.busy ? '<span class="spinner"></span> Sending…' : left ? `Resend link in ${left}s` : 'Resend link'}</button>
      </div>
      <div class="fp-links"><button type="button" class="si-link" data-act="fpAgain">Use a different email</button><button type="button" class="si-link" data-act="fpClose">Back to sign in</button></div>` : `
      <div class="fp-ic" aria-hidden="true">${IC.lock}</div>
      <h2 class="si-h2" id="fp-h">Reset your password</h2>
      <p class="si-sub">Type the email you sign in with. We’ll email you a link to choose a new password.</p>
      <form id="fp-form" class="si-form" novalidate>
        <label class="si-field" for="fp-email"><span class="si-lbl">Email</span><span class="si-in">${IC.mail}<input id="fp-email" type="email" inputmode="email" autocomplete="username" placeholder="name@example.com" value="${esc(f.email)}" required></span></label>
        ${f.err ? `<p class="si-err" role="alert">${esc(f.err)}</p>` : ''}
        <button class="si-btn" type="submit" ${f.busy ? 'disabled' : ''}>${f.busy ? '<span class="spinner"></span> Sending…' : 'Send reset link'}</button>
      </form>
      <div class="fp-links"><button type="button" class="si-link" data-act="fpClose">Back to sign in</button></div>`;
  return `<div class="fp-overlay" data-act="fpShade"><div class="fp-card" role="dialog" aria-modal="true" aria-labelledby="fp-h">
    <button type="button" class="fp-x" data-act="fpClose" aria-label="Close">×</button>${body}</div></div>`;
}
async function fpSend() {
  const f = S.fp; if (!f || f.busy) return;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email)) { f.err = 'Check the email address, like name@gmail.com.'; render(); $('#fp-email')?.focus(); return; }
  f.busy = true; f.err = ''; f.note = ''; render();
  try {
    let r = null;
    try { r = await call('sendPasswordReset', { email: f.email }); }
    catch (e) { if (/resource-exhausted|invalid-argument/.test(e.code || '')) throw e; r = { fallback: true }; } // server not ready: Firebase's own email
    if (r && r.fallback) await resetPassword(f.email).catch(() => {});
    if (f.step === 'sent') f.note = 'Sent again. Use the newest email.';
    f.step = 'sent'; f.until = Date.now() + WAIT * 1000; f.sends = (f.sends || 0) + 1;
    try { localStorage.setItem('rb-last-email', f.email); } catch (_) {}
  } catch (e) { f.err = e.message || 'Couldn’t send the email. Try again.'; }
  f.busy = false; render(); (f.step === 'sent' ? $('#fp-h') : $('#fp-email'))?.focus();
}
setInterval(() => { const f = S.fp, b = $('#fp-resend'); if (!f || !b || f.busy) return; const left = Math.max(0, Math.ceil((f.until - Date.now()) / 1000)); b.disabled = left > 0; b.textContent = left ? `Resend link in ${left}s` : 'Resend link'; }, 1000);
function fpOpen(email) { S.fp = { step: 'ask', email: email || '', busy: false, err: '', note: '', until: 0 }; S.err = ''; S.msg = ''; render(); const el = $('#fp-email'); if (el) { el.focus(); try { el.setSelectionRange(el.value.length, el.value.length); } catch (_) {} } }
function fpClose() { const f = S.fp; S.fp = null; if (f && f.email) S.email = f.email; render(); $('#si-email') ? ($('#si-pass') && S.email ? $('#si-pass') : $('#si-email')).focus() : null; }
document.addEventListener('keydown', e => {
  if (!S.fp) return;
  if (e.key === 'Escape') { e.preventDefault(); fpClose(); return; }
  if (e.key === 'Tab') { const box = document.querySelector('.fp-card'); if (!box) return; const f = [...box.querySelectorAll('button:not([disabled]),a[href],input')]; if (!f.length) return;
    const first = f[0], last = f[f.length - 1]; if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); } }
});
function render() {
  const a = document.activeElement, id = a && a.id, val = id === 'si-email' || id === 'fp-email' ? a.value : null, pv = $('#si-pass') ? $('#si-pass').value : '';
  if (S.fp && $('#fp-email')) S.fp.email = $('#fp-email').value.trim();
  const st = status();
  $('#app').innerHTML = `<main class="si">
    <aside class="si-brand" aria-hidden="true"><div class="si-brand-in">
      <img class="si-mark" src="../assets/logo.png" alt="" width="88" height="88">
      <p class="si-tag">Best looks,<br>realized.</p>
      <ul class="si-feats"><li>Schedule and walk-ins</li><li>Checkout and receipts</li><li>Pay, time in and payslips</li></ul>
      <p class="si-addr">${esc(shop.name)} · ${esc((shop.address || '').split(',').slice(-2).join(',').trim() || 'Antipolo')}</p></div></aside>
    <section class="si-main"><div class="si-box">
      <div class="si-top"><a class="si-back" href="../">${IC.arrow}<span>Website</span></a>${themeBtn()}</div>
      <img class="si-logo-sm" src="../assets/logo.png" alt="" width="64" height="64">
      <div class="si-head">
        <div class="si-meta"><span class="si-pill${st.open ? ' open' : ''}"><i></i><span id="si-status">${esc(st.text)}</span></span><span class="si-date">${esc(dateLine())} · <b id="si-clock">${fmtTime(phNow().time)}</b></span></div>
        <p class="si-eyebrow">Staff sign in</p>
        <h1 class="si-h"><span id="si-greet">${greet()}</span><span class="si-dot">.</span></h1>
        <p class="si-sub">Sign in to start your shift.</p>
        ${(() => { const [t, ref] = verse(); return `<figure class="si-verse"><blockquote>“${esc(t)}”</blockquote><figcaption>${esc(ref)} <span>KJV</span></figcaption></figure>`; })()}
      </div>
      ${S.checking ? '<div class="si-wait"><span class="spinner"></span><span>Checking your sign-in…</span></div>' : S.two ? twoStep() : `
      <form id="si-form" class="si-form" novalidate>
        <label class="si-field" for="si-email"><span class="si-lbl">Email</span><span class="si-in">${IC.mail}<input id="si-email" type="email" inputmode="email" autocomplete="username" placeholder="name@example.com" value="${esc(val ?? S.email)}" required></span></label>
        <label class="si-field" for="si-pass"><span class="si-lbl">Password</span><span class="si-in">${IC.lock}<input id="si-pass" type="${S.show ? 'text' : 'password'}" autocomplete="current-password" placeholder="••••••••" required><button type="button" class="si-eye" data-act="eye" aria-label="${S.show ? 'Hide' : 'Show'} password" aria-pressed="${S.show}" title="${S.show ? 'Hide' : 'Show'} password">${EYE(S.show)}</button></span></label>
        <div class="si-row"><span class="si-caps" id="si-caps" hidden>Caps Lock is on</span><button type="button" class="si-link" data-act="forgot">Forgot password?</button></div>
        ${S.err ? `<p class="si-err" role="alert">${esc(S.err)}</p>` : ''}${S.msg ? `<p class="si-ok" role="status">${esc(S.msg)}</p>` : ''}
        <button class="si-btn" type="submit" ${S.busy ? 'disabled' : ''}>${S.busy ? '<span class="spinner"></span> Signing in…' : 'Sign in'}</button>
      </form>
      ${demo ? `<div class="si-demo"><p>Demo: any password works. Sign in as</p><div class="si-chips">${[['alex@demo.realbarbers', 'Owner', 'Alex'], ['airyl@demo.realbarbers', 'Receptionist', 'Airyl'], ['lyndon@demo.realbarbers', 'Barber', 'Lyndon']].map(([e, r, n]) => `<button type="button" data-act="demo" data-email="${e}"><b>${n}</b><span>${r}</span></button>`).join('')}</div></div>` : ''}`}
      <p class="si-foot">For REAL Barbers staff only. Every sign-in is recorded.</p>
    </div></section></main>${forgotBox()}`;
  if (pv && $('#si-pass')) $('#si-pass').value = pv;
  if (id) { const el = document.getElementById(id); if (el) { el.focus(); if (val !== null) try { el.setSelectionRange(val.length, val.length); } catch (_) {} } }
}
document.addEventListener('keyup', e => { const c = $('#si-caps'); if (c && e.getModifierState) c.hidden = !e.getModifierState('CapsLock'); });
async function hasAccess(user) { try { return (await db.doc(`admins/${user.uid}`).get()).exists; } catch (_) { return false; } }
async function doLogin(email, pass) {
  S.busy = true; S.err = ''; S.msg = ''; render();
  try { await login(email, pass); try { localStorage.setItem('rb-last-email', email); } catch (_) {} }
  catch (e) { S.busy = false; S.err = /too-many/i.test(e.code || '') ? 'Too many tries. Wait a few minutes, or reset your password.' : /invalid|wrong|not-found|credential|user/i.test(e.code || e.message || '') ? 'Wrong email or password.' : 'Couldn’t sign in. Check the internet connection.'; render(); }
}
document.addEventListener('submit', async e => {
  if (e.target.id === 'tf-form') {
    e.preventDefault(); const code = ($('#tf-code') || {}).value || '', remember = !!($('#tf-remember') || {}).checked;
    if (!/^\d{6}$/.test(code.trim())) { S.err = 'Enter the 6-digit code.'; render(); return; }
    S.busy = true; S.err = ''; S.msg = ''; S.two.remember = remember; render();
    try { const r = await call('twoFaVerify', { code: code.trim(), remember }); try { if (r.device) localStorage.setItem(devKey(S.uid), r.device); } catch (_) {} location.replace('./' + next); }
    catch (er) { S.busy = false; S.err = er.message || 'That code isn’t right.'; render(); const c = $('#tf-code'); if (c) c.focus(); }
    return;
  }
  if (e.target.id === 'fp-form') { e.preventDefault(); S.fp.email = ($('#fp-email').value || '').trim(); fpSend(); return; }
  if (e.target.id !== 'si-form') return; e.preventDefault();
  const email = $('#si-email').value.trim(), pass = $('#si-pass').value;
  if (!email || !pass) { S.err = 'Enter your email and password.'; render(); return; }
  doLogin(email, pass);
});
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-act]'); if (!el) return; const a = el.dataset.act;
  if (a === 'eye') { S.show = !S.show; render(); $('#si-pass').focus(); }
  if (a === 'demo') doLogin(el.dataset.email, 'demo');
  if (a === 'forgot') fpOpen(($('#si-email') || {}).value ? $('#si-email').value.trim() : S.email);
  if (a === 'fpClose') fpClose();
  if (a === 'fpShade' && e.target === el) fpClose(); // tap outside the window
  if (a === 'fpSend') fpSend();
  if (a === 'fpAgain') { S.fp.step = 'ask'; S.fp.err = ''; S.fp.note = ''; render(); $('#fp-email')?.focus(); }
  if (a === 'tfSend') {
    S.busy = true; S.err = ''; S.msg = ''; render();
    try { const r = await call('twoFaSend', { via: el.dataset.via }); Object.assign(S.two, { to: r.to, via: el.dataset.via, demoCode: r.demoCode || '' }); S.msg = 'Code sent.'; }
    catch (er) { S.err = er.message || 'Couldn’t send the code. Try again.'; }
    S.busy = false; render(); const c = $('#tf-code'); if (c) c.focus();
  }
  if (a === 'tfCancel') { S.two = null; S.err = ''; S.msg = ''; await logout(); }
  if (a === 'resetDemo') { const fb = await import('./fb.js'); fb.resetDemo(); }
});
onAuth(async user => {
  if (!user) { S.checking = false; S.busy = false; render(); if (new URLSearchParams(location.search).has('forgot') && !S.fp) fpOpen(S.email); return; }
  if (await hasAccess(user)) {
    S.uid = user.uid; let dev = ''; try { dev = localStorage.getItem(devKey(user.uid)) || ''; } catch (_) {}
    let st = { ok: false }; try { st = await call('twoFaStatus', { device: dev }); } catch (_) {} // couldn't check: ask for the code anyway (the database rules need it)
    if (st.ok) { location.replace('./' + next); return; }
    S.checking = false; S.busy = false; S.err = ''; S.two = { email: st.email || '', phone: st.phone || '', to: '', via: '', remember: true }; render(); return;
  }
  S.checking = false; S.busy = false; S.err = `${user.email || 'This account'} has no dashboard access. Ask the owner for a sign-in.`; await logout(); render();
});
render();
