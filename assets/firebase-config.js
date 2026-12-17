// REAL Barbers' web app (Firebase project realbarbers-4b11f), from Firebase console → Project settings → Your apps.
// The GitHub Pages preview and localhost still run the demo (see fb.js); the live site is on Firebase Hosting.
// These values are public by design; the security rules in firestore.rules protect the data.
export const firebaseConfig = {
  apiKey: 'AIzaSyDOhN_pJBSK44ufYWegDR_2C51ebN3WsCs',
  authDomain: 'realbarbers-4b11f.firebaseapp.com',
  projectId: 'realbarbers-4b11f',
  storageBucket: 'realbarbers-4b11f.firebasestorage.app',
  messagingSenderId: '975904634269',
  appId: '1:975904634269:web:e969b14d832136ca68ab74'
};

// App Check (optional): proves calls come from this website, not a script. Paste the reCAPTCHA Enterprise site key
// from Firebase console → App Check → your web app. Leave it '' to keep App Check off. See README → Security.
export const APP_CHECK_SITE_KEY = '';

// Phone notifications (optional): Firebase console → Project settings → Cloud Messaging → Web Push certificates →
// Generate key pair, then paste the key here. Leave it '' and the dashboard only notifies while it's open.
export const VAPID_KEY = 'BMXKBtCUniAY8NzxV8e7YqXS4pjXAt60NXH8ypfiAKlVtxwchZZQGOA0KTttxvDbsZd9QZUWJ4hkVPE2k4FtcLc';

// Must match the region in functions/index.js
export const FUNCTIONS_REGION = 'asia-southeast1';
