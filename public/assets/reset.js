// Dashboard "Set a new password" page (r3al-hq-7m2k/reset.html), opened from the shop's reset email.
// Checks the one-time code from the link, asks for the new password twice, saves it, then sends the person to sign in.
// Expired or used links get a "Send a new link" button that opens Forgot password on the sign-in page.
import { checkReset, doReset, useCode, demo } from './fb.js';
import { $, esc, STARTER, themeBtn } from './shared.js';
// eye icon for show / hide password (crossed out while the password is showing)
const EYE = on => on ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 5.1A10.5 10.5 0 0 1 12 5c6 0 9.5 7 9.5 7a17.6 17.6 0 0 1-3.2 4.2M6.6 6.6C4 8.3 2.5 12 2.5 12S6 19 12 19c1.9 0 3.6-.6 5-1.5"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>' : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7z"/><circle cx="12" cy="12" r="3"/></svg>';

const q = new URLSearchParams(location.search), CODE = q.get('code') || q.get('oobCode') || '';
// Firebase sends every account email link here (one action URL for all templates): mode says which kind it is
const MODE = q.get('mode') || 'resetPassword';
const OTHER = { verifyEmail: ['Email confirmed', 'Your email address is confirmed. You can sign in now.'], recoverEmail: ['Email change undone', 'Your sign-in email is back to the old address. If you didn’t ask for the change, set a new password now to keep your account safe.'], verifyAndChangeEmail: ['Email changed', 'Your sign-in email is now the new address. Use it next time you sign in.'] };
const shop = STARTER.shop;
const S = { stage: 'checking', email: '', err: '', busy: false, show: false, p1: '', p2: '' };
const IC = {
  lock: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="4" y="9" width="12" height="8" rx="2"/><path d="M7 9V6.5a3 3 0 0 1 6 0V9"/></svg>',
  ok: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4.5 10.5l3.5 3.5 7.5-8"/></svg>',
  warn: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3.5l7 12.5H3z"/><path d="M10 8.5v3.5M10 14.4v.1"/></svg>',
  arrow: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12 5l-5 5 5 5"/></svg>'
};
// what a new password needs (shown as a live checklist)
const rules = (p1, p2) => [
  ['At least 8 characters', p1.length >= 8],
  ['Letters and numbers', /[a-z]/i.test(p1) && /\d/.test(p1)],
  ['Not your email', !!p1 && !S.email.toLowerCase().includes(p1.toLowerCase()) && p1.toLowerCase() !== S.email.split('@')[0].toLowerCase()],
  ['Both boxes match', !!p1 && p1 === p2]
];
function body() {
  if (S.stage === 'checking') return '<div class="si-wait"><span class="spinner"></span><span>Checking your link…</span></div>';
  if (S.stage === 'bad') return `<div class="fp-ic bad" aria-hidden="true">${IC.warn}</div>
    <h1 class="si-h2" id="rs-h">This link doesn’t work anymore</h1>
    <p class="si-sub">${CODE ? (MODE === 'resetPassword' ? 'Reset links work for 1 hour, and only once. It may have run out, or a newer email was sent after it.' : 'Email links work only once and run out after a while. It may have been used already.') : 'The link is missing part of its address. Open it straight from the email, or ask for a new one.'}</p>
    ${MODE === 'resetPassword' ? '<a class="si-btn" href="login.html?forgot=1">Send a new link</a>' : '<a class="si-btn" href="login.html">Go to sign in</a>'}
    <a class="si-link rs-center" href="login.html">Back to sign in</a>`;
  if (S.stage === 'other') { const [h, p] = OTHER[MODE]; return `<div class="fp-ic ok" aria-hidden="true">${IC.ok}</div>
    <h1 class="si-h2" id="rs-h" tabindex="-1">${esc(h)}</h1>
    <p class="si-sub">${esc(p)}${S.email ? ` <b>${esc(S.email)}</b>` : ''}</p>
    ${MODE === 'recoverEmail' ? '<a class="si-btn" href="login.html?forgot=1">Set a new password</a><a class="si-link rs-center" href="login.html">Sign in</a>' : '<a class="si-btn" href="login.html">Sign in</a>'}`; }
  if (S.stage === 'done') return `<div class="fp-ic ok" aria-hidden="true">${IC.ok}</div>
    <h1 class="si-h2" id="rs-h" tabindex="-1">Password changed</h1>
    <p class="si-sub">You can now sign in to the ${esc(shop.name)} dashboard with your new password${S.email ? ` as <b>${esc(S.email)}</b>` : ''}.</p>
    <a class="si-btn" href="login.html">Sign in</a>`;
  const list = rules(S.p1, S.p2), ready = list.every(r => r[1]);
  return `<div class="fp-ic" aria-hidden="true">${IC.lock}</div>
    <h1 class="si-h2" id="rs-h">Set a new password</h1>
    <p class="si-sub">For <b>${esc(S.email)}</b>. Pick something only you know; the shop never asks for it.</p>
    <form id="rs-form" class="si-form" novalidate>
      <input type="email" autocomplete="username" value="${esc(S.email)}" hidden readonly>
      <label class="si-field" for="rs-p1"><span class="si-lbl">New password</span><span class="si-in">${IC.lock}<input id="rs-p1" type="${S.show ? 'text' : 'password'}" autocomplete="new-password" value="${esc(S.p1)}" required aria-describedby="rs-rules"><button type="button" class="si-eye" data-act="eye" aria-label="${S.show ? 'Hide' : 'Show'} passwords" aria-pressed="${S.show}" title="${S.show ? 'Hide' : 'Show'} passwords">${EYE(S.show)}</button></span></label>
      <label class="si-field" for="rs-p2"><span class="si-lbl">Type it again</span><span class="si-in">${IC.lock}<input id="rs-p2" type="${S.show ? 'text' : 'password'}" autocomplete="new-password" value="${esc(S.p2)}" required></span></label>
      <ul class="rs-rules" id="rs-rules" aria-live="polite">${list.map(([t, ok]) => `<li class="${ok ? 'ok' : ''}"><span aria-hidden="true">${ok ? '✓' : '•'}</span>${esc(t)}<span class="sr">${ok ? ' (done)' : ' (not yet)'}</span></li>`).join('')}</ul>
      ${S.err ? `<p class="si-err" role="alert">${esc(S.err)}</p>` : ''}
      <button class="si-btn" type="submit" ${S.busy || !ready ? 'disabled' : ''}>${S.busy ? '<span class="spinner"></span> Saving…' : 'Save new password'}</button>
    </form>
    ${demo ? '<p class="si-help">Demo: the password isn’t really changed.</p>' : ''}`;
}
function render() {
  const a = document.activeElement, id = a && a.id, pos = a && typeof a.selectionStart === 'number' ? a.selectionStart : null;
  $('#app').innerHTML = `<main class="si rs"><section class="si-main"><div class="si-box">
      <div class="si-top"><a class="si-back" href="login.html">${IC.arrow}<span>Sign in</span></a>${themeBtn()}</div>
      <img class="si-logo-sm rs-logo" src="../assets/logo.png" alt="${esc(shop.name)}" width="64" height="64">
      ${body()}
      <p class="si-foot">For ${esc(shop.name)} staff only.</p>
    </div></section></main>`;
  if (id) { const el = document.getElementById(id); if (el) { el.focus(); if (pos !== null && el.setSelectionRange) try { el.setSelectionRange(pos, pos); } catch (_) {} } }
}
document.addEventListener('input', e => {
  if (e.target.id === 'rs-p1') S.p1 = e.target.value; else if (e.target.id === 'rs-p2') S.p2 = e.target.value; else return;
  S.err = ''; render();
});
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  if (el.dataset.act === 'eye') { S.show = !S.show; render(); $('#rs-p1')?.focus(); }
});
document.addEventListener('submit', async e => {
  if (e.target.id !== 'rs-form') return; e.preventDefault();
  if (!rules(S.p1, S.p2).every(r => r[1])) { S.err = 'The new password doesn’t meet every point in the list yet.'; render(); return; }
  S.busy = true; S.err = ''; render();
  try {
    await doReset(CODE, S.p1);
    S.stage = 'done'; S.p1 = S.p2 = ''; try { if (S.email) localStorage.setItem('rb-last-email', S.email); } catch (_) {}
    render(); $('#rs-h')?.focus();
  } catch (er) {
    const c = String(er.code || '');
    if (/expired|invalid-action|invalid-oob/.test(c)) { S.stage = 'bad'; S.busy = false; render(); return; }
    S.err = /weak-password/.test(c) ? 'That password is too easy to guess. Try a longer one.' : /network/.test(c) ? 'No internet connection. Check it and try again.' : 'Couldn’t save the password. Try again.';
  }
  S.busy = false; render();
});
render();
if (!CODE || (MODE !== 'resetPassword' && !OTHER[MODE])) { S.stage = 'bad'; render(); }
else if (MODE !== 'resetPassword') useCode(CODE).then(r => { S.email = (r && r.email) || ''; S.stage = 'other'; render(); }).catch(() => { S.stage = 'bad'; render(); });
else checkReset(CODE).then(email => { S.email = email || ''; S.stage = 'form'; render(); $('#rs-p1')?.focus(); }).catch(() => { S.stage = 'bad'; render(); });
