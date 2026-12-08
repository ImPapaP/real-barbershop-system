// Paste your web app config from Firebase console → Project settings → Your apps → Web app.
// These values are public by design; the security rules in firestore.rules protect the data.
export const firebaseConfig = {
  apiKey: 'PASTE_API_KEY',
  authDomain: 'your-project-id.firebaseapp.com',
  projectId: 'your-project-id',
  storageBucket: 'your-project-id.firebasestorage.app',
  messagingSenderId: 'PASTE_SENDER_ID',
  appId: 'PASTE_APP_ID'
};

// App Check (optional): proves calls come from this website, not a script. Paste the reCAPTCHA Enterprise site key
// from Firebase console → App Check → your web app. Leave it '' to keep App Check off. See README → Security.
export const APP_CHECK_SITE_KEY = '';

// Phone notifications (optional): Firebase console → Project settings → Cloud Messaging → Web Push certificates →
// Generate key pair, then paste the key here. Leave it '' and the dashboard only notifies while it's open.
export const VAPID_KEY = '';

// Must match the region in functions/index.js
export const FUNCTIONS_REGION = 'asia-southeast1';
