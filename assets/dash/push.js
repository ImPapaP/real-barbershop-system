// Dashboard · Phone notifications. Each device turns them on for itself (side menu → bell with a dot):
// the browser asks permission, then the device's push address is saved in pushTokens/ for the server, which sends
// new online bookings, GCash screenshots to check, walk-ins from the QR, staff requests and low stock to the owner
// (and booking news to the front desk). While the dashboard is open in the background, the same news shows as a
// notification from this page too (alerts.js pushLocal).
import { demo, pushToken } from '../fb.js';
import { ACT, S } from './state.js';
import { del, put, render, toast } from './core.js';
import { logAct, myRole } from './access.js';
import { canInstall, install, standalone } from '../pwa.js';

const KEY = 'rb-push';
export const pushOn = () => { try { return localStorage.getItem(KEY) === 'on' && typeof Notification !== 'undefined' && Notification.permission === 'granted'; } catch (_) { return false; } };
export function pushBtn() {
  const on = pushOn();
  return `<button type="button" class="btn btn-sm btn-ghost push-btn${on ? ' on' : ''}" data-act="pushToggle" aria-pressed="${on}" title="Phone notifications: ${on ? 'on' : 'off'}"><span aria-hidden="true">${on ? '📲' : '📵'}</span><span class="lbl">Notifications ${on ? 'on' : 'off'}</span></button>`;
}
// Install the staff app (Android/desktop prompt, or the iPhone steps). Hidden inside the installed app.
export function appBtn() {
  if (standalone() || !canInstall()) return '';
  return `<button type="button" class="btn btn-sm btn-ghost install-btn" data-act="appInstall" title="Install the REAL Staff app on this device"><img src="../assets/icons/staff-192.png" alt=""><span class="lbl">Install app</span></button>`;
}
document.addEventListener('rb:installable', () => render());
document.addEventListener('rb:installed', () => { toast('Installed. Open REAL Staff from your home screen.'); render(); });
const tokenId = t => String(t).replace(/[/\s]/g, '_').slice(0, 400);
Object.assign(ACT, {
  appInstall() { install('REAL Staff'); },
  async pushToggle() {
    if (typeof Notification === 'undefined' || !('serviceWorker' in navigator)) { toast('This browser can’t show notifications. On iPhone, add the dashboard to the Home Screen first.', 'bad'); return; }
    if (pushOn()) {
      try { localStorage.setItem(KEY, 'off'); const t = localStorage.getItem(KEY + '-token'); if (t) { await del('pushTokens', tokenId(t)); localStorage.removeItem(KEY + '-token'); } } catch (_) {}
      toast('Notifications off on this device'); render(); return;
    }
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') { toast('Notifications are blocked. Allow them in the browser’s site settings, then try again.', 'bad'); return; }
    try { localStorage.setItem(KEY, 'on'); } catch (_) {}
    const reg = await navigator.serviceWorker.ready.catch(() => null);
    if (!demo && reg) {
      try {
        const t = await pushToken(reg);
        if (t && await put('pushTokens', tokenId(t), { token: t, uid: (S.user && S.user.uid) || '', role: myRole(), staffId: (S.me && S.me.staffId) || '', at: Date.now(), device: navigator.userAgent.slice(0, 120) })) { try { localStorage.setItem(KEY + '-token', t); } catch (_) {} }
        logAct('settings', 'Turned on phone notifications on a device');
      } catch (e) { toast(e.message || 'Couldn’t turn on phone notifications.', 'bad'); }
    }
    if (reg) reg.showNotification('Notifications are on', { body: demo ? 'Demo: you’ll get these while the dashboard is open in the background.' : (myRole() === 'staff' ? 'You’ll get your new bookings, schedule answers and payslips here, even when the app is closed.' : 'You’ll get new bookings and requests here, even when the app is closed.'), icon: '../assets/logo-192.png' }).catch(() => {});
    toast('Notifications on for this device'); render();
  },
});
