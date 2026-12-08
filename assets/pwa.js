// The two installable apps: the customer app (the website) and the staff app (the dashboard).
// Both are the same pages as on the web, so they use the same database; installing only adds a home-screen icon,
// a full-screen window, offline opening and phone notifications.
//  - install(): Android/desktop Chrome and Edge show their own install prompt; iPhone gets the Share → Add to Home
//    Screen steps (Safari has no prompt).
//  - enableClientPush(): a client turns on notifications for their bookings (needs the booking's private link).
//  - netBanner(): a strip at the top while the phone is offline.
import { call, demo, pushToken } from './fb.js';

let deferred = null;
export const standalone = () => { try { return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; } catch (_) { return false; } };
export const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; document.dispatchEvent(new CustomEvent('rb:installable')); });
addEventListener('appinstalled', () => { deferred = null; hideCard(); document.dispatchEvent(new CustomEvent('rb:installed')); });
export const canInstall = () => !standalone() && (!!deferred || isIOS());

export function registerSW(path = 'sw.js') {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return Promise.resolve(null);
  return navigator.serviceWorker.register(path).catch(() => null);
}

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// iPhone: Safari can't install by itself, so show the two taps
function iosSheet(name) {
  document.getElementById('app-sheet')?.remove();
  const el = document.createElement('div'); el.id = 'app-sheet'; el.className = 'app-sheet'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'app-sheet-h');
  el.innerHTML = `<div class="app-sheet-card"><h2 id="app-sheet-h">Add ${esc(name)} to your Home Screen</h2>
    <ol><li>Open this page in <b>Safari</b>.</li><li>Tap the <b>Share</b> button <span class="app-share" aria-hidden="true">⬆︎</span> at the bottom of the screen.</li><li>Scroll down and tap <b>Add to Home Screen</b>, then <b>Add</b>.</li></ol>
    <p class="muted small">Open it from the new icon to get notifications.</p><button type="button" class="btn btn-primary" data-sheet-close>Got it</button></div>`;
  const close = () => el.remove();
  el.addEventListener('click', e => { if (e.target === el || e.target.closest('[data-sheet-close]')) close(); });
  el.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  document.body.append(el); el.querySelector('[data-sheet-close]').focus();
}
export async function install(name = 'REAL Barbers') {
  if (deferred) { const d = deferred; deferred = null; d.prompt(); const r = await d.userChoice.catch(() => null); return r && r.outcome === 'accepted' ? 'accepted' : 'dismissed'; }
  if (isIOS() && !standalone()) { iosSheet(name); return 'ios'; }
  return 'unavailable';
}

// A small card on phones: "Get the app". Shown once per device until closed; never inside the installed app.
const HIDE = 'rb-app-card';
const hidden = () => { try { return localStorage.getItem(HIDE) === '1'; } catch (_) { return false; } };
function hideCard(remember) { document.getElementById('app-card')?.remove(); if (remember) { try { localStorage.setItem(HIDE, '1'); } catch (_) {} } }
export function installCard({ name = 'REAL Barbers', text = 'Book in two taps, get reminders and keep your loyalty card.', delay = 6000 } = {}) {
  if (standalone() || hidden() || matchMedia('(min-width: 921px)').matches) return;
  const show = () => {
    if (!canInstall() || document.getElementById('app-card') || hidden()) return;
    const el = document.createElement('div'); el.id = 'app-card'; el.className = 'app-card'; el.setAttribute('role', 'region'); el.setAttribute('aria-label', 'Get the app');
    el.innerHTML = `<img src="${new URL('./icons/app-192.png', import.meta.url).href}" alt="" width="40" height="40"><div class="app-card-t"><b>Get the ${esc(name)} app</b><span>${esc(text)}</span></div><button type="button" class="btn btn-sm btn-primary" data-app-install>Install</button><button type="button" class="app-card-x" aria-label="Not now" data-app-x>×</button>`;
    el.addEventListener('click', async e => {
      if (e.target.closest('[data-app-x]')) hideCard(true);
      else if (e.target.closest('[data-app-install]')) { const r = await install(name); if (r !== 'ios') hideCard(r === 'accepted'); }
    });
    document.body.append(el);
  };
  setTimeout(show, delay); document.addEventListener('rb:installable', () => setTimeout(show, 800), { once: true });
}

// Offline strip (customer pages). The dashboard has its own bar with unsent changes (dash/offline.js).
export function netBanner(text = 'You’re offline. Showing what was saved on this phone; booking needs internet.') {
  const draw = () => {
    let el = document.getElementById('net-strip');
    if (navigator.onLine !== false) { el?.remove(); return; }
    if (!el) { el = document.createElement('div'); el.id = 'net-strip'; el.className = 'net-strip'; el.setAttribute('role', 'status'); el.textContent = text; document.body.prepend(el); }
  };
  addEventListener('online', draw); addEventListener('offline', draw); draw();
}

// ---------- client notifications ----------
const CP = 'rb-cpush';
export const clientPushOn = () => { try { return !!localStorage.getItem(CP) && typeof Notification !== 'undefined' && Notification.permission === 'granted'; } catch (_) { return false; } };
export const pushSupported = () => typeof Notification !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window;
// id + t: the booking and its private link token (the server checks them before saving this phone)
export async function enableClientPush(id, t) {
  if (!pushSupported()) return { error: isIOS() && !standalone() ? 'On iPhone, add REAL Barbers to your Home Screen first (Share → Add to Home Screen), then open it from there.' : 'This browser can’t show notifications.' };
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return { error: 'Notifications are blocked. Allow them for this site in your phone’s settings, then try again.' };
  await registerSW(new URL('../sw.js', import.meta.url).href);
  const reg = await navigator.serviceWorker.ready.catch(() => null); if (!reg) return { error: 'Couldn’t turn on notifications on this phone.' };
  try {
    const tok = demo ? 'demo' : await pushToken(reg);
    if (!demo) await call('clientPush', { id, t, push: tok });
    try { localStorage.setItem(CP, tok); } catch (_) {}
    reg.showNotification('Notifications are on', { body: demo ? 'Demo: in the real app you’ll get your confirmation, reminders and changes here.' : 'You’ll get your confirmation, reminders and any changes to your booking here.', icon: new URL('./icons/app-192.png', import.meta.url).href }).catch(() => {});
    return { ok: true };
  } catch (e) { return { error: e.message || 'Couldn’t turn on notifications on this phone.' }; }
}
export async function disableClientPush(id, t) {
  let tok = ''; try { tok = localStorage.getItem(CP) || ''; localStorage.removeItem(CP); } catch (_) {}
  if (tok && !demo) { try { await call('clientPush', { id, t, push: tok, off: true }); } catch (_) {} }
  return { ok: true };
}
