// Picks the backend for every page.
// With firebase-config.js filled in, pages use Firebase. Without it, they run in demo mode:
// sample data kept in this browser only, no payments, no emails or texts.
import { firebaseConfig } from './firebase-config.js';

export const configured = !String(firebaseConfig.apiKey || '').startsWith('PASTE');
// The GitHub Pages preview always stays a demo, even after the real config is filled in (the live site is on Firebase Hosting).
// So does a copy opened on this computer (localhost), unless the address ends with ?live.
const q = new URLSearchParams(location.search), local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
export const demo = !configured || /\.github\.io$/.test(location.hostname) || q.has('demo') || (local && !q.has('live'));
const B = await import(demo ? './demo-backend.js' : './firebase-backend.js');
export const { db, call, login, logout, resetPassword, onAuth, uploadImage, deleteImage } = B;
export const resetDemo = B.resetDemo || (() => {});
export const synced = B.synced || (() => Promise.resolve());
export const checkReset = B.checkReset || (async () => ''), doReset = B.doReset || (async () => {}), useCode = B.useCode || (async () => ({}));
export const pushToken = B.pushToken || (async () => ''); // phone notifications (Firebase Cloud Messaging); the demo has none

export function demoBar(adminLink) {
  if (!demo) return '';
  return `<div class="demo-bar"><div class="wrap"><span><b>Demo</b> · Sample data, saved only in this browser. Payments, emails and texts are skipped.</span>
    <span class="row">${adminLink ? `<a class="btn btn-sm" href="${adminLink}">Open the dashboard</a>` : ''}<button type="button" class="btn btn-sm" data-act="resetDemo">Reset demo</button></span></div></div>`;
}
