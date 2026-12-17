// Real Firebase backend (used when firebase-config.js is filled in). Loads the Firebase web SDK from Google's CDN.
// db exposes a small chainable API: db.collection('x').where(...).onSnapshot(...), db.doc('x/y').set(...)
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
  getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager, waitForPendingWrites, collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, onSnapshot, query, where, orderBy, limit
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { getAuth, signInWithEmailAndPassword, onAuthStateChanged, signOut, sendPasswordResetEmail, verifyPasswordResetCode, confirmPasswordReset, checkActionCode, applyActionCode } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import { getFunctions, httpsCallable } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-functions.js';
import * as CFG from './firebase-config.js';
const { firebaseConfig, FUNCTIONS_REGION } = CFG;

const app = initializeApp(firebaseConfig);
// App Check: with a site key in firebase-config.js, every call to Firestore, Storage and the server carries a token
// that proves it came from this website. Loaded only when switched on, and before anything else talks to Firebase.
if (CFG.APP_CHECK_SITE_KEY) {
  try {
    const { initializeAppCheck, ReCaptchaEnterpriseProvider } = await import('https://www.gstatic.com/firebasejs/10.14.1/firebase-app-check.js');
    initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(CFG.APP_CHECK_SITE_KEY), isTokenAutoRefreshEnabled: true });
  } catch (e) { console.error('App Check did not start', e); }
}
// Pages that ask for it (the dashboard sets window.rbOffline) keep a copy of the data on the device, so they open and
// keep working without internet; changes made offline are sent when the connection is back.
const fs = (() => {
  if (typeof window !== 'undefined' && window.rbOffline) { try { return initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }); } catch (_) {} }
  return getFirestore(app);
})();
// A write only finishes when the server confirms it. Offline that never happens until the internet is back, so don't wait:
// Firestore keeps the change on the device and sends it later.
const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false;
const queued = p => { if (!offline()) return p; p.catch(e => console.error('sync failed', e)); return Promise.resolve(); };
export const synced = () => waitForPendingWrites(fs);
const fns = getFunctions(app, FUNCTIONS_REGION);
export const auth = getAuth(app);


const wrapDoc = s => ({ id: s.id, exists: s.exists(), data: () => s.data(), metadata: s.metadata });
const wrapQuery = s => ({ docs: s.docs.map(wrapDoc), size: s.size, empty: s.empty, metadata: s.metadata });

function docRef(path) {
  const r = doc(fs, path);
  return {
    id: r.id, path,
    get: async () => wrapDoc(await getDoc(r)),
    set: data => queued(setDoc(r, data)),
    update: data => queued(updateDoc(r, data)),
    delete: () => queued(deleteDoc(r)),
    onSnapshot: (next, err) => onSnapshot(r, s => next(wrapDoc(s)), err)
  };
}
function queryRef(path, parts = []) {
  const make = () => parts.length ? query(collection(fs, path), ...parts) : collection(fs, path);
  return {
    path,
    where: (f, op, v) => queryRef(path, [...parts, where(f, op, v)]),
    orderBy: (f, dir) => queryRef(path, [...parts, orderBy(f, dir)]),
    limit: n => queryRef(path, [...parts, limit(n)]),
    doc: id => docRef(id ? `${path}/${id}` : doc(collection(fs, path)).path),
    get: async () => wrapQuery(await getDocs(make())),
    onSnapshot: (next, err) => onSnapshot(make(), s => next(wrapQuery(s)), err)
  };
}
export const db = { doc: docRef, collection: p => queryRef(p) };

export async function call(name, data) {
  try { return (await httpsCallable(fns, name)(data)).data; }
  catch (e) { const err = new Error(e.message || 'Something went wrong.'); err.code = (e.code || '').replace('functions/', ''); throw err; }
}
export const login = (email, pass) => signInWithEmailAndPassword(auth, email, pass);
export const logout = () => signOut(auth);
export const resetPassword = email => sendPasswordResetEmail(auth, email);
// The dashboard's own "set a new password" page (reset.html): check the one-time code, then save the new password
export const checkReset = code => verifyPasswordResetCode(auth, code);
export const doReset = (code, pass) => confirmPasswordReset(auth, code, pass);
// other email links (verify email, undo an email change): read what the code is for, then use it
export const useCode = async code => { const info = await checkActionCode(auth, code); await applyActionCode(auth, code); return { email: info.data.email || '', previous: info.data.previousEmail || '' }; };
export const onAuth = fn => onAuthStateChanged(auth, fn);

// ---------- photos (Firebase Storage, folder site/) ----------
import { getStorage, ref as sref, uploadBytes, getDownloadURL, deleteObject } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js';
const storage = getStorage(app);
// blob: an already-resized JPEG. Returns { url, path }.
export async function uploadImage(blob, folder = 'gallery') {
  const path = `site/${folder}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  const r = sref(storage, path);
  await uploadBytes(r, blob, { contentType: 'image/jpeg', cacheControl: 'public,max-age=31536000' });
  return { url: await getDownloadURL(r), path };
}
export async function deleteImage(path) { if (path && path.startsWith('site/')) { try { await deleteObject(sref(storage, path)); } catch (_) {} } }

// Phone notifications: this device's push address for the dashboard's service worker (sw.js shows the notification)
export async function pushToken(reg) {
  if (!CFG.VAPID_KEY) throw new Error('Phone notifications aren’t set up yet (VAPID key in firebase-config.js).');
  const { getMessaging, getToken, isSupported } = await import('https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging.js');
  if (!(await isSupported())) throw new Error('This browser can’t get notifications. On iPhone, add the dashboard to the Home Screen first.');
  return getToken(getMessaging(app), { vapidKey: CFG.VAPID_KEY, serviceWorkerRegistration: reg });
}
