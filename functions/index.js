// REAL Barbers booking backend (Firebase Cloud Functions, 2nd gen).
//
// Booking lifecycle:
//   createBooking      website -> holds the slot(s) for 15 min, creates a PayMongo checkout
//   paymongoWebhook    PayMongo -> deposit paid: confirm booking, email + text the customer
//   expireHolds        every 5 min: unpaid holds expire and the slots open again
//   sendReminders      every 30 min: day-before email + text, 2-hour text
//   getBooking / rescheduleBooking / cancelBooking   the customer's booking link
//   syncSlots          keeps the public slot calendar in step with every appointment change,
//                      and texts waitlisted customers when a time frees up
//   joinWaitlist       website -> join the waitlist for a full day
//   sendRebookReminders daily: "time for a trim" text to clients last seen N days ago
//   sendTrimReminder   dashboard -> send that text to one client now
//   checkPromo         website -> check a promo code before booking
//   submitProof        booking link -> upload a GCash screenshot (pay-by-GCash bookings); the shop approves it
//   runningLate        booking link -> tell the shop you're running a few minutes late
//   rateVisit          booking link -> rate the visit after checkout
//   joinQueue          walk-in QR poster in the shop -> join today's walk-in queue (no deposit)
//   syncFacebookPhotos every 3 hours -> newest Facebook page photos into the website gallery
//   syncFacebookNow    dashboard -> the same, right away
//   syncSetmore        every 10 min: Setmore staff calendar links -> appointments (source 'setmore')
//   syncSetmoreNow     dashboard -> the same, right away
//   staffLogin         owner -> create, change or remove a staff member's dashboard sign-in and access level
//   submitEvaluation  saves one system evaluation questionnaire (evaluate.html)
//   twoFaStatus / twoFaSend / twoFaVerify / twoFaForget  owner two-step sign-in (a code by email or text on a new device)
//   setPin / pinUnlock / pinLock  owner PIN: unlock owner-only actions on a receptionist or staff account until Lock or sign-out
//   clockPunch         staff phone, after scanning the shop's time-clock QR -> time in / time out
//   sendDaySummary     dashboard -> text the end-of-day summary to the owner
import { onCall as onCallRaw, onRequest, HttpsError } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { onDocumentWritten, onDocumentCreated } from 'firebase-functions/v2/firestore';
import { setGlobalOptions } from 'firebase-functions/v2';
import { defineSecret, defineString } from 'firebase-functions/params';
import * as logger from 'firebase-functions/logger';
import { cleanFeedUrl, parseIcs, toAppointment, extDocId, planUpsert } from './src/setmore.js';
import crypto from 'node:crypto';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { getAuth } from 'firebase-admin/auth';
import { getMessaging } from 'firebase-admin/messaging';
import {
  validateRequest, policyOf, slotId, isActiveSlot, desiredSlots, slotStateFor, apptMins, startMs,
  verifyPaymongoSignature, rebookLink, newToken, tokenMatches, bookingCode, smsText, emailContent, eligibleBarbers,
  servicesById, blockTimes, phNow, addDays, normalizePhone, validEmail, parseSlotId, waitlistMatches, poEmail, poSms, poLines, payslipEmail, resetEmail,
  maskEmail, maskPhone, cleanEvaluation, googleReviewsView, promoCheck, cleanCode, validProofImage, cleanBday, receiptView, receiptSms, receiptEmail, queueItems, accountView, depositFor, cleanOptions, withOption, hasDeposit, lateLimit, refundOnCancel,
  lateFine, lateRateOf, shiftStartOf, shiftOf, roleOf, ACCESS, PERMS, cleanPerms, loyaltyFor, hoursFor
} from './src/core.js';
import { createCheckout, expireCheckout, sendSms, sendEmail } from './src/providers.js';

initializeApp();
const db = getFirestore();
setGlobalOptions({ region: 'asia-southeast1', maxInstances: 10 });

// ---------- configuration (see README: "Connect payments, SMS and email") ----------
const PAYMONGO_SECRET_KEY = defineSecret('PAYMONGO_SECRET_KEY');
const PAYMONGO_WEBHOOK_SECRET = defineSecret('PAYMONGO_WEBHOOK_SECRET');
const SEMAPHORE_API_KEY = defineSecret('SEMAPHORE_API_KEY');
const GMAIL_APP_PASSWORD = defineSecret('GMAIL_APP_PASSWORD');
const SITE_URL = defineString('SITE_URL', { description: 'Your website address, e.g. https://realbarbers.web.app' });
const SHOP_EMAIL = defineString('SHOP_EMAIL', { description: 'Gmail address that sends emails and receives booking alerts' });
const SMS_SENDER_NAME = defineString('SMS_SENDER_NAME', { default: '', description: 'Approved Semaphore sender name (leave blank to use your default)' });
const PAYMENT_METHODS = defineString('PAYMENT_METHODS', { default: 'gcash,paymaya,card,qrph', description: 'Comma-separated PayMongo payment methods enabled on your account' });
const NOTIFY_SECRETS = [SEMAPHORE_API_KEY, GMAIL_APP_PASSWORD];
const GOOGLE_MAPS_API_KEY = defineSecret('GOOGLE_MAPS_API_KEY'); // Places API (New) only, for live Google reviews
// App Check for the website's server calls: 'off' (default) or 'enforce'. Set APP_CHECK=enforce in functions/.env only
// after the website has had its App Check site key for a day (README → Security); then calls that don't come from
// the website (scripts, bots) are refused. Firestore and Storage are switched over in the Firebase console instead.
const APP_CHECK = defineString('APP_CHECK', { default: 'off', description: "App Check on server calls: 'off' or 'enforce'" });
const appCheckGate = handler => req => {
  if (APP_CHECK.value() === 'enforce' && !req.app) throw new HttpsError('unauthenticated', 'Please reload the page and try again.');
  return handler(req);
};
// Every callable below goes through the App Check gate.
const onCall = (opts, handler) => typeof opts === 'function' ? onCallRaw(appCheckGate(opts)) : onCallRaw(opts, appCheckGate(handler));

const site = () => SITE_URL.value().replace(/\/+$/, '');
const bookingLink = (id, token) => `${site()}/booking.html?id=${encodeURIComponent(id)}&t=${encodeURIComponent(token)}`;
const apptRef = id => db.doc(`appointments/${id}`);
const slotRef = id => db.doc(`slots/${id}`);

// before the shop is set up (first owner sign-in), sign-in emails still need a name to show
const loadInfoOr = () => loadInfo().catch(() => ({ shop: { name: 'REAL Barbers', wordmark: 'R3AL BARBERS' } }));
async function loadInfo() {
  const s = await db.doc('public/info').get();
  if (!s.exists) throw new HttpsError('failed-precondition', 'Online booking isn’t set up yet. Please call the shop.');
  return s.data();
}
const barberName = (info, id) => ((info.barbers || []).find(b => b.id === id) || {}).name || '';
// "Any barber" bookings show no name to the client until the shop assigns someone
const apptBarber = (info, a) => a.anyBarber ? '' : barberName(info, a.barberId);

// Details used in emails and texts.
function view(id, a, info) {
  return {
    id, code: a.code, name: a.name, phone: a.phone, email: a.email, date: a.date, time: a.time,
    barberName: apptBarber(info, a),
    serviceNames: servicesById(info, a.serviceIds).map(s => (s ? withOption(s, a.options).name : 'Service')),
    depositMethod: a.deposit && a.deposit.method, depositStatus: (a.deposit && a.deposit.status) || '', depositNone: !!(a.deposit && a.deposit.status === 'none')
  };
}

async function notify(kind, id, a, info, { sms = true, email = true, shop = null } = {}) {
  const v = view(id, a, info);
  const smsCfg = { apiKey: SEMAPHORE_API_KEY.value(), sender: SMS_SENDER_NAME.value() };
  const mailCfg = { user: SHOP_EMAIL.value(), pass: GMAIL_APP_PASSWORD.value(), fromName: (info.shop && info.shop.name) || 'Barbershop' };
  const results = {};
  if (sms && a.phone) results.sms = await sendSms(smsCfg, a.phone, smsText(kind, v, info));
  if (email && a.email && a.token && a.emailNotify !== false) results.email = // texts always go; emails only if the client said yes when booking
     await sendEmail(mailCfg, a.email, emailContent(kind, v, info, bookingLink(id, a.token)));
  if (shop) results.shop = await sendEmail(mailCfg, SHOP_EMAIL.value(), emailContent(shop, v, info, `${site()}/r3al-hq-7m2k/#schedule`));
  if (!kind.startsWith('shop_') && a.phone && a.token) results.push = await pushClient(a.phone, smsText(kind, v, info), bookingLink(id, a.token), `${kind}-${id}`, info);
  await apptRef(id).update({ notices: FieldValue.arrayUnion({ at: Date.now(), kind, ...results }) }).catch(() => {});
  return results;
}

// Messages to people who aren't tied to one booking (trim reminders, waitlist).
async function sendTo(kind, person, info, link, { email = true } = {}) {
  const smsCfg = { apiKey: SEMAPHORE_API_KEY.value(), sender: SMS_SENDER_NAME.value() };
  const mailCfg = { user: SHOP_EMAIL.value(), pass: GMAIL_APP_PASSWORD.value(), fromName: (info.shop && info.shop.name) || 'Barbershop' };
  const out = {};
  if (person.phone) out.sms = await sendSms(smsCfg, normalizePhone(person.phone) || person.phone, smsText(kind, person, info));
  if (email && person.email) out.email = await sendEmail(mailCfg, person.email, emailContent(kind, person, info, link));
  if (person.phone) out.push = await pushClient(person.phone, smsText(kind, person, info), link || site(), kind, info);
  return out;
}
// Owner (after the two-step code), receptionist, or any account the owner PIN has unlocked. Not plain staff accounts.
async function isFront(req) {
  const a = await adminOf(req); if (!a) return false;
  const r = roleOf(a);
  if (r === 'desk') return true;
  if (r === 'owner' && await twoOk(req)) return true; // the owner's account counts only after its two-step code
  const e = await db.doc(`elevations/${a.uid}`).get();
  return e.exists && (e.data().until || 0) > Date.now();
}

// ---------- abuse limits for the public endpoints ----------
// The caller's network address. Google adds the address it saw at the END of X-Forwarded-For; anything before it
// came from the caller and can be made up, so only the last entry is trusted.
function callerIp(req) {
  const r = req.rawRequest || {}, h = (r.headers && r.headers['x-forwarded-for']) || '';
  const list = String(Array.isArray(h) ? h.join(',') : h).split(',').map(x => x.trim()).filter(Boolean);
  return list[list.length - 1] || r.ip || 'unknown';
}
// At most `max` calls of one kind per network per `windowMin` minutes, so nobody can tie up the calendar, run up the
// SMS bill or guess codes. Limits are generous because many phones share one address (mobile data, the shop's Wi-Fi).
// rateLimits/ is server-only (no rule allows it). Turn on a TTL policy on its `exp` field to clean it up automatically.
async function limit(req, kind, max, windowMin) {
  const win = Math.floor(Date.now() / (windowMin * 60e3));
  const ref = db.doc(`rateLimits/${sha(`${kind}|${callerIp(req)}|${win}`).slice(0, 40)}`);
  const ok = await db.runTransaction(async t => {
    const s = await t.get(ref), n = s.exists ? s.data().n || 0 : 0;
    if (n >= max) return false;
    t.set(ref, { n: n + 1, kind, exp: new Date((win + 2) * windowMin * 60e3) });
    return true;
  });
  if (!ok) throw new HttpsError('resource-exhausted', 'Too many tries from this network. Please wait a while and try again, or call the shop.');
}
// The owner's mobile is part of the shop details (public/info).
async function ownerPhoneOf(info) { return normalizePhone((info && info.shop && info.shop.ownerPhone) || ''); }

// Loyalty: completed visits for the client behind a booking (matched by customer id, then phone).
async function loyaltyOf(a, info) {
  if (!loyaltyFor(info, 0)) return null;
  let cid = a.customerId;
  if (!cid && a.phone) { const c = await db.collection('customers').where('phoneKey', '==', normalizePhone(a.phone)).limit(1).get(); cid = c.empty ? '' : c.docs[0].id; }
  const visits = cid ? (await db.collection('sales').where('customerId', '==', cid).count().get()).data().count : 0;
  return loyaltyFor(info, visits);
}

async function bookingFromToken(data) {
  const id = String(data && data.id || ''), token = String(data && data.token || '');
  if (!id || !token || id.includes('/')) throw new HttpsError('not-found', 'Booking not found.');
  const s = await apptRef(id).get();
  if (!s.exists || !tokenMatches(token, s.data().token || '')) throw new HttpsError('not-found', 'Booking not found. Check the link in your email.');
  return { id, a: s.data() };
}

// =============== website: create a booking ===============
export const createBooking = onCall({ secrets: [PAYMONGO_SECRET_KEY] }, async req => {
  await limit(req, 'book', 15, 60);
  const info = await loadInfo();
  const now = Date.now();
  const v = validateRequest(info, req.data, now);
  if (!v.ok) throw new HttpsError('invalid-argument', v.error);
  const pol = v.policy;
  // Book for two: a second person with the same services or their own: same time with another barber, right
  // after with the same barber, or any day and time they choose. One checkout pays both deposits.
  const g = req.data && req.data.guest;
  let vg = null;
  if (g) {
    const gsvc = Array.isArray(g.serviceIds) && g.serviceIds.length ? g.serviceIds.slice(0, 10) : req.data.serviceIds; // their own services, or the same
    vg = validateRequest(info, { ...req.data, serviceIds: gsvc, name: g.name, barberId: g.barberId || '', date: g.date || req.data.date, time: g.time }, now);
    if (!vg.ok) throw new HttpsError('invalid-argument', `Second person: ${vg.error}`);
  }

  // Same client adding a service of another kind (e.g. nails with a haircut): one person, one down payment
  const sameClient = !!(vg && req.data.guest && req.data.guest.sameClient);
  const guestPhone = vg && !sameClient ? normalizePhone(req.data.guest.phone) : '';
  if (vg && !sameClient && req.data.guest.phone && !guestPhone) throw new HttpsError('invalid-argument', 'Second person: check their mobile number, like 0917 123 4567, or leave it blank.');
  if (guestPhone && guestPhone === v.phone) throw new HttpsError('invalid-argument', 'Second person: that’s your number. Enter theirs, or leave it blank.');
  // Pay online (PayMongo checkout) or send to the shop's GCash and upload a screenshot for the shop to check.
  const manual = req.data && req.data.payMethod === 'gcash' && !!(info.shop && info.shop.gcashNumber) && pol.manualGcash !== false;
  const onlineOff = pol.onlinePay === false; // switched off in Shop setup until PayMongo approves the shop
  // Promo code: checked here again (the website check is only a preview). Comes off the bill at the shop.
  let promo = null;
  const code = cleanCode(req.data && req.data.promo);
  if (code) {
    const ps = await db.doc(`promos/${code}`).get();
    const total = [...servicesById(info, v.serviceIds), ...(vg ? servicesById(info, vg.serviceIds) : [])].reduce((t, x) => t + (x ? x.price : 0), 0);
    const r = promoCheck(ps.exists ? ps.data() : null, total, phNow(now).date);
    if (!r.ok) throw new HttpsError('invalid-argument', r.error);
    promo = { code, off: r.off, label: r.label };
  }

  // One unpaid booking per phone number at a time, so nobody can tie up the calendar.
  const open = await db.collection('appointments').where('phone', '==', v.phone).where('status', '==', 'pending_payment').get();
  if (open.docs.some(d => (d.data().holdUntil || 0) > now)) {
    throw new HttpsError('resource-exhausted', `You already have a booking waiting for payment. Finish paying, or try again in ${pol.holdMinutes} minutes.`);
  }

  // "Any barber": try the barbers with the fewest visits that day first, so it isn't always the first chair.
  // The booking is flagged anyBarber and the shop assigns the barber from the dashboard.
  const anyMain = !req.data.barberId, anyGuest = !!(vg && !(g && g.barberId));
  if (anyMain || anyGuest) {
    const day = await db.collection('appointments').where('date', 'in', [...new Set([v.date, vg ? vg.date : v.date])]).get();
    const load = {}; day.docs.forEach(x => { const a = x.data(); if (!['cancelled', 'expired', 'noshow'].includes(a.status)) load[`${a.date}|${a.barberId}`] = (load[`${a.date}|${a.barberId}`] || 0) + 1; });
    const byLoad = (date, list) => [...list].sort((p, q) => (load[`${date}|${p}`] || 0) - (load[`${date}|${q}`] || 0));
    if (anyMain) v.barbers = byLoad(v.date, v.barbers);
    if (anyGuest) vg.barbers = byLoad(vg.date, vg.barbers);
  }
  // Down payments: none for junior barbers (staff set to "no down payment"). An add-on for the same client
  // rides on the main booking's payment. With nothing to pay, the booking is confirmed straight away.
  const depMain = depositFor(info, req.data.barberId || '', servicesById(info, v.serviceIds));
  const depGuest = !vg ? 0 : sameClient ? (depMain ? 0 : depositFor(info, (g && g.barberId) || '', servicesById(info, vg.serviceIds))) : depositFor(info, (g && g.barberId) || '', servicesById(info, vg.serviceIds));
  const due = depMain + depGuest, free = due === 0;
  if (!free && !manual && onlineOff) throw new HttpsError('failed-precondition', 'Online payment isn’t available yet. Please pay the down payment by GCash.');
  const id = db.collection('appointments').doc().id, gid = vg ? db.collection('appointments').doc().id : '';
  const token = newToken(), bcode = bookingCode();
  const holdUntil = now + (manual ? Math.max(pol.holdMinutes, 30) : pol.holdMinutes) * 60e3; // GCash transfers get 30 minutes
  const result = await db.runTransaction(async tx => {
    const refs = v.barbers.map(b => v.times.map(t => slotRef(slotId(b, v.date, t))));
    const grefs = vg ? vg.barbers.map(b => vg.times.map(t => slotRef(slotId(b, vg.date, t)))) : [];
    const uniq = [...new Map([...refs.flat(), ...grefs.flat()].map(r => [r.path, r])).values()];
    const snaps = await tx.getAll(...uniq);
    const busy = new Set(uniq.filter((r, i) => isActiveSlot(snaps[i].exists ? snaps[i].data() : null, now)).map(r => r.path));
    const pick = refs.findIndex(rs => rs.every(r => !busy.has(r.path)));
    if (pick < 0) return { taken: 'main' };
    refs[pick].forEach(r => busy.add(r.path));
    const gpick = vg ? grefs.findIndex(rs => rs.every(r => !busy.has(r.path))) : -1;
    if (vg && gpick < 0) return { taken: 'guest' };
    const b = v.barbers[pick];
    refs[pick].forEach((r, i) => tx.set(r, { barberId: b, date: v.date, time: v.times[i], state: free ? 'booked' : 'held', holdUntil: free ? 0 : holdUntil, bookingId: id }));
    tx.set(apptRef(id), {
      code: bcode, token, source: 'online', status: free ? 'booked' : 'pending_payment', notify: true, payMethod: free ? 'none' : manual ? 'gcash' : 'online', ...(promo ? { promo } : {}),
      name: v.name, ...(v.first ? { first: v.first, last: v.last } : {}), emailNotify: req.data.emailNotify !== false, phone: v.phone, email: v.email, notes: v.notes, customerId: '', ...(cleanBday(req.data.birthday) ? { birthday: cleanBday(req.data.birthday) } : {}),
      serviceIds: v.serviceIds, options: cleanOptions(info, v.serviceIds, req.data.options), mins: v.mins, date: v.date, time: v.time, startAt: v.at, barberId: b, ...(anyMain ? { anyBarber: true } : {}),
      blocks: refs[pick].map(r => r.id), holdUntil: free ? 0 : holdUntil, guests: gid ? [gid] : [],
      deposit: depMain ? { amount: depMain, status: 'unpaid' } : { amount: 0, status: 'none' }, reminders: {}, reschedules: 0, createdAt: now
    });
    if (vg) {
      const gb = vg.barbers[gpick];
      grefs[gpick].forEach((r, i) => tx.set(r, { barberId: gb, date: vg.date, time: vg.times[i], state: free ? 'booked' : 'held', holdUntil: free ? 0 : holdUntil, bookingId: gid }));
      tx.set(apptRef(gid), {
        code: bookingCode(), token: newToken(), source: 'online', status: free ? 'booked' : 'pending_payment', notify: false, groupOf: id, bookedBy: v.name, payMethod: free ? 'none' : manual ? 'gcash' : 'online', ...(sameClient ? { addOnOf: id } : {}),
        // booking for someone else: their own number (optional) keeps their visits and loyalty stamps separate from the booker's
        name: vg.name, ...(guestPhone ? { phone: guestPhone, bookerPhone: v.phone } : { phone: v.phone }), ...(sameClient ? {} : { forOther: true, bookerName: v.name }), email: guestPhone ? '' : v.email, emailNotify: req.data.emailNotify !== false, notes: v.notes, customerId: '',
        serviceIds: vg.serviceIds, options: cleanOptions(info, vg.serviceIds, req.data.options), mins: vg.mins, date: vg.date, time: vg.time, startAt: vg.at, barberId: gb, ...(anyGuest ? { anyBarber: true } : {}),
        blocks: grefs[gpick].map(r => r.id), holdUntil: free ? 0 : holdUntil,
        deposit: depGuest ? { amount: depGuest, status: 'unpaid' } : { amount: 0, status: 'none' }, reminders: {}, reschedules: 0, createdAt: now
      });
    }
    if (promo) tx.set(db.doc(`promos/${promo.code}`), { uses: FieldValue.increment(1) }, { merge: true });
    return { barberId: b };
  });
  if (result.taken === 'main') throw new HttpsError('already-exists', 'Sorry, that time was just taken. Please pick another time.');
  if (result.taken === 'guest') throw new HttpsError('already-exists', 'Sorry, the second person’s slot was just taken. Pick another option for them.');
  const barberId = result.barberId, people = (depMain ? 1 : 0) + (depGuest ? 1 : 0);
  if (free) { // nothing to pay: confirmed now, so tell the client and the shop like a paid booking
    const a = (await apptRef(id).get()).data();
    await notify('confirmed', id, a, info, { shop: 'shop_new' }).catch(e => logger.error('Confirm message failed', e.message));
    return { id, token, checkoutUrl: `booking.html?id=${encodeURIComponent(id)}&t=${encodeURIComponent(token)}&booked=1` };
  }
  if (manual) return { id, token, checkoutUrl: `booking.html?id=${encodeURIComponent(id)}&t=${encodeURIComponent(token)}` };

  try {
    const shop = (info.shop && info.shop.name) || 'Barbershop';
    const link = bookingLink(id, token);
    const cs = await createCheckout(PAYMONGO_SECRET_KEY.value(), {
      amount: due,
      itemName: people > 1 ? `Booking deposits for 2 people · ${bcode}` : `Booking deposit · ${bcode}`,
      description: `${shop}: ${servicesById(info, v.serviceIds).map(s => s.name).join(', ')} with ${anyMain ? 'any available barber' : barberName(info, barberId)}, ${v.date} ${v.time}`,
      reference: id,
      methods: PAYMENT_METHODS.value().split(',').map(s => s.trim()).filter(Boolean),
      successUrl: `${link}&paid=1`,
      cancelUrl: `${link}&cancelled=1`,
      billing: { name: v.name, email: v.email, phone: v.phone }
    });
    await apptRef(id).update({ 'deposit.checkoutId': cs.id, checkoutUrl: cs.url });
    return { id, token, checkoutUrl: cs.url };
  } catch (e) {
    logger.error('Checkout creation failed', e.message);
    await apptRef(id).update({ status: 'expired', expiredReason: 'payment_setup_failed' });
    throw new HttpsError('unavailable', 'Online payment isn’t available right now. Please call the shop to book.');
  }
});

// =============== PayMongo: deposit paid ===============
export const paymongoWebhook = onRequest({ secrets: [PAYMONGO_WEBHOOK_SECRET, ...NOTIFY_SECRETS] }, async (req, res) => {
  if (req.method !== 'POST') { res.status(405).send('POST only'); return; }
  const raw = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(req.body || {});
  const sig = verifyPaymongoSignature(req.get('Paymongo-Signature'), raw, PAYMONGO_WEBHOOK_SECRET.value());
  if (!sig.ok) { logger.warn('Rejected webhook with bad signature'); res.status(401).send('Invalid signature'); return; }
  let evt;
  try { evt = JSON.parse(raw); } catch { res.status(400).send('Bad JSON'); return; }
  const type = evt && evt.data && evt.data.attributes && evt.data.attributes.type;
  if (type !== 'checkout_session.payment.paid') { res.status(200).send('Ignored'); return; }

  const cs = evt.data.attributes.data || {};
  const attrs = cs.attributes || {};
  const id = attrs.reference_number || (attrs.metadata && attrs.metadata.bookingId);
  const pay = (attrs.payments || [])[0] || {};
  const payAttrs = pay.attributes || {};
  const method = attrs.payment_method_used || (payAttrs.source && payAttrs.source.type) || 'online';
  const amount = payAttrs.amount ? payAttrs.amount / 100 : null;
  if (!id || String(id).includes('/')) { res.status(200).send('No booking reference'); return; }

  const outcome = await db.runTransaction(async tx => {
    const [s, infoSnap] = await tx.getAll(apptRef(id), db.doc('public/info'));
    if (!s.exists) return { kind: 'missing' };
    const a = s.data(), info = infoSnap.data();
    if (a.deposit && a.deposit.status === 'paid') return { kind: 'duplicate' };
    const slots = desiredSlots({ ...a, status: 'booked' }, info);
    const snaps = slots.length ? await tx.getAll(...slots.map(x => slotRef(x.id))) : [];
    const now = Date.now();
    const taken = snaps.some(x => x.exists && isActiveSlot(x.data(), now) && x.data().bookingId !== id);
    // A second person booked in the same checkout is confirmed (or flagged) together with this booking.
    const gsnaps = (a.guests || []).length ? await tx.getAll(...a.guests.map(apptRef)) : [];
    const guests = [];
    for (const gs of gsnaps) {
      if (!gs.exists) continue;
      const ga = gs.data(), gslots = desiredSlots({ ...ga, status: 'booked' }, info);
      const gss = gslots.length ? await tx.getAll(...gslots.map(x => slotRef(x.id))) : [];
      guests.push({ id: gs.id, a: ga, slots: gslots, taken: gss.some(x => x.exists && isActiveSlot(x.data(), now) && x.data().bookingId !== gs.id) });
    }
    // each booking keeps its own amount (a junior barber's booking in the same payment has none)
    const perPerson = guests.length ? (a.deposit && a.deposit.amount) : (amount ?? (a.deposit && a.deposit.amount));
    const deposit = { ...(a.deposit || {}), status: a.deposit && a.deposit.status === 'none' ? 'none' : 'paid', method, amount: perPerson, paidAt: now, checkoutId: cs.id || '', paymentId: pay.id || '', livemode: !!sig.livemode };
    for (const gx of guests) {
      const gnone = gx.a.deposit && gx.a.deposit.status === 'none';
      const gdep = { ...(gx.a.deposit || {}), status: gnone ? 'none' : 'paid', method, amount: gnone ? 0 : (gx.a.deposit && gx.a.deposit.amount) || perPerson, paidAt: now, checkoutId: cs.id || '', paidWith: id };
      if (gx.taken || ['cancelled', 'noshow', 'done'].includes(gx.a.status)) { tx.update(apptRef(gx.id), { deposit: gdep, status: 'needs_attention' }); continue; }
      gx.slots.forEach(x => tx.set(slotRef(x.id), { barberId: gx.a.barberId, date: gx.a.date, time: x.time, state: 'booked', holdUntil: 0, bookingId: gx.id }));
      tx.update(apptRef(gx.id), { deposit: gdep, status: 'booked', blocks: gx.slots.map(x => x.id) });
    }
    if (taken || ['cancelled', 'noshow', 'done'].includes(a.status)) {
      tx.update(apptRef(id), { deposit, status: 'needs_attention' });
      return { kind: 'slot_lost', a: { ...a, deposit }, info };
    }
    slots.forEach(x => tx.set(slotRef(x.id), { barberId: a.barberId, date: a.date, time: x.time, state: 'booked', holdUntil: 0, bookingId: id }));
    tx.update(apptRef(id), { deposit, status: 'booked', blocks: slots.map(x => x.id) });
    return { kind: 'confirmed', a: { ...a, deposit }, info };
  });

  if (outcome.kind === 'confirmed') await notify('confirmed', id, outcome.a, outcome.info, { shop: 'shop_new' });
  if (outcome.kind === 'slot_lost') await notify('slot_lost', id, outcome.a, outcome.info, { shop: 'shop_attention' });
  logger.info('Webhook handled', { id, outcome: outcome.kind });
  res.status(200).send('OK');
});

// =============== customer booking link ===============
function publicView(id, a, info) {
  const pol = policyOf(info), now = Date.now();
  const startAt = a.startAt || startMs(a.date, a.time);
  const services = servicesById(info, a.serviceIds).map(s => withOption(s, a.options));
  return {
    id, code: a.code, status: a.status, date: a.date, time: a.time, startAt, mins: a.mins,
    barberId: a.barberId, barberName: apptBarber(info, a), anyBarber: !!a.anyBarber,
    serviceIds: a.serviceIds, services: services.map(s => s ? { name: s.name, price: s.price, priceFrom: !!s.priceFrom } : { name: 'Service', price: 0 }),
    name: a.name, deposit: { amount: a.deposit && a.deposit.amount, status: a.deposit && a.deposit.status, method: a.deposit && a.deposit.method },
    holdUntil: a.holdUntil || 0,
    checkoutUrl: a.status === 'pending_payment' && (a.holdUntil || 0) > now ? a.checkoutUrl || '' : '',
    canReschedule: a.status === 'booked' && startAt - now >= pol.rescheduleHours * 3600e3 && (a.reschedules || 0) < pol.maxReschedules,
    canCancel: a.status === 'booked' && startAt - now >= (pol.cancelCutoffHours ?? 48) * 3600e3, // within the cutoff they call the shop
    callToCancel: a.status === 'booked' && startAt > now && startAt - now < (pol.cancelCutoffHours ?? 48) * 3600e3,
    policy: { deposit: pol.deposit, cancelCutoffHours: pol.cancelCutoffHours ?? 48, rescheduleHours: pol.rescheduleHours, lateMinutes: lateLimit(a, pol), lateMinutesJunior: pol.lateMinutes, lateMinutesDeposit: pol.lateMinutesDeposit ?? 20, cancelHours: pol.cancelHours ?? 48, holdMinutes: pol.holdMinutes },
    payMethod: a.payMethod || 'online', proof: a.proof ? { status: a.proof.status, at: a.proof.at, note: a.proof.note || '' } : null,
    gcash: a.payMethod === 'gcash' ? { number: (info.shop && info.shop.gcashNumber) || '', name: (info.shop && info.shop.gcashName) || '', qr: (info.shop && info.shop.gcashQr) || '' } : null,
    promo: a.promo || null, late: a.late || null, rating: a.rating || null, receipt: a.receipt && a.receipt.id ? { id: a.receipt.id, t: a.receipt.t } : null, refPhoto: a.refPhoto ? { at: a.refPhoto.at, note: a.refPhoto.note || '' } : null, groupOf: a.groupOf || '', source: a.source || 'online', gaveToWalkin: !!a.gaveToWalkin
  };
}
// Live queue on the day: clients still ahead of you with the same barber (or, for walk-ins, in the queue).
async function queueFor(a) {
  if (a.source === 'walk-in' && a.status === 'waiting' && a.date === phNow().date) {
    const q = await db.collection('appointments').where('date', '==', a.date).where('status', '==', 'waiting').get();
    return { walkin: true, queueNo: a.queueNo || 0, ahead: q.docs.filter(d => d.data().source === 'walk-in' && (d.data().queueNo || 0) < (a.queueNo || 0)).length, at: Date.now() };
  }
  if (a.status !== 'booked' || a.date !== phNow().date || !a.barberId) return null;
  const q = await db.collection('appointments').where('date', '==', a.date).where('barberId', '==', a.barberId).get();
  const mine = a.startAt || startMs(a.date, a.time);
  const rows = q.docs.map(d => d.data());
  const ahead = rows.filter(x => ['booked', 'waiting', 'inchair'].includes(x.status) && (x.startAt || startMs(x.date, x.time || '00:00')) < mine).length;
  return { ahead, inChair: rows.some(x => x.status === 'inchair'), at: Date.now() };
}

export const getBooking = onCall(async req => {
  const { id, a } = await bookingFromToken(req.data);
  const info = await loadInfo();
  const guests = [];
  for (const gid of a.guests || []) {
    const gs = await apptRef(gid).get(); if (!gs.exists) continue;
    const ga = gs.data();
    guests.push({ id: gid, token: ga.token, name: ga.name, status: ga.status, date: ga.date, time: ga.time, barberName: apptBarber(info, ga), services: servicesById(info, ga.serviceIds).filter(Boolean).map(x => withOption(x, ga.options).name), addOn: !!ga.addOnOf, prices: servicesById(info, ga.serviceIds).filter(Boolean).map(x => { const o = withOption(x, ga.options); return { name: o.name, price: o.price, priceFrom: !!x.priceFrom }; }) });
  }
  const cut = a.status === 'done' ? await db.doc(`cuts/${id}`).get() : null;
  return { ...publicView(id, a, info), loyalty: await loyaltyOf(a, info), guests, rebook: rebookLink('.', a, info), queue: await queueFor(a), cutPhoto: cut && cut.exists ? cut.data().img || '' : '' };
});

// =============== promo codes ===============
export const checkPromo = onCall(async req => {
  await limit(req, 'promo', 30, 60); // stops guessing promo codes
  const info = await loadInfo(), code = cleanCode(req.data && req.data.code);
  if (!code) throw new HttpsError('invalid-argument', 'Type a promo code.');
  const ids = [...(Array.isArray(req.data.serviceIds) ? req.data.serviceIds : []), ...(Array.isArray(req.data.guestServiceIds) ? req.data.guestServiceIds : [])].slice(0, 20);
  const total = servicesById(info, ids).reduce((t, x) => t + (x ? x.price : 0), 0);
  const ps = await db.doc(`promos/${code}`).get();
  const r = promoCheck(ps.exists ? ps.data() : null, total, phNow().date);
  if (!r.ok) throw new HttpsError('invalid-argument', r.error);
  return { code, off: r.off, label: r.label };
});

// =============== pay by GCash: the customer uploads a screenshot, the shop checks it ===============
export const submitProof = onCall({ secrets: NOTIFY_SECRETS }, async req => {
  await limit(req, 'upload', 20, 60);
  const { id, a } = await bookingFromToken(req.data);
  const info = await loadInfo(), now = Date.now();
  if (a.payMethod !== 'gcash') throw new HttpsError('failed-precondition', 'This booking is paid online.');
  if (a.status !== 'pending_payment') throw new HttpsError('failed-precondition', a.status === 'booked' ? 'This booking is already confirmed.' : 'This booking can’t take a payment anymore. Please book again.');
  if (!(a.proof && a.proof.status === 'review') && (a.holdUntil || 0) < now) throw new HttpsError('deadline-exceeded', 'The time to send your payment ran out and the slot was released. Please book again.');
  const img = req.data && req.data.image, ref = String(req.data && req.data.ref || '').replace(/[^\w\s-]/g, '').slice(0, 40);
  if (!validProofImage(img)) throw new HttpsError('invalid-argument', 'Upload a screenshot of your GCash payment (JPG or PNG).');
  const startAt = a.startAt || startMs(a.date, a.time), keep = Math.max(a.holdUntil || 0, startAt);
  await db.doc(`proofs/${id}`).set({ img, ref, at: now, apptId: id });
  await apptRef(id).update({ proof: { status: 'review', at: now, ref }, holdUntil: keep }); // keep the slot held until the shop checks it
  for (const gid of a.guests || []) await apptRef(gid).update({ holdUntil: keep }).catch(() => {});
  await notify('shop_proof', id, a, info, { sms: false, email: false, shop: 'shop_proof' }).catch(e => logger.error('Shop alert failed', e.message));
  return publicView(id, { ...a, proof: { status: 'review', at: now, ref }, holdUntil: keep }, info);
});

// =============== client accounts ===============
// Log in with a mobile number and a 6-digit code sent by text. Only numbers that already have a booking,
// a visit or a client record can get a code (texts cost money). Codes last 10 minutes, 5 tries;
// a login lasts 30 days. otp/ and clientSessions/ are only read and written here.
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
async function knownNumber(phone) {
  const [a, b, c] = await Promise.all([db.collection('appointments').where('phone', '==', phone).limit(1).get(), db.collection('appointments').where('phoneKey', '==', phone).limit(1).get(), db.collection('customers').where('phoneKey', '==', phone).limit(1).get()]);
  return !a.empty || !b.empty || !c.empty;
}
// Clients can also log in by email: the code goes to the email on their bookings, and the login opens the visits of
// the mobile number those bookings use (the account is still keyed by phone).
const cleanEmail = e => { const x = String(e || '').trim().toLowerCase().slice(0, 120); return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(x) ? x : ''; };
async function phoneForEmail(email) {
  const [a, c] = await Promise.all([db.collection('appointments').where('email', '==', email).limit(20).get(), db.collection('customers').where('email', '==', email).limit(5).get()]);
  const appts = a.docs.map(d => d.data()).filter(x => x.phone || x.phoneKey).sort((x, y) => (y.createdAt || y.startAt || 0) - (x.createdAt || x.startAt || 0));
  const p = appts.length ? normalizePhone(appts[0].phone || appts[0].phoneKey) : '';
  if (p) return p;
  const cu = c.docs.map(d => d.data()).find(x => x.phoneKey || x.phone);
  return cu ? normalizePhone(cu.phoneKey || cu.phone) : '';
}
const otpRef = id => db.doc(`otp/${id}`);
export const requestCode = onCall({ secrets: NOTIFY_SECRETS }, async req => {
  if (req.data && req.data.email !== undefined) return requestEmailCode(req);
  const phone = normalizePhone(req.data && req.data.phone);
  if (!phone) throw new HttpsError('invalid-argument', 'Enter your 11-digit mobile number, like 0917 123 4567.');
  await limit(req, 'otp-send', 10, 60);
  const ref = db.doc(`otp/${phone}`), cur = await ref.get(), now = Date.now(), o = cur.exists ? cur.data() : {};
  if (o.sentAt && now - o.sentAt < 60e3) throw new HttpsError('resource-exhausted', 'We just sent a code. Wait a minute before asking for another.');
  const day = new Date(now + 8 * 3600e3).toISOString().slice(0, 10), sentToday = o.day === day ? o.count || 0 : 0;
  if (sentToday >= 5) throw new HttpsError('resource-exhausted', 'Too many codes today. Try again tomorrow, or call the shop.');
  // Same answer either way, so this page can't be used to find out who is a client of the shop. No visits = no text (texts cost money).
  if (!(await knownNumber(phone))) return { ok: true };
  const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0'), info = await loadInfo();
  await ref.set({ hash: sha(code + phone), exp: now + 10 * 60e3, tries: 0, sentAt: now, day, count: sentToday + 1 });
  await sendSms({ apiKey: SEMAPHORE_API_KEY.value(), sender: SMS_SENDER_NAME.value() }, phone, `${(info.shop && info.shop.name) || 'REAL Barbers'}: Your login code is ${code}. It expires in 10 minutes. Don't share it with anyone.`);
  return { ok: true };
});
async function requestEmailCode(req) {
  const email = cleanEmail(req.data.email);
  if (!email) throw new HttpsError('invalid-argument', 'Enter the email you used when you booked, like name@gmail.com.');
  await limit(req, 'otp-send', 10, 60);
  const id = 'e_' + sha(email).slice(0, 40), ref = otpRef(id), cur = await ref.get(), now = Date.now(), o = cur.exists ? cur.data() : {};
  if (o.sentAt && now - o.sentAt < 60e3) throw new HttpsError('resource-exhausted', 'We just sent a code. Wait a minute before asking for another.');
  const day = new Date(now + 8 * 3600e3).toISOString().slice(0, 10), sentToday = o.day === day ? o.count || 0 : 0;
  if (sentToday >= 5) throw new HttpsError('resource-exhausted', 'Too many codes today. Try again tomorrow, or call the shop.');
  const phone = await phoneForEmail(email);
  if (!phone) throw new HttpsError('not-found', 'We don’t have any bookings with this email yet. Use the email you booked with, or log in with your mobile number.');
  const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0'), info = await loadInfoOr(), shopName = (info.shop && info.shop.name) || 'REAL Barbers';
  await ref.set({ hash: sha(code + id), phone, exp: now + 10 * 60e3, tries: 0, sentAt: now, day, count: sentToday + 1 });
  await sendEmail({ user: SHOP_EMAIL.value(), pass: GMAIL_APP_PASSWORD.value(), fromName: shopName }, email, {
    subject: `${shopName} login code: ${code}`,
    text: `Your ${shopName} login code is ${code}. It expires in 10 minutes.\n\nUse it on My visits to see your bookings, receipts and loyalty card. If you didn't ask for it, you can ignore this email.`,
    html: `<div style="font-family:Arial,Helvetica,sans-serif;color:#111;max-width:480px"><p style="margin:0 0 6px;font-size:12px;letter-spacing:2px;color:#777;text-transform:uppercase">My visits</p><h1 style="margin:0 0 14px;font-size:22px">Your login code</h1><p style="font:700 30px/1.2 monospace;letter-spacing:6px;margin:0 0 14px">${code}</p><p style="margin:0 0 10px;color:#444">It expires in 10 minutes. Use it on My visits to see your bookings, receipts and loyalty card.</p><p style="margin:0;color:#777;font-size:13px">Didn’t ask for this? You can ignore this email. Never share the code with anyone, including the shop.</p></div>` });
  return { ok: true };
}
export const verifyCode = onCall(async req => {
  if (req.data && req.data.email !== undefined) return verifyEmailCode(req);
  const phone = normalizePhone(req.data && req.data.phone), code = String(req.data && req.data.code || '').replace(/\D/g, '');
  if (!phone || code.length !== 6) throw new HttpsError('invalid-argument', 'Enter the 6-digit code from the text.');
  await limit(req, 'otp-check', 30, 60);
  const ref = db.doc(`otp/${phone}`), now = Date.now();
  // In a transaction, so many guesses sent at the same moment still count one by one against the 5 tries.
  const verdict = await db.runTransaction(async tx => {
    const snap = await tx.get(ref), o = snap.exists ? snap.data() : null;
    if (!o || !o.hash || o.exp < now) return 'expired';
    if ((o.tries || 0) >= 5) return 'locked';
    if (!crypto.timingSafeEqual(Buffer.from(sha(code + phone), 'hex'), Buffer.from(o.hash, 'hex'))) { tx.update(ref, { tries: (o.tries || 0) + 1 }); return 'wrong'; }
    tx.update(ref, { hash: FieldValue.delete(), exp: 0 });
    return 'ok';
  });
  if (verdict === 'expired') throw new HttpsError('deadline-exceeded', 'That code has expired. Ask for a new one.');
  if (verdict === 'locked') throw new HttpsError('resource-exhausted', 'Too many wrong tries. Ask for a new code.');
  if (verdict === 'wrong') throw new HttpsError('permission-denied', 'That code isn’t right. Check the text and try again.');
  const session = newToken();
  await db.doc(`clientSessions/${sha(session)}`).set({ phone, exp: now + 30 * 864e5, at: now });
  return { session };
});
async function verifyEmailCode(req) {
  const email = cleanEmail(req.data.email), code = String(req.data.code || '').replace(/\D/g, '');
  if (!email || code.length !== 6) throw new HttpsError('invalid-argument', 'Enter the 6-digit code from the email.');
  await limit(req, 'otp-check', 30, 60);
  const id = 'e_' + sha(email).slice(0, 40), ref = otpRef(id), now = Date.now();
  const res = await db.runTransaction(async tx => {
    const snap = await tx.get(ref), o = snap.exists ? snap.data() : null;
    if (!o || !o.hash || o.exp < now) return { v: 'expired' };
    if ((o.tries || 0) >= 5) return { v: 'locked' };
    if (!crypto.timingSafeEqual(Buffer.from(sha(code + id), 'hex'), Buffer.from(o.hash, 'hex'))) { tx.update(ref, { tries: (o.tries || 0) + 1 }); return { v: 'wrong' }; }
    tx.update(ref, { hash: FieldValue.delete(), exp: 0 });
    return { v: 'ok', phone: o.phone };
  });
  if (res.v === 'expired') throw new HttpsError('deadline-exceeded', 'That code has expired. Ask for a new one.');
  if (res.v === 'locked') throw new HttpsError('resource-exhausted', 'Too many wrong tries. Ask for a new code.');
  if (res.v === 'wrong') throw new HttpsError('permission-denied', 'That code isn’t right. Check the email and try again.');
  const session = newToken();
  await db.doc(`clientSessions/${sha(session)}`).set({ phone: res.phone, exp: now + 30 * 864e5, at: now, via: 'email' });
  return { session };
}
async function sessionPhone(data) {
  const t = String(data && data.session || ''); if (!t) throw new HttpsError('unauthenticated', 'Please log in again.');
  const s = await db.doc(`clientSessions/${sha(t)}`).get();
  if (!s.exists || s.data().exp < Date.now()) throw new HttpsError('unauthenticated', 'Your login has expired. Please log in again.');
  return s.data().phone;
}
export const myAccount = onCall(async req => {
  const phone = await sessionPhone(req.data), info = await loadInfo();
  const custs = (await db.collection('customers').where('phoneKey', '==', phone).get()).docs.map(d => ({ id: d.id, ...d.data() }));
  // website bookings store the number cleaned up; ones typed in the dashboard keep a phoneKey
  const appts = [...new Map([...(await db.collection('appointments').where('phone', '==', phone).get()).docs, ...(await db.collection('appointments').where('phoneKey', '==', phone).get()).docs].map(d => [d.id, { id: d.id, ...d.data() }])).values()];
  const byCust = custs.length ? (await db.collection('sales').where('customerId', 'in', custs.slice(0, 10).map(c => c.id)).get()).docs : [];
  const byPhone = [...(await db.collection('sales').where('phone', '==', phone).get()).docs, ...(await db.collection('sales').where('phoneKey', '==', phone).get()).docs];
  const sales = [...new Map([...byCust, ...byPhone].map(d => [d.id, { id: d.id, ...d.data() }])).values()];
  return accountView({ phone, customers: custs, appts, sales, info, today: phNow().date });
});
export const logoutClient = onCall(async req => {
  const t = String(req.data && req.data.session || ''); if (t) await db.doc(`clientSessions/${sha(t)}`).delete().catch(() => {});
  return { ok: true };
});

// =============== reference photo ===============
// The client shows the cut they want: one photo per booking, seen only by the shop (refs/ is admin-only).
export const addRefPhoto = onCall(async req => {
  await limit(req, 'upload', 20, 60);
  const { id, a } = await bookingFromToken(req.data);
  if (!['pending_payment', 'booked', 'waiting'].includes(a.status)) throw new HttpsError('failed-precondition', 'You can only add a photo before your visit.');
  const img = req.data && req.data.image, note = String(req.data && req.data.note || '').trim().slice(0, 200);
  if (!validProofImage(img)) throw new HttpsError('invalid-argument', 'Upload a photo (JPG or PNG).');
  const now = Date.now();
  await db.doc(`refs/${id}`).set({ img, note, at: now, apptId: id });
  await apptRef(id).update({ refPhoto: { at: now, note } });
  return publicView(id, { ...a, refPhoto: { at: now, note } }, await loadInfo());
});
export const removeRefPhoto = onCall(async req => {
  const { id, a } = await bookingFromToken(req.data);
  await db.doc(`refs/${id}`).delete().catch(() => {});
  await apptRef(id).update({ refPhoto: FieldValue.delete() });
  const { refPhoto, ...rest } = a;
  return publicView(id, rest, await loadInfo());
});

// =============== on the day ===============
// Walk-in QR: someone standing in the shop joins today's queue. No deposit; the front desk calls them in order.
export const joinQueue = onCall(async req => {
  await limit(req, 'queue', 40, 60); // walk-ins on the shop's Wi-Fi share one address, so this one is roomy
  const info = await loadInfo(), now = Date.now(), t = phNow(now);
  const h = hoursFor(info, t.date); // holiday hours count too
  const toM = s => { const [a, b] = String(s).split(':').map(Number); return a * 60 + b; };
  if (!h || h.closed || t.min < toM(h.open) - 15 || t.min > toM(h.close) - 30) throw new HttpsError('failed-precondition', 'The walk-in queue is closed right now. Book online for another day.');
  const name = String(req.data && req.data.name || '').trim().slice(0, 60), phone = normalizePhone(req.data && req.data.phone);
  if (name.length < 2) throw new HttpsError('invalid-argument', 'Enter your name.');
  if (!phone) throw new HttpsError('invalid-argument', 'Enter a valid mobile number, like 0917 123 4567.');
  const serviceIds = (Array.isArray(req.data.serviceIds) ? req.data.serviceIds : []).filter(id => (info.services || []).some(s => s.id === id && s.active !== false)).slice(0, 5);
  const barberId = (info.barbers || []).some(b => b.id === req.data.barberId) ? req.data.barberId : '';
  const ref = db.collection('appointments').doc(), token = newToken();
  const out = await db.runTransaction(async tx => {
    const q = await tx.get(db.collection('appointments').where('date', '==', t.date).where('source', '==', 'walk-in'));
    const mine = q.docs.find(d => d.data().phone === phone && d.data().status === 'waiting');
    if (mine) return { id: mine.id, token: mine.data().token, queueNo: mine.data().queueNo, again: true };
    const queueNo = Math.max(0, ...q.docs.map(d => d.data().queueNo || 0)) + 1;
    tx.set(ref, { date: t.date, time: `${String(Math.floor(t.min / 60)).padStart(2, '0')}:${String(t.min % 60).padStart(2, '0')}`, source: 'walk-in', status: 'waiting', name, phone, serviceIds, barberId, queueNo,
      token, code: bookingCode(), notify: false, customerId: '', fromQr: true, createdAt: now, ...(cleanBday(req.data.birthday) ? { birthday: cleanBday(req.data.birthday) } : {}) });
    return { id: ref.id, token, queueNo };
  });
  if (!out.token) throw new HttpsError('already-exists', 'You’re already in the queue. Ask the front desk.');
  return out;
});

export const runningLate = onCall(async req => {
  const { id, a } = await bookingFromToken(req.data);
  const info = await loadInfo(), pol = policyOf(info), now = Date.now();
  const mins = Math.max(5, Math.min(30, parseInt(req.data && req.data.mins, 10) || 10));
  const startAt = a.startAt || startMs(a.date, a.time);
  if (a.status !== 'booked' || now > startAt + 30 * 60e3 || startAt - now > 3 * 3600e3) throw new HttpsError('failed-precondition', 'You can only tell us this on the day, close to your time.');
  await apptRef(id).update({ late: { mins, at: now } });
  return publicView(id, { ...a, late: { mins, at: now } }, info);
});

// =============== after the visit ===============
export const rateVisit = onCall(async req => {
  const { id, a } = await bookingFromToken(req.data);
  const info = await loadInfo();
  if (a.status !== 'done') throw new HttpsError('failed-precondition', 'You can rate your visit after your cut.');
  const stars = Math.max(1, Math.min(5, parseInt(req.data && req.data.stars, 10) || 0));
  const text = String(req.data && req.data.text || '').trim().slice(0, 400);
  const rating = { stars, text, at: Date.now() };
  await apptRef(id).update({ rating });
  return { ...publicView(id, { ...a, rating }, info), loyalty: await loyaltyOf(a, info), rebook: rebookLink('.', a, info) };
});

// =============== waitlist ===============
export const joinWaitlist = onCall(async req => {
  await limit(req, 'waitlist', 10, 60);
  const info = await loadInfo(), pol = policyOf(info), d = req.data || {};
  const name = String(d.name || '').trim().slice(0, 80), phone = normalizePhone(d.phone), email = String(d.email || '').trim().toLowerCase().slice(0, 120);
  const date = String(d.date || ''), win = ['any', 'morning', 'afternoon', 'evening'].includes(d.window) ? d.window : 'any';
  const barberId = String(d.barberId || ''), serviceIds = Array.isArray(d.serviceIds) ? d.serviceIds.map(String).slice(0, 6) : [];
  if (!name) throw new HttpsError('invalid-argument', 'Enter your name.');
  if (!phone) throw new HttpsError('invalid-argument', 'Enter a valid mobile number, like 0917 123 4567.');
  if (email && !validEmail(email)) throw new HttpsError('invalid-argument', 'Check your email address.');
  const today = phNow().date;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < today || date > addDays(today, pol.bookAheadDays)) throw new HttpsError('invalid-argument', 'Pick a date within the booking window.');
  if (d.consent !== true) throw new HttpsError('invalid-argument', 'Please agree to be contacted about this.');
  const mine = (await db.collection('waitlist').where('phoneKey', '==', phone).get()).docs.map(x => x.data()).filter(x => x.status === 'waiting' && x.date >= today);
  if (mine.some(x => x.date === date)) throw new HttpsError('already-exists', 'You’re already on the waitlist for that day.');
  if (mine.length >= 3) throw new HttpsError('resource-exhausted', 'You can be on the waitlist for up to 3 days at a time.');
  await db.collection('waitlist').add({ name, phone, phoneKey: phone, email, date, window: win, barberId, serviceIds, status: 'waiting', createdAt: Date.now() });
  return { ok: true };
});

async function notifyWaitlist(freed, info) {
  const pol = policyOf(info), now = Date.now();
  const open = freed.filter(x => startMs(x.date, x.time) > now + pol.leadMinutes * 60e3);
  if (!open.length) return;
  for (const date of [...new Set(open.map(x => x.date))]) {
    const entries = (await db.collection('waitlist').where('date', '==', date).get()).docs.filter(x => x.data().status === 'waiting').sort((a, b) => a.data().createdAt - b.data().createdAt);
    let sent = 0;
    for (const e of entries) {
      if (sent >= 5) break;
      const w = e.data(), slot = open.filter(x => x.date === date).sort((a, b) => a.time.localeCompare(b.time)).find(x => waitlistMatches(w, x));
      if (!slot) continue;
      const person = { name: w.name, phone: w.phone, email: w.email, date, time: slot.time, barberName: barberName(info, slot.barberId) };
      const res = await sendTo('slot_open', person, info, `${site()}/#book`);
      await e.ref.update({ status: 'notified', notifiedAt: now, notifiedSlot: `${slot.time} ${person.barberName}`.trim(), result: res });
      sent++;
    }
  }
}

// =============== "time for a trim" reminders ===============
async function hasUpcoming(customerId, phone) {
  const now = Date.now();
  if (customerId) { const q = await db.collection('appointments').where('customerId', '==', customerId).where('date', '>=', phNow().date).get(); if (q.docs.some(x => ['booked', 'pending_payment'].includes(x.data().status))) return true; }
  if (phone) { const q = await db.collection('appointments').where('phone', '==', phone).where('status', '==', 'booked').get(); if (q.docs.some(x => (x.data().startAt || 0) > now)) return true; }
  return false;
}
async function remindOne(ref, c, lastVisit, info) {
  const last = (await db.collection('sales').where('customerId', '==', ref.id).orderBy('date', 'desc').limit(1).get()).docs[0];
  const link = last ? rebookLink(site(), last.data(), info) : `${site()}/#book`; // "Book now" = same cut, same barber
  const res = await sendTo('rebook', { name: c.name, phone: c.phone, email: c.email }, info, link);
  await ref.update({ rebookSentFor: lastVisit, rebookSentAt: Date.now() });
  return res;
}
export const sendRebookReminders = onSchedule({ schedule: 'every day 10:00', timeZone: 'Asia/Manila', secrets: NOTIFY_SECRETS }, async () => {
  const info = await loadInfo(), days = policyOf(info).rebookDays;
  if (!days) return;
  const target = addDays(phNow().date, -days);
  const ids = [...new Set((await db.collection('sales').where('date', '==', target).get()).docs.map(x => x.data().customerId).filter(Boolean))];
  let n = 0;
  for (const id of ids) {
    const ref = db.doc(`customers/${id}`), snap = await ref.get(); if (!snap.exists) continue;
    const c = snap.data();
    if (c.noReminders || !c.phone || (c.rebookSentFor || '') >= target) continue;
    const later = await db.collection('sales').where('customerId', '==', id).where('date', '>', target).limit(1).get();
    if (!later.empty || await hasUpcoming(id, normalizePhone(c.phone))) continue;
    await remindOne(ref, c, target, info); n++;
  }
  logger.info(`Trim reminders sent: ${n}`);
});
export const sendTrimReminder = onCall({ secrets: NOTIFY_SECRETS }, async req => {
  if (!(await isFront(req))) throw new HttpsError('permission-denied', 'Only the front desk or the owner can send reminders.');
  const id = String(req.data && req.data.customerId || '');
  const ref = db.doc(`customers/${id}`), snap = id ? await ref.get() : null;
  if (!snap || !snap.exists) throw new HttpsError('not-found', 'Client not found.');
  const c = snap.data();
  if (!c.phone && !c.email) throw new HttpsError('failed-precondition', 'This client has no phone or email on file.');
  const last = String(req.data.lastVisit || phNow().date);
  return await remindOne(ref, c, last, await loadInfo());
});

export const rescheduleBooking = onCall({ secrets: NOTIFY_SECRETS }, async req => {
  const { id } = await bookingFromToken(req.data);
  const info = await loadInfo();
  const now = Date.now(), pol = policyOf(info);
  const date = String(req.data.date || ''), time = String(req.data.time || ''), wanted = String(req.data.barberId || '');
  const result = await db.runTransaction(async tx => {
    const s = await tx.get(apptRef(id));
    const a = s.data();
    const pv = publicView(id, a, info);
    if (!pv.canReschedule) throw new HttpsError('failed-precondition', `Bookings can only be moved up to ${pol.rescheduleHours} hours before the appointment.`);
    const v = validateRequest(info, { name: a.name, phone: a.phone, email: a.email, consent: true, serviceIds: a.serviceIds, date, time, barberId: wanted }, now);
    if (!v.ok) throw new HttpsError('invalid-argument', v.error);
    const old = desiredSlots(a, info).map(x => slotRef(x.id));
    const refs = v.barbers.map(b => v.times.map(t => slotRef(slotId(b, v.date, t))));
    const snaps = await tx.getAll(...refs.flat(), ...old);
    const oldSnaps = snaps.splice(refs.flat().length);
    let k = 0;
    const free = refs.map(rs => rs.map(() => snaps[k++]).every(x => !(x.exists && isActiveSlot(x.data(), now) && x.data().bookingId !== id)));
    const pick = free.indexOf(true);
    if (pick < 0) throw new HttpsError('already-exists', 'That time is taken. Please pick another.');
    const b = v.barbers[pick], newIds = refs[pick].map(r => r.id);
    oldSnaps.filter(x => x.exists && x.data().bookingId === id && !newIds.includes(x.id)).forEach(x => tx.delete(x.ref));
    refs[pick].forEach((r, i) => tx.set(r, { barberId: b, date: v.date, time: v.times[i], state: 'booked', holdUntil: 0, bookingId: id }));
    const upd = { date: v.date, time: v.time, startAt: v.at, barberId: b, mins: v.mins, blocks: newIds, reschedules: (a.reschedules || 0) + 1, reminders: {} };
    tx.update(apptRef(id), upd);
    return { ...a, ...upd };
  });
  await notify('rescheduled', id, result, info);
  return publicView(id, result, info);
});

export const cancelBooking = onCall({ secrets: NOTIFY_SECRETS }, async req => {
  const { id } = await bookingFromToken(req.data);
  const info = await loadInfo();
  const result = await db.runTransaction(async tx => {
    const a = (await tx.get(apptRef(id))).data();
    if (!publicView(id, a, info).canCancel) throw new HttpsError('failed-precondition', 'It’s too close to your appointment to cancel online. Please call the shop.');
    const pol = policyOf(info), refund = refundOnCancel({ ...a, startAt: a.startAt || startMs(a.date, a.time) }, pol);
    const upd = { status: 'cancelled', cancelledBy: 'customer', cancelledAt: Date.now(), 'deposit.status': refund ? 'refund_due' : a.deposit && a.deposit.status === 'paid' ? 'kept' : (a.deposit && a.deposit.status) || 'unpaid' };
    tx.update(apptRef(id), upd);
    return { ...a, status: 'cancelled', deposit: { ...(a.deposit || {}), status: upd['deposit.status'] } };
  });
  await notify('cancelled', id, result, info, { shop: 'shop_cancelled' });
  return publicView(id, result, info);
});

// =============== background jobs ===============
export const expireHolds = onSchedule({ schedule: 'every 5 minutes', timeZone: 'Asia/Manila', secrets: [PAYMONGO_SECRET_KEY] }, async () => {
  const now = Date.now();
  const q = await db.collection('appointments').where('status', '==', 'pending_payment').where('holdUntil', '<', now).limit(200).get();
  for (const d of q.docs) {
    const expired = await db.runTransaction(async tx => {
      const s = await tx.get(d.ref);
      if (!s.exists || s.data().status !== 'pending_payment') return false;
      tx.update(d.ref, { status: 'expired', expiredReason: 'not_paid' });
      return true;
    });
    if (expired) await expireCheckout(PAYMONGO_SECRET_KEY.value(), d.data().deposit && d.data().deposit.checkoutId);
  }
  if (q.size) logger.info(`Expired ${q.size} unpaid holds`);
});

export const sendReminders = onSchedule({ schedule: 'every 30 minutes', timeZone: 'Asia/Manila', secrets: NOTIFY_SECRETS }, async () => {
  const now = Date.now(), H = 3600e3;
  const info = await loadInfo();
  const q = await db.collection('appointments').where('status', '==', 'booked').where('startAt', '>', now).where('startAt', '<=', now + 26 * H).get();
  for (const d of q.docs) {
    const a = d.data();
    if (!a.notify) continue;
    const left = a.startAt - now, r = a.reminders || {};
    // the day-before reminder says "tomorrow": skip it for same-day bookings and ones made in the last 3 hours
    // (the confirmation just went out); those still get the 2-hour reminder
    const sameDay = a.date === phNow(now).date, fresh = now - (a.createdAt || 0) < 3 * H;
    if (!r.day && left <= 24 * H && left > 3 * H && !sameDay && !fresh) {
      await d.ref.update({ 'reminders.day': true });
      await notify('reminder', d.id, a, info);
    } else if (!r.soon && left <= 2 * H) {
      await d.ref.update({ 'reminders.soon': true });
      await notify('soon', d.id, a, info, { email: false });
    }
  }
});

// Keeps slots/ in step with appointments, including bookings the shop adds by phone in the dashboard.
// Online bookings already claim their slots inside a transaction, so for those this is usually a no-op.
// =============== receipts ===============
const receiptLink = (id, t) => `${site()}/receipt.html?id=${encodeURIComponent(id)}&t=${encodeURIComponent(t)}`;
async function receiptFor(id, s, info) {
  const visits = s.customerId ? (await db.collection('sales').where('customerId', '==', s.customerId).count().get()).data().count : 0;
  return receiptView(id, s, info, barberName(info, s.barberId), visits);
}
// The receipt page and the "Your receipt" card on the booking page. The token is written by the dashboard at checkout.
export const getReceipt = onCall(async req => {
  const id = String(req.data && req.data.id || ''), t = String(req.data && req.data.t || '');
  if (!id || !t || id.includes('/')) throw new HttpsError('not-found', 'Receipt not found.');
  const s = await db.doc(`sales/${id}`).get();
  if (!s.exists || !s.data().rtoken || !tokenMatches(t, s.data().rtoken)) throw new HttpsError('not-found', 'Receipt not found. Check the link.');
  return receiptFor(id, s.data(), await loadInfo());
});
// After every checkout: text the client a short receipt and email the full one (when we have their email).
export const sendReceipt = onDocumentCreated({ document: 'sales/{id}', secrets: NOTIFY_SECRETS }, async event => {
  const s = event.data && event.data.data(); if (!s || !s.rtoken) return;
  await deliverReceipt(event.params.id, s, event.data.ref, false);
});
// After a sale is fixed (Fix this sale): send the corrected receipt the same way
export const resendReceipt = onCall({ secrets: NOTIFY_SECRETS }, async req => {
  if (!(await isFront(req))) throw new HttpsError('permission-denied', 'Only the shop can do this.');
  const id = String(req.data && req.data.id || ''); if (!id || id.includes('/')) throw new HttpsError('invalid-argument', 'Which sale?');
  const ref = db.doc(`sales/${id}`), snap = await ref.get(); if (!snap.exists) throw new HttpsError('not-found', 'Sale not found.');
  let s = snap.data(); if (!s.rtoken) { s = { ...s, rtoken: crypto.randomBytes(16).toString('hex') }; await ref.update({ rtoken: s.rtoken }); }
  return deliverReceipt(id, s, ref, true);
});
async function deliverReceipt(id, s, ref, corrected) {
  const info = await loadInfo(), pol = policyOf(info);
  if (pol.receipts === false) return { off: true };
  let email = validEmail(s.email) ? String(s.email).trim() : '';
  if (!email && s.apptId) { const a = await apptRef(s.apptId).get(); email = a.exists ? a.data().email || '' : ''; }
  if (!email && s.customerId) { const c = await db.doc(`customers/${s.customerId}`).get(); email = c.exists ? c.data().email || '' : ''; }
  if (!s.phone && !email) return { none: true };
  const r = await receiptFor(id, s, info), link = receiptLink(id, s.rtoken);
  const smsCfg = { apiKey: SEMAPHORE_API_KEY.value(), sender: SMS_SENDER_NAME.value() };
  const mailCfg = { user: SHOP_EMAIL.value(), pass: GMAIL_APP_PASSWORD.value(), fromName: (info.shop && info.shop.name) || 'Barbershop' };
  const out = {};
  if (s.phone && pol.receiptTexts !== false) out.sms = await sendSms(smsCfg, normalizePhone(s.phone) || s.phone, (corrected ? 'CORRECTED ' : '') + receiptSms(r, info));
  if (email) { const m = receiptEmail(r, info, link); out.email = await sendEmail(mailCfg, email, corrected ? { ...m, subject: 'Corrected: ' + m.subject } : m); }
  await ref.update({ receiptSent: { at: Date.now(), ...out, ...(corrected ? { corrected: true } : {}) } }).catch(() => {});
  return { ...out, to: { phone: s.phone || '', email } };
}

// The receipt modal's "Email receipt": send (or send again) a sale's receipt to any address the client gives
export const emailReceipt = onCall({ secrets: NOTIFY_SECRETS }, async req => {
  const me = await adminOf(req); if (!me || roleOf(me) === 'staff') throw new HttpsError('permission-denied', 'Only the shop can do this.');
  const id = String(req.data && req.data.id || ''), to = String(req.data && req.data.email || '').trim();
  if (!id || id.includes('/')) throw new HttpsError('invalid-argument', 'Which sale?');
  if (!validEmail(to)) throw new HttpsError('invalid-argument', 'Check the email address.');
  const ref = db.doc(`sales/${id}`), snap = await ref.get(); if (!snap.exists) throw new HttpsError('not-found', 'Sale not found.');
  let s = snap.data();
  if (!s.rtoken) { s = { ...s, rtoken: crypto.randomBytes(16).toString('hex') }; await ref.update({ rtoken: s.rtoken }); }
  const info = await loadInfo(), r = await receiptFor(id, s, info), link = receiptLink(id, s.rtoken);
  const mailCfg = { user: SHOP_EMAIL.value(), pass: GMAIL_APP_PASSWORD.value(), fromName: (info.shop && info.shop.name) || 'Barbershop' };
  const out = await sendEmail(mailCfg, to, receiptEmail(r, info, link));
  await ref.update({ email: to, receiptSent: { ...(s.receiptSent || {}), at: Date.now(), email: out } }).catch(() => {});
  await logActivity(me, 'sale', `Emailed the receipt for ${s.name || 'a walk-in'} to ${to}`);
  return { ok: true, email: out };
});

// Payroll: email a paid payslip to the staff member (their payslip email, or their sign-in email)
export const emailPayslip = onCall({ secrets: NOTIFY_SECRETS }, async req => {
  const me = await bossOf(req); if (!me) throw new HttpsError('permission-denied', 'Only the owner can send payslips.');
  const c = String(req.data && req.data.cutoff || ''), staffId = String(req.data && req.data.staffId || '');
  if (!/^\d{4}-\d{2}-[12]$/.test(c) || !staffId || staffId.includes('/')) throw new HttpsError('invalid-argument', 'Which payslip?');
  const p = await db.doc(`payslips/${c}_${staffId}`).get(); if (!p.exists) throw new HttpsError('failed-precondition', 'Mark the payslip paid first.');
  const st = await db.doc(`staff/${staffId}`).get(), b = st.exists ? st.data() : {};
  const to = String(b.slipEmail || (b.login && b.login.email) || '').trim();
  if (!validEmail(to)) throw new HttpsError('failed-precondition', 'Add their email in Staff → Edit first.');
  const info = await loadInfo(), ok = await sendEmail({ user: SHOP_EMAIL.value(), pass: GMAIL_APP_PASSWORD.value(), fromName: (info.shop && info.shop.name) || 'Barbershop' }, to, payslipEmail(p.data(), info));
  if (!ok) throw new HttpsError('unavailable', 'The email couldn’t be sent. Check the shop’s email settings.');
  await p.ref.update({ emailedAt: Date.now(), emailedTo: to });
  await logActivity(me, 'money', `Emailed ${b.name || 'a staff member'}'s payslip (${c}) to ${to}`);
  return { ok: true, to };
});

// Inventory → Orders: send a purchase order to the supplier by email (copy to the shop, replies go to the shop) or text
export const sendPurchaseOrder = onCall({ secrets: NOTIFY_SECRETS }, async req => {
  const me = await bossOf(req); if (!me) throw new HttpsError('permission-denied', 'Only the owner can send orders.');
  const id = String(req.data && req.data.id || ''), via = req.data && req.data.via === 'sms' ? 'sms' : 'email';
  if (!id || id.includes('/')) throw new HttpsError('invalid-argument', 'Which order?');
  const ref = db.doc(`orders/${id}`), snap = await ref.get(); if (!snap.exists) throw new HttpsError('not-found', 'Order not found.');
  const po = snap.data(), sup = po.supplierId ? (await db.doc(`suppliers/${po.supplierId}`).get()).data() : null;
  if (!sup) throw new HttpsError('failed-precondition', 'Choose a supplier for this order first.');
  if (!poLines(po).length) throw new HttpsError('failed-precondition', 'Add at least one item to the order.');
  const info = await loadInfo(); let ok = false, to = '';
  if (via === 'email') {
    to = String(sup.email || '').trim(); if (!validEmail(to)) throw new HttpsError('failed-precondition', 'Add the supplier’s email first (Inventory → Suppliers → Edit).');
    const shopMail = SHOP_EMAIL.value();
    ok = await sendEmail({ user: shopMail, pass: GMAIL_APP_PASSWORD.value(), fromName: (info.shop && info.shop.name) || 'Barbershop' }, to, { ...poEmail(po, sup, info), cc: shopMail, replyTo: shopMail });
  } else {
    to = normalizePhone(sup.phone || '') || ''; if (!to) throw new HttpsError('failed-precondition', 'Add the supplier’s mobile number first.');
    ok = await sendSms({ apiKey: SEMAPHORE_API_KEY.value(), sender: SMS_SENDER_NAME.value() }, to, poSms(po, sup, info));
  }
  if (!ok) throw new HttpsError('unavailable', via === 'email' ? 'The email couldn’t be sent. Check the shop’s email settings, or copy the order and send it on Messenger.' : 'The text couldn’t be sent. Check the text-message credits, or copy the order instead.');
  const at = Date.now();
  await ref.update({ status: ['draft', 'sent'].includes(po.status || 'draft') ? 'sent' : po.status, sentAt: at, sentVia: via, history: [...(po.history || []), { at, s: 'sent', via, by: me.name || me.email || '' }].slice(-30) });
  await logActivity(me, 'stock', `Sent order ${po.no} to ${sup.name} by ${via === 'email' ? 'email' : 'text'}`);
  return { ok: true, to };
});

// Today's queue without names (public/queue), so the website can show the live walk-in wait
async function writeQueue(info) {
  const date = phNow().date, snap = await db.collection('appointments').where('date', '==', date).get();
  await db.doc('public/queue').set(queueItems(snap.docs.map(d => d.data()), info, date));
}
// Blocked time (Dashboard → Schedule → Calendar → Block time): claims the barber's slots (or every barber's, for the
// whole shop) so online booking can't take them; removing the block frees them again. Existing bookings are left alone.
export const syncBlockSlots = onDocumentWritten({ document: 'blocks/{id}' }, async event => {
  const id = event.params.id, key = 'block:' + id;
  const after = event.data.after.exists ? event.data.after.data() : null;
  const info = (await db.doc('public/info').get()).data() || {}, pol = policyOf(info);
  const old = await db.collection('slots').where('bookingId', '==', key).get();
  const who = after ? (after.barberId ? [after.barberId] : (info.barbers || []).map(b => b.id)) : [];
  const want = after ? who.flatMap(bid => blockTimes(after.time, Number(after.mins) || pol.step, pol.step).map(t => ({ id: slotId(bid, after.date, t), barberId: bid, time: t }))) : [];
  await db.runTransaction(async tx => {
    const snaps = want.length ? await tx.getAll(...want.map(x => slotRef(x.id))) : [];
    old.docs.forEach(d => { if (!want.some(x => x.id === d.id)) tx.delete(d.ref); });
    const now = Date.now();
    want.forEach((x, i) => { const cur = snaps[i].exists ? snaps[i].data() : null; if (cur && cur.bookingId !== key && isActiveSlot(cur, now)) return; tx.set(slotRef(x.id), { barberId: x.barberId, date: after.date, time: x.time, state: 'booked', holdUntil: 0, bookingId: key }); });
  });
});
export const syncSlots = onDocumentWritten({ document: 'appointments/{id}', secrets: NOTIFY_SECRETS }, async event => {
  const id = event.params.id;
  const before = event.data.before.exists ? event.data.before.data() : null;
  const after = event.data.after.exists ? event.data.after.data() : null;
  const infoSnap = await db.doc('public/info').get();
  if (!infoSnap.exists) return;
  const info = infoSnap.data();
  if ([before && before.date, after && after.date].includes(phNow().date)) await writeQueue(info).catch(e => logger.warn('queue', e));
  const want = desiredSlots(after, info);
  const have = (after ? after.blocks : before && before.blocks) || [];
  const startAt = after && after.date && after.time ? startMs(after.date, after.time) : null;
  const mins = after ? apptMins(after, info) : null;
  const sameBlocks = want.length === have.length && want.every(x => have.includes(x.id));
  const state = after ? slotStateFor(after.status) : 'booked';

  let freed = [];
  await db.runTransaction(async tx => {
    freed = [];
    const ids = [...new Set([...have, ...want.map(x => x.id)])];
    const snaps = ids.length ? await tx.getAll(...ids.map(slotRef)) : [];
    const byId = Object.fromEntries(snaps.map(s => [s.id, s.exists ? s.data() : null]));
    const now = Date.now();
    // release slots we no longer need
    for (const sid of have) if (!want.some(x => x.id === sid) && byId[sid] && byId[sid].bookingId === id) { tx.delete(slotRef(sid)); const p = parseSlotId(sid); if (p) freed.push(p); }
    // claim the ones we need, unless someone else holds them
    const claimed = []; let conflict = false;
    for (const x of want) {
      const cur = byId[x.id];
      if (cur && cur.bookingId !== id && isActiveSlot(cur, now)) { conflict = true; continue; }
      claimed.push(x.id);
      const holdUntil = state === 'held' ? (after.holdUntil || 0) : 0;
      if (!cur || cur.bookingId !== id || cur.state !== state || (cur.holdUntil || 0) !== holdUntil) {
        tx.set(slotRef(x.id), { barberId: after.barberId, date: after.date, time: x.time, state, holdUntil, bookingId: id });
      }
    }
    if (!after) return;
    // Only write back what changed, so this trigger never loops on its own updates.
    const upd = {};
    const claimedSame = claimed.length === have.length && claimed.every(x => have.includes(x));
    if (!claimedSame) upd.blocks = claimed;
    if (!!after.conflict !== conflict) upd.conflict = conflict;
    if (startAt && after.startAt !== startAt) upd.startAt = startAt;
    if (mins && !after.mins) upd.mins = mins;
    if (Object.keys(upd).length) tx.update(apptRef(id), upd);
  });
  // Any slot that just opened (cancellation, reschedule, expired hold) is offered to the waitlist for that day.
  if (freed.length) await notifyWaitlist(freed, info).catch(e => logger.error('Waitlist notify failed', e.message));
  // Messages that follow a change the shop made in the dashboard
  if (before && after && after.notify) {
    const was = before.status, now = after.status, say = (k, o) => notify(k, id, after, info, o).catch(e => logger.error(k, e.message));
    if (was === 'pending_payment' && now === 'booked' && after.payMethod === 'gcash') await say('confirmed', { shop: null }); // GCash screenshot approved
    else if (after.proof && after.proof.status === 'rejected' && !(before.proof && before.proof.status === 'rejected')) await say('proof_rejected');
    else if (was !== 'done' && now === 'done' && !after.rating) await say('rate'); // "How was your cut?"
    // the shop cancelled it in the dashboard (the client's own cancel is texted by cancelBooking)
    else if (['booked', 'pending_payment'].includes(was) && now === 'cancelled' && after.cancelledBy !== 'customer') await say('cancelled');
    // the shop moved it (calendar drag or Edit); the client's own reschedule counts up `reschedules` and is texted there
    else if (was === 'booked' && now === 'booked' && (before.date !== after.date || before.time !== after.time || (before.barberId || '') !== (after.barberId || ''))
      && (after.reschedules || 0) === (before.reschedules || 0) && !after.quietMove) await say('rescheduled');
  }
  // A booking the front desk took by phone: give it a booking code and private link, and confirm it if "Text the client" is on
  if (!before && after && after.source === 'phone' && after.status === 'booked') {
    const add = {}; if (!after.code) add.code = bookingCode(); if (!after.token) add.token = newToken();
    if (Object.keys(add).length) await apptRef(id).update(add).catch(e => logger.error('Phone booking code failed', e.message));
    if (after.notify && after.phone) await notify('confirmed', id, { ...after, ...add, deposit: after.deposit || { amount: 0, status: 'none' } }, info, { shop: null }).catch(e => logger.error('confirmed', e.message));
  }
});

// =============== Facebook page photos -> website gallery ===============
// The owner pastes a Page access token in Dashboard → Website → Facebook photos (stored in private/facebook,
// which only admins and this server can read). Photo links from Facebook expire after a while, so they are
// refreshed on every run.
async function pullFacebookPhotos() {
  const ref = db.doc('private/facebook'), cfg = (await ref.get()).data() || {};
  if (!cfg.token) return { ok: false, reason: 'not-connected' };
  const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(cfg.pageId || 'me')}/photos?type=uploaded&fields=images,name,created_time,link&limit=24&access_token=${encodeURIComponent(cfg.token)}`;
  const r = await fetch(url), j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) {
    const msg = (j.error && j.error.message) || `Facebook answered ${r.status}`;
    await ref.set({ lastError: msg, lastTry: Date.now() }, { merge: true });
    throw new HttpsError('failed-precondition', `Facebook: ${msg}`);
  }
  const photos = (j.data || []).map(p => {
    const imgs = (p.images || []).slice().sort((a, b) => b.width - a.width), img = imgs.find(i => i.width <= 1080) || imgs[0];
    return img && { id: `fb_${p.id}`, url: img.source, caption: String(p.name || '').split('\n')[0].slice(0, 120), at: Date.parse(p.created_time) || 0, link: p.link || '' };
  }).filter(Boolean);
  await db.doc('public/info').set({ fbPhotos: photos, fbSyncedAt: Date.now() }, { merge: true });
  await ref.set({ lastOk: Date.now(), lastError: '', count: photos.length }, { merge: true });
  return { ok: true, count: photos.length };
}
export const syncFacebookPhotos = onSchedule({ schedule: 'every 3 hours', timeZone: 'Asia/Manila' }, async () => {
  await pullFacebookPhotos().catch(e => logger.error('Facebook photo sync failed', e.message));
});
// =============== weekly backup ===============
// Every Sunday at 3 AM: all the shop's records (no photos) as one JSON file in Cloud Storage, backups/YYYY-MM-DD.json.
// The last 12 are kept. Download them in the Firebase console → Storage → backups.
const BACKUP_COLS = ['bills', 'blocks', 'staff', 'appointments', 'sales', 'expenses', 'customers', 'inventory', 'payouts', 'waitlist', 'attendance', 'promos', 'closings', 'leaves', 'timeclock', 'activity', 'payslips', 'advances', 'loans', 'suppliers', 'orders', 'paylocks', 'shiftChanges', 'expenseRequests', 'held', 'training', 'saleEdits', 'staffPrivate', 'slipAdjust'];
export const weeklyBackup = onSchedule({ schedule: '0 3 * * 0', timeZone: 'Asia/Manila', timeoutSeconds: 540, memory: '512MiB' }, async () => {
  const out = { at: new Date().toISOString(), info: (await db.doc('public/info').get()).data() || null };
  for (const c of BACKUP_COLS) out[c] = (await db.collection(c).get()).docs.map(d => ({ id: d.id, ...d.data() }));
  const bucket = getStorage().bucket(), name = `backups/${phNow().date}.json`;
  await bucket.file(name).save(JSON.stringify(out), { contentType: 'application/json', resumable: false });
  const [files] = await bucket.getFiles({ prefix: 'backups/' });
  const old = files.filter(f => /\.json$/.test(f.name)).sort((a, b) => b.name.localeCompare(a.name)).slice(12);
  await Promise.all(old.map(f => f.delete().catch(() => {})));
  await db.doc('private/backup').set({ last: Date.now(), file: name, counts: Object.fromEntries(BACKUP_COLS.map(c => [c, out[c].length])) });
});

// =============== official receipt numbers ===============
// One number per sale, in order, with no gaps or repeats even from two phones at once (private/receipts.next).
export const nextReceiptNo = onCall(async req => {
  if (!(await isFront(req))) throw new HttpsError('permission-denied', 'Only the shop can do this.');
  const ref = db.doc('private/receipts');
  const no = await db.runTransaction(async tx => { const s = await tx.get(ref), n = Math.max(1, (s.exists && s.data().next) || 1); tx.set(ref, { next: n + 1, at: Date.now() }, { merge: true }); return n; });
  return { no };
});
export const syncFacebookNow = onCall(async req => {
  if (!(await isFront(req))) throw new HttpsError('permission-denied', 'Only the shop can do this.');
  return pullFacebookPhotos();
});

// =============== Setmore bookings → our appointments (one way) ===============
// private/setmore: { feeds: [{ url, barberId, account }], lastOk, lastError, counts } — links pasted in Shop setup.
// Every 10 minutes each staff calendar link is read; its bookings become appointments with source 'setmore', which
// claims those slots (syncSlots) so the website can't double-book them. Only upcoming bookings are kept in step.
const SM_DAYS_BACK = 1, SM_DAYS_AHEAD = 90;
async function pullSetmore() {
  const ref = db.doc('private/setmore'), cfg = (await ref.get()).data() || {};
  const feeds = (cfg.feeds || []).map(f => ({ ...f, url: cleanFeedUrl(f.url) })).filter(f => f.url && f.barberId);
  if (!feeds.length) return { ok: false, reason: 'no-feeds' };
  const info = await loadInfo(), step = policyOf(info).step || 15, services = info.services || [];
  const today = phNow().date, from = addDaysPH(today, -SM_DAYS_BACK), to = addDaysPH(today, SM_DAYS_AHEAD);
  const counts = { added: 0, updated: 0, cancelled: 0, feeds: feeds.length, failed: 0 }, errors = [];
  for (const f of feeds) {
    let events;
    try {
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 15000);
      const r = await fetch(f.url, { signal: ctl.signal, redirect: 'follow', headers: { accept: 'text/calendar, text/plain' } }).finally(() => clearTimeout(t));
      if (!r.ok) throw new Error(`Setmore answered ${r.status}`);
      if (r.url && !cleanFeedUrl(r.url)) throw new Error('The link sent us to a page outside Setmore');
      const text = (await r.text()).slice(0, 5e6);
      events = parseIcs(text);
      if (!events) throw new Error('That link didn’t return a calendar. Copy the 1-way sync link again.');
    } catch (e) { counts.failed++; errors.push(`${barberName(info, f.barberId) || f.barberId}: ${e.name === 'AbortError' ? 'Setmore took too long to answer' : e.message}`); continue; }
    const want = new Map();
    for (const ev of events) {
      const a = toAppointment(ev, { barberId: f.barberId, services, step, account: f.account || '' });
      if (!a || a.date < from || a.date > to) continue;
      want.set(extDocId(a.extId, f.barberId), a);
    }
    // what we already imported from this barber's link in the same window
    const mine = await db.collection('appointments').where('source', '==', 'setmore').where('barberId', '==', f.barberId).get();
    const have = new Map(mine.docs.filter(d => { const x = d.data(); return x.date >= from && x.date <= to; }).map(d => [d.id, d.data()]));
    const now = Date.now(), batch = [];
    for (const [id, a] of want) {
      const plan = planUpsert(a, have.get(id)); if (!plan) continue;
      if (plan.op === 'create') { batch.push([id, { ...plan.data, code: 'SM-' + id.slice(3, 9).toUpperCase(), reminders: {}, reschedules: 0, deposit: { amount: 0, status: 'none' }, guests: [], createdAt: now, importedAt: now }, false]); counts.added++; }
      else { batch.push([id, { ...plan.data, importedAt: now }, true]); if (plan.data.status === 'cancelled') counts.cancelled++; else counts.updated++; }
    }
    // gone from Setmore (cancelled or deleted there) and still upcoming here → cancel, which frees the slots
    for (const [id, x] of have) if (!want.has(id) && (x.status || 'booked') === 'booked' && (x.startAt || 0) > now) { batch.push([id, { status: 'cancelled', cancelledBy: 'setmore', importedAt: now }, true]); counts.cancelled++; }
    for (let i = 0; i < batch.length; i += 400) {
      const wb = db.batch();
      batch.slice(i, i + 400).forEach(([id, data, merge]) => merge ? wb.set(apptRef(id), data, { merge: true }) : wb.set(apptRef(id), data));
      await wb.commit();
    }
  }
  await ref.set({ lastRun: Date.now(), ...(counts.failed < feeds.length ? { lastOk: Date.now() } : {}), lastError: errors.join(' · ').slice(0, 600), counts }, { merge: true });
  return { ok: counts.failed < feeds.length, ...counts, errors };
}
const addDaysPH = (date, n) => { const d = new Date(date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const syncSetmore = onSchedule({ schedule: 'every 10 minutes', timeZone: 'Asia/Manila', timeoutSeconds: 300 }, async () => {
  const r = await pullSetmore().catch(e => { logger.error('Setmore sync', e.message); return null; });
  if (r && r.ok === false && r.reason !== 'no-feeds') logger.warn('Setmore sync problems', r.errors);
});
export const syncSetmoreNow = onCall(async req => {
  if (!(await isFront(req))) throw new HttpsError('permission-denied', 'Only the shop can do this.');
  return pullSetmore();
});

// =============== staff accounts, owner PIN, activity log ===============
// admins/{uid}: { role: 'owner' | 'desk' | 'staff', staffId, name, email }. A missing role means owner.
// The owner PIN unlocks owner-only actions on another account until Lock or sign-out (pinLock), with a 12-hour safety cap: elevations/{uid}.until,
// which firestore.rules checks. Every sensitive change is written to activity/ (read by the owner only).
async function adminOf(req) { if (!req.auth) return null; const s = await db.doc(`admins/${req.auth.uid}`).get(); return s.exists ? { uid: req.auth.uid, ...s.data() } : null; }
async function bossOf(req) {
  const a = await adminOf(req); if (!a) return null;
  if (roleOf(a) === 'owner' && await twoOk(req)) return a;
  const e = await db.doc(`elevations/${a.uid}`).get();
  return e.exists && (e.data().until || 0) > Date.now() ? a : null;
}
async function logActivity(a, kind, text, extra = {}) {
  try { await db.collection('activity').add({ at: Date.now(), by: (a && a.uid) || 'server', who: (a && (a.name || a.email)) || 'System', role: a ? roleOf(a) : 'system', kind, text: String(text).slice(0, 300), ...extra }); }
  catch (e) { logger.warn('activity log failed', e.message); }
}
const pinHash = (pin, salt) => crypto.scryptSync(String(pin), salt, 32).toString('hex');

export const staffLogin = onCall(async req => {
  const me = await bossOf(req); if (!me || roleOf(me) !== 'owner') throw new HttpsError('permission-denied', 'Only the owner can manage sign-ins.');
  const d = req.data || {}, staffId = String(d.staffId || ''), sRef = db.doc(`staff/${staffId}`), st = staffId ? await sRef.get() : null;
  if (!st || !st.exists) throw new HttpsError('not-found', 'Staff member not found.');
  const b = st.data(), cur = b.login || null, auth = getAuth();
  if (d.remove) {
    if (cur && cur.uid) { await db.doc(`admins/${cur.uid}`).delete(); try { await auth.deleteUser(cur.uid); } catch (_) {} }
    await sRef.update({ login: FieldValue.delete() });
    await logActivity(me, 'login', `Removed ${b.name}'s sign-in`);
    return { ok: true };
  }
  const email = String(d.email || '').trim().toLowerCase(), role = Object.hasOwn(ACCESS, String(d.role)) ? String(d.role) : 'staff', pass = String(d.password || '');
  if (!validEmail(email)) throw new HttpsError('invalid-argument', 'Enter a valid email.');
  if ((!cur || pass) && pass.length < 8) throw new HttpsError('invalid-argument', 'The password needs at least 8 characters.');
  let uid = cur && cur.uid;
  try {
    if (uid) await auth.updateUser(uid, { email, ...(pass ? { password: pass } : {}), displayName: b.name });
    else { let u; try { u = await auth.getUserByEmail(email); await auth.updateUser(u.uid, { password: pass, displayName: b.name }); } catch (_) { u = await auth.createUser({ email, password: pass, displayName: b.name }); } uid = u.uid; }
  } catch (e) { throw new HttpsError('failed-precondition', e.code === 'auth/email-already-exists' ? 'That email already has a sign-in.' : 'Couldn’t save the sign-in. ' + (e.message || '')); }
  await db.doc(`admins/${uid}`).set({ role, staffId, name: b.name, email, at: Date.now() });
  await sRef.update({ login: { uid, email, role } });
  await logActivity(me, 'login', `${cur ? 'Changed' : 'Gave'} ${b.name} a sign-in (${ACCESS[role]})`);
  return { ok: true, uid };
});

export const setPin = onCall(async req => {
  const me = await adminOf(req); if (!me || roleOf(me) !== 'owner' || !(await twoOk(req))) throw new HttpsError('permission-denied', 'Only the owner can set the PIN.');
  const pin = String(req.data && req.data.pin || '');
  if (!/^\d{4}$/.test(pin)) throw new HttpsError('invalid-argument', 'The PIN is 4 digits.');
  const salt = crypto.randomBytes(16).toString('hex');
  await db.doc('private/pin').set({ hash: pinHash(pin, salt), salt, fails: 0, lockUntil: 0, at: Date.now() });
  await logActivity(me, 'pin', 'Changed the owner PIN');
  return { ok: true };
});
export const pinUnlock = onCall(async req => {
  const me = await adminOf(req); if (!me) throw new HttpsError('permission-denied', 'Sign in first.');
  const ref = db.doc('private/pin'), now = Date.now(), pin = String(req.data && req.data.pin || '');
  // A 4-digit PIN only has 10,000 choices, so: tries are counted in a transaction (guesses sent all at once still count
  // one by one), and every lockout is twice as long as the last (15 min, 30 min, 1 h ... up to 24 h) until the right PIN.
  const r = await db.runTransaction(async tx => {
    const s = await tx.get(ref);
    if (!s.exists) return { kind: 'none' };
    const p = s.data();
    if ((p.lockUntil || 0) > now) return { kind: 'locked', mins: Math.ceil((p.lockUntil - now) / 60000) };
    if (crypto.timingSafeEqual(Buffer.from(pinHash(pin, p.salt), 'hex'), Buffer.from(p.hash, 'hex'))) { tx.update(ref, { fails: 0, strikes: 0 }); return { kind: 'ok' }; }
    const fails = (p.fails || 0) + 1, strikes = p.strikes || 0;
    if (fails < 5) { tx.update(ref, { fails }); return { kind: 'wrong' }; }
    const mins = Math.min(15 * 2 ** strikes, 24 * 60);
    tx.update(ref, { fails: 0, strikes: strikes + 1, lockUntil: now + mins * 60e3 });
    return { kind: 'lockout', mins };
  });
  const span = m => m >= 60 ? `${Math.round(m / 60)} hour${m >= 120 ? 's' : ''}` : `${m} minutes`;
  if (r.kind === 'none') throw new HttpsError('failed-precondition', 'No owner PIN yet. The owner sets it in Shop setup → Owner PIN.');
  if (r.kind === 'locked') throw new HttpsError('resource-exhausted', `Too many wrong tries. Try again in ${r.mins} min.`);
  if (r.kind === 'wrong' || r.kind === 'lockout') {
    await logActivity(me, 'pin', 'Wrong owner PIN' + (r.kind === 'lockout' ? ` (5 tries: locked ${span(r.mins)})` : ''));
    throw new HttpsError('permission-denied', r.kind === 'lockout' ? `Too many wrong tries. Locked for ${span(r.mins)}.` : 'Wrong PIN.');
  }
  const until = now + 12 * 3600e3, why = String(req.data && req.data.why || '').slice(0, 80);
  await db.doc(`elevations/${me.uid}`).set({ until, at: now });
  await logActivity(me, 'pin', `Owner PIN entered${why ? ': ' + why : ''}`);
  return { until };
});

export const pinLock = onCall(async req => {
  if (!req.auth) return { ok: true };
  await db.doc(`elevations/${req.auth.uid}`).delete().catch(() => {});
  return { ok: true };
});

// =============== Google reviews on the website ===============
// Google's terms don't allow storing reviews, so each website visit asks Google live, through here so the key stays secret.
// A daily limit (Shop setup → Google reviews, default 30 a day ≈ 900 a month) keeps it inside Google's free 1,000 a month;
// after that the website shows its own reviews and a "See our reviews on Google" button until the next day.
export const googleReviews = onCall({ secrets: [GOOGLE_MAPS_API_KEY] }, async req => {
  const info = await loadInfo(), place = String((info.shop || {}).googlePlaceId || '').trim(), key = GOOGLE_MAPS_API_KEY.value();
  if (!place || !key) return { ok: false, reason: 'not-set-up' };
  if (!/^[A-Za-z0-9_-]{10,300}$/.test(place)) return { ok: false, reason: 'bad-place-id' };
  const day = phNow().date, max = Math.max(0, parseInt(policyOf(info).googleDailyMax, 10) || 0), meter = db.doc(`meters/googleReviews_${day}`);
  const allowed = await db.runTransaction(async t => { const s = await t.get(meter), n = s.exists ? s.data().n || 0 : 0; if (n >= max) return false; t.set(meter, { n: n + 1, day }); return true; });
  if (!allowed) return { ok: false, reason: 'daily-limit' };
  let j;
  try {
    const r = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(place)}`, { headers: { 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': 'rating,userRatingCount,googleMapsUri,reviews' }, signal: AbortSignal.timeout(8000) });
    j = await r.json(); if (!r.ok) { logger.warn('Google reviews', r.status, j && j.error && j.error.message); return { ok: false, reason: 'google-error' }; }
  } catch (e) { logger.warn('Google reviews', e.message); return { ok: false, reason: 'google-error' }; }
  return googleReviewsView(j);
});

// =============== system evaluation (ISO/IEC 25010 questionnaire, evaluate.html) ===============
// Anyone with the link can answer once per visit; at most 10 per network per day so the results can't be flooded.
export const submitEvaluation = onCall(async req => {
  const c = cleanEvaluation(req.data); if (!c.ok) throw new HttpsError('invalid-argument', c.why);
  const day = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10), ip = callerIp(req);
  const lim = db.doc(`evalLimits/${sha(ip + day).slice(0, 32)}`);
  await db.runTransaction(async t => { const s = await t.get(lim), n = s.exists ? s.data().n || 0 : 0; if (n >= 10) throw new HttpsError('resource-exhausted', 'Too many answers from this network today. Try again tomorrow.'); t.set(lim, { n: n + 1, day }); });
  await db.collection('evaluations').add({ ...c.rec, at: Date.now() });
  return { ok: true };
});

// =============== owner two-step sign-in ===============
// The owner's account needs a 6-digit code (by email, or by text to the owner's mobile) the first time it signs in on a
// device. twofa/{uid}: { ok: <auth_time of the verified sign-in>, hash, exp, tries, sentAt, day, count, devices: [{ h, exp, at }] }
// firestore.rules only give owner powers when twofa/{uid}.ok matches the sign-in's auth_time, so a stolen password alone isn't enough.
// "Remember this device" keeps a random token on that device (only its hash is stored) for 30 days.
const twoRef = uid => db.doc(`twofa/${uid}`);
const authTime = req => Number(req.auth && req.auth.token && req.auth.token.auth_time) || 0;
async function ownerNeedsTwo(req) {
  const me = await adminOf(req); if (!me) throw new HttpsError('permission-denied', 'Sign in first.');
  return { me, owner: roleOf(me) === 'owner' };
}
async function twoOk(req) { const s = await twoRef(req.auth.uid).get(); return s.exists && s.data().ok === authTime(req) && authTime(req) > 0; }
export const twoFaStatus = onCall(async req => {
  const { me, owner } = await ownerNeedsTwo(req); if (!owner) return { ok: true };
  const ref = twoRef(me.uid), snap = await ref.get(), t = snap.exists ? snap.data() : {}, now = Date.now(), at = authTime(req);
  if (at && t.ok === at) return { ok: true };
  const dev = String(req.data && req.data.device || '');
  if (dev && (t.devices || []).some(d => d.h === sha(dev) && d.exp > now)) { await ref.set({ ok: at, okAt: now }, { merge: true }); return { ok: true, device: true }; }
  const info = await loadInfoOr(), phone = await ownerPhoneOf(info);
  return { ok: false, email: maskEmail(req.auth.token.email || me.email || ''), phone: phone ? maskPhone(phone) : '' };
});
export const twoFaSend = onCall({ secrets: NOTIFY_SECRETS }, async req => {
  const { me, owner } = await ownerNeedsTwo(req); if (!owner) throw new HttpsError('failed-precondition', 'Only the owner’s account uses a code.');
  const via = req.data && req.data.via === 'sms' ? 'sms' : 'email', ref = twoRef(me.uid), snap = await ref.get(), o = snap.exists ? snap.data() : {}, now = Date.now();
  if (o.sentAt && now - o.sentAt < 45e3) throw new HttpsError('resource-exhausted', 'A code was just sent. Wait a few seconds before asking for another.');
  const day = new Date(now + 8 * 3600e3).toISOString().slice(0, 10), sentToday = o.day === day ? o.count || 0 : 0;
  if (sentToday >= 8) throw new HttpsError('resource-exhausted', 'Too many codes today. Try again tomorrow.');
  const info = await loadInfoOr(), shopName = (info.shop && info.shop.name) || 'REAL Barbers', code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
  let sent = false, to = '';
  if (via === 'sms') {
    const phone = await ownerPhoneOf(info);
    if (!phone) throw new HttpsError('failed-precondition', 'No owner mobile number yet. Use email, then add it in Shop setup → Shop details.');
    sent = await sendSms({ apiKey: SEMAPHORE_API_KEY.value(), sender: SMS_SENDER_NAME.value() }, phone, `${shopName} dashboard code: ${code}. It expires in 10 minutes. Don't share it with anyone.`); to = maskPhone(phone);
  } else {
    const email = req.auth.token.email || me.email || '';
    sent = await sendEmail({ user: SHOP_EMAIL.value(), pass: GMAIL_APP_PASSWORD.value(), fromName: shopName }, email, {
      subject: `${shopName} dashboard code: ${code}`,
      text: `Your sign-in code is ${code}. It expires in 10 minutes.\n\nIf you didn't just sign in to the dashboard, change your password now.`,
      html: `<p>Your sign-in code is</p><p style="font:700 28px/1.2 monospace;letter-spacing:4px">${code}</p><p>It expires in 10 minutes.</p><p style="color:#666">If you didn’t just sign in to the dashboard, change your password now.</p>` }); to = maskEmail(email);
  }
  if (!sent) throw new HttpsError('unavailable', via === 'sms' ? 'Couldn’t send the text. Try email instead.' : 'Couldn’t send the email. Try a text instead.');
  await ref.set({ hash: sha(code + me.uid), exp: now + 10 * 60e3, tries: 0, sentAt: now, day, count: sentToday + 1 }, { merge: true });
  return { ok: true, to };
});
export const twoFaVerify = onCall(async req => {
  const { me, owner } = await ownerNeedsTwo(req); if (!owner) return { ok: true };
  const code = String(req.data && req.data.code || '').replace(/\D/g, ''), ref = twoRef(me.uid), snap = await ref.get(), o = snap.exists ? snap.data() : {}, now = Date.now();
  if (code.length !== 6) throw new HttpsError('invalid-argument', 'Enter the 6-digit code.');
  // counted in a transaction, so guesses sent all at once still count one by one against the 5 tries
  const verdict = await db.runTransaction(async tx => {
    const t = (await tx.get(ref)).data() || {};
    if (!t.hash || t.exp < now) return 'expired';
    if ((t.tries || 0) >= 5) return 'locked';
    if (!crypto.timingSafeEqual(Buffer.from(sha(code + me.uid), 'hex'), Buffer.from(t.hash, 'hex'))) { tx.update(ref, { tries: (t.tries || 0) + 1 }); return 'wrong'; }
    tx.update(ref, { hash: FieldValue.delete(), exp: 0, tries: 0 }); // one use only
    return 'ok';
  });
  if (verdict === 'expired') throw new HttpsError('deadline-exceeded', 'That code has expired. Ask for a new one.');
  if (verdict === 'locked') throw new HttpsError('resource-exhausted', 'Too many wrong tries. Ask for a new code.');
  if (verdict === 'wrong') {
    await logActivity(me, 'login', 'Wrong two-step code');
    throw new HttpsError('permission-denied', 'That code isn’t right. Check it and try again.');
  }
  const upd = { ok: authTime(req), okAt: now, hash: FieldValue.delete(), exp: 0, tries: 0 };
  let device = '';
  if (req.data && req.data.remember) { device = newToken() + newToken(); upd.devices = [...(o.devices || []).filter(d => d.exp > now).slice(-4), { h: sha(device), exp: now + 30 * 864e5, at: now }]; }
  await ref.set(upd, { merge: true });
  await logActivity(me, 'login', `Two-step sign-in passed${device ? ' · device remembered for 30 days' : ''}`);
  return { ok: true, device };
});
export const twoFaForget = onCall(async req => {
  const { me, owner } = await ownerNeedsTwo(req); if (!owner || !(await twoOk(req))) throw new HttpsError('permission-denied', 'Only the owner can do this.');
  await twoRef(me.uid).set({ devices: [] }, { merge: true });
  await logActivity(me, 'login', 'Signed out every remembered device (two-step)');
  return { ok: true };
});

// =============== time clock ===============
// The front desk or owner phone shows a QR (Time clock kiosk → Scan QR) that opens clock.html?s=<code>. A signed-in staff member taps
// "Time in" / "Time out"; the server stamps Philippine time, works out lateness (9:01 is late) and the fine.
// timeclock/{date}_{staffId}: { date, staffId, in, inHM, out, outHM, start, lateMin, fine, rate, away }
const distM = (a, b) => { const R = 6371e3, r = x => x * Math.PI / 180, dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng); const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2; return Math.round(2 * R * Math.asin(Math.sqrt(h))); };
export const clockPunch = onCall(async req => {
  const me = await adminOf(req); if (!me || !me.staffId) throw new HttpsError('permission-denied', 'This sign-in isn’t linked to a staff member. Ask the owner.');
  const d = req.data || {}, key = (await db.doc('private/clock').get()).data() || {};
  if (d.s) { const v = screenCheck(key.key, d.s); if (v !== 'ok') throw new HttpsError('permission-denied', v === 'old' ? 'That code ran out. Scan the QR on the front desk phone again.' : 'This QR code isn’t the shop’s. Scan the one on the front desk phone.'); }
  else throw new HttpsError('permission-denied', d.k ? 'The printed time clock QR doesn’t work any more. Scan the QR on the front desk phone.' : 'Scan the time clock QR on the front desk phone.');
  return punch(me, me.staffId, d, false);
});
// The front desk or owner phone can show a QR that changes every 30 seconds (Time clock kiosk → Scan mode),
// so a photo of it stops working after a few minutes. Each code is <window>.<signature made with the clock key>.
const SCREEN_MS = 30e3, SCREEN_LIFE = 10; // a code works for about 5 minutes, enough to sign in after scanning
const screenSig = (key, w) => crypto.createHmac('sha256', String(key)).update('screen:' + w).digest('hex').slice(0, 20);
function screenCheck(key, s) {
  const m = /^(\d{1,12})\.([a-f0-9]{20})$/.exec(String(s || '')); if (!key || !m) return 'bad';
  const w = +m[1], now = Math.floor(Date.now() / SCREEN_MS); if (w > now + 1) return 'bad';
  if (!tokenMatches(m[2], screenSig(key, w))) return 'bad';
  return now - w > SCREEN_LIFE ? 'old' : 'ok';
}
export const clockScreen = onCall(async req => {
  if (!(await isFront(req))) throw new HttpsError('permission-denied', 'Only the front desk or owner sign-in can show the time clock code.');
  const ref = db.doc('private/clock'); let key = ((await ref.get()).data() || {}).key;
  if (!key) { key = newToken(); await ref.set({ key, at: Date.now() }, { merge: true }); }
  const now = Date.now(), w = Math.floor(now / SCREEN_MS);
  return { s: `${w}.${screenSig(key, w)}`, next: (w + 1) * SCREEN_MS - now };
});
// Time in / out for one staff member (their phone with the shop QR, or the shop's kiosk with their PIN)
async function punch(actor, staffId, d, kiosk) {
  const st = await db.doc(`staff/${staffId}`).get(); if (!st.exists) throw new HttpsError('not-found', 'Staff member not found.');
  const b = st.data(), info = await loadInfo(), pol = policyOf(info), now = Date.now(), { date, time } = phNow(now);
  const ref = db.doc(`timeclock/${date}_${staffId}`), cur = (await ref.get()).data();
  const shop = info.shop || {}, here = !kiosk && Number.isFinite(+d.lat) && Number.isFinite(+d.lng) ? { lat: +d.lat, lng: +d.lng } : null;
  const dist = here && Number.isFinite(+shop.lat) && Number.isFinite(+shop.lng) && shop.lat !== '' ? distM(here, { lat: +shop.lat, lng: +shop.lng }) : null;
  const away = dist != null && dist > 300, via = kiosk ? { via: 'kiosk' } : {}, who = kiosk ? ' at the kiosk' : '';
  if (d.peek) return { name: b.name, state: !cur ? 'out' : cur.out ? 'done' : 'in', rec: cur || null, start: shiftStartOf(b, pol, date) };
  if (!cur) {
    // on a day off (no shift that day) nobody is late
    const onShift = !!shiftOf(b, date, info), start = shiftStartOf(b, pol, date), rate = lateRateOf(b), L = onShift ? lateFine(time, start, rate) : { mins: 0, fine: 0 };
    const rec = { date, staffId, in: now, ...(onShift ? {} : { dayOff: true }), inHM: time, start, lateMin: L.mins, fine: L.fine, rate, ...via, ...(dist != null ? { inDist: dist } : {}), ...(away ? { away: true } : {}) };
    await ref.set(rec);
    await logActivity(actor, 'clock', `${b.name} timed in at ${time}${who}${L.mins ? ` (${L.mins} min late, −₱${L.fine})` : ''}${away ? ` · ${dist} m from the shop` : ''}`);
    return { action: 'in', name: b.name, rec };
  }
  if (cur.out) throw new HttpsError('failed-precondition', `${kiosk ? b.name + ' already' : 'You already'} timed out at ${cur.outHM}. Ask the owner if this is wrong.`);
  if (now - cur.in < 2 * 60e3) throw new HttpsError('failed-precondition', `${kiosk ? b.name : 'You'} timed in at ${cur.inHM}. ${kiosk ? 'Time out' : 'Scan again'} when ${kiosk ? 'leaving' : 'you leave'}.`);
  const upd = { out: now, outHM: time, ...(kiosk ? { viaOut: 'kiosk' } : {}), ...(dist != null ? { outDist: dist } : {}), ...(away ? { awayOut: true } : {}) };
  await ref.update(upd);
  await logActivity(actor, 'clock', `${b.name} timed out at ${time}${who}${away ? ` · ${dist} m from the shop` : ''}`);
  return { action: 'out', name: b.name, rec: { ...cur, ...upd } };
}
// The shop's tablet as a time clock: the front desk or owner is signed in; each person types their own 4-digit PIN.
export const kioskPunch = onCall(async req => {
  if (!(await isFront(req))) throw new HttpsError('permission-denied', 'Open the kiosk from the front desk or owner sign-in.');
  const actor = await adminOf(req), d = req.data || {}, staffId = String(d.staffId || ''), pin = String(d.pin || '');
  if (!staffId || staffId.includes('/')) throw new HttpsError('invalid-argument', 'Tap your name first.');
  const pref = db.doc(`clockPins/${staffId}`), p = (await pref.get()).data();
  if (!p || !p.hash) throw new HttpsError('failed-precondition', 'No time clock PIN yet. Set one in My day, or ask the owner.');
  const now = Date.now(); if ((p.lockUntil || 0) > now) throw new HttpsError('resource-exhausted', `Too many wrong tries. Try again in ${Math.ceil((p.lockUntil - now) / 60000)} min.`);
  if (!/^\d{4}$/.test(pin) || !tokenMatches(pinHash(pin, p.salt), p.hash)) {
    const fails = (p.fails || 0) + 1; await pref.update({ fails: fails >= 5 ? 0 : fails, lockUntil: fails >= 5 ? now + 10 * 60e3 : 0 });
    throw new HttpsError('permission-denied', fails >= 5 ? 'Too many wrong tries. Locked for 10 minutes.' : 'Wrong PIN.');
  }
  if (p.fails) await pref.update({ fails: 0 });
  return punch(actor, staffId, d, true);
});
// Per-person access: extra pages and abilities on top of the role, saved on their admins/ record (the security rules read it)
export const setAccess = onCall(async req => {
  const me = await bossOf(req); if (!me) throw new HttpsError('permission-denied', 'Only the owner can change access.');
  const d = req.data || {}, staffId = String(d.staffId || ''); if (!staffId || staffId.includes('/')) throw new HttpsError('invalid-argument', 'Who?');
  const st = await db.doc(`staff/${staffId}`).get(), b = st.exists ? st.data() : null;
  if (!b || !b.login || !b.login.uid) throw new HttpsError('failed-precondition', 'Give them a sign-in first.');
  if (b.login.role !== 'desk') throw new HttpsError('failed-precondition', 'Extra access is for receptionist sign-ins. Change their access to Receptionist first.');
  const { perms, discMax } = cleanPerms(d.perms, d.discMax);
  await db.doc(`admins/${b.login.uid}`).update({ perms, discMax });
  await st.ref.update({ 'login.perms': perms, 'login.discMax': discMax });
  await logActivity(me, 'login', `Set ${b.name}'s extra access: ${perms.length ? perms.map(k => PERMS[k]).join(', ') : 'none'}${discMax != null ? `; discounts up to ${discMax}%` : ''}`);
  return { ok: true, perms, discMax };
});
// A staff member sets their own time clock PIN (My day); the owner can set anyone's (Staff → Edit)
export const setClockPin = onCall(async req => {
  const me = await adminOf(req); if (!me) throw new HttpsError('permission-denied', 'Sign in first.');
  const d = req.data || {}, pin = String(d.pin || ''), staffId = String(d.staffId || me.staffId || '');
  if (!staffId || staffId.includes('/')) throw new HttpsError('invalid-argument', 'This sign-in isn’t linked to a staff member.');
  if (staffId !== me.staffId && !(await bossOf(req))) throw new HttpsError('permission-denied', 'Only the owner can set someone else’s PIN.');
  if (!/^\d{4}$/.test(pin)) throw new HttpsError('invalid-argument', 'The PIN is 4 digits.');
  if (/^(\d)\1{3}$/.test(pin) || ['1234', '4321', '0123'].includes(pin)) throw new HttpsError('invalid-argument', 'Pick a PIN that’s harder to guess.');
  const salt = crypto.randomBytes(16).toString('hex');
  await db.doc(`clockPins/${staffId}`).set({ hash: pinHash(pin, salt), salt, fails: 0, lockUntil: 0, at: Date.now() });
  await db.doc(`staff/${staffId}`).update({ clockPin: true });
  const st = await db.doc(`staff/${staffId}`).get();
  await logActivity(me, 'clock', `${staffId === me.staffId ? 'Set their own' : `Set ${(st.data() || {}).name || 'a staff member'}'s`} time clock PIN`);
  return { ok: true };
});

// =============== scheduled backups (Google Cloud Storage) ===============
// Every night at 3 AM, a full copy of the database goes to the bucket in BACKUP_BUCKET (gs://…), one folder per day.
// Set up once: create the bucket, give the Functions service account "Cloud Datastore Import Export Admin" and
// "Storage Admin" on it, and set BACKUP_BUCKET. Keep 30 days with a bucket lifecycle rule. docs/GO-LIVE.md has the steps,
// including a practice restore into a test project.
const BACKUP_BUCKET = defineString('BACKUP_BUCKET', { default: '', description: 'gs:// bucket for nightly database backups (blank = off)' });
export const nightlyBackup = onSchedule({ schedule: '0 3 * * *', timeZone: 'Asia/Manila' }, async () => {
  const bucket = BACKUP_BUCKET.value(); if (!bucket) return;
  const { v1 } = await import('@google-cloud/firestore');
  const client = new v1.FirestoreAdminClient(), project = process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT;
  const [op] = await client.exportDocuments({ name: client.databasePath(project, '(default)'), outputUriPrefix: `${bucket.replace(/\/+$/, '')}/${phNow().date}`, collectionIds: [] });
  logger.info('Backup started', op.name);
});
// =============== texts to staff (Dashboard → Staff → Team → Texts to staff) ===============
// Off until the owner turns each one on (info.policy.staffTexts); a staff member can be left out (staff.textMe false).
// =============== password reset for dashboard sign-ins (the shop's own branded email) ===============
// Firebase's built-in reset email can't be restyled, so the server makes the one-time reset code itself and sends
// it from the shop's Gmail, linking to the dashboard's own "set a new password" page (reset.html).
// The answer is the same whether or not the address has a sign-in, so nobody can use it to find staff emails.
// fallback:true tells the page to use Firebase's plain email instead (Gmail not set up yet, or it failed).
export const sendPasswordReset = onCall({ secrets: [GMAIL_APP_PASSWORD] }, async req => {
  await limit(req, 'pwreset', 10, 60);
  const email = String((req.data && req.data.email) || '').trim().toLowerCase();
  if (!validEmail(email)) throw new HttpsError('invalid-argument', 'Check the email address.');
  // the same address: at most one email a minute and 5 a day
  const meter = db.doc(`meters/pwreset_${sha(email).slice(0, 32)}`), now = Date.now(), day = phNow().date;
  const gate = await db.runTransaction(async t => {
    const s = await t.get(meter), d = s.exists ? s.data() : {}, n = d.day === day ? d.n || 0 : 0;
    if (d.last && now - d.last < 60e3) return 'wait';
    if (n >= 5) return 'max';
    t.set(meter, { last: now, n: n + 1, day }); return 'ok';
  });
  if (gate === 'wait') throw new HttpsError('resource-exhausted', 'A link was just sent. Wait a minute before sending another.');
  if (gate === 'max') throw new HttpsError('resource-exhausted', 'Too many reset emails for this address today. Try again tomorrow, or ask the owner.');
  const pass = GMAIL_APP_PASSWORD.value();
  if (!pass || pass === 'none') return { ok: true, fallback: true };
  let user; try { user = await getAuth().getUserByEmail(email); } catch (_) { return { ok: true }; }
  try {
    const raw = await getAuth().generatePasswordResetLink(email), code = new URL(raw).searchParams.get('oobCode');
    if (!code) return { ok: true, fallback: true };
    // the shop's details may not be saved yet (first sign-in), so fall back to the plain name
    const info = await loadInfoOr(), link = `${site()}/${DASH_DIR}/reset.html?code=${encodeURIComponent(code)}`;
    const sent = await sendEmail({ user: SHOP_EMAIL.value(), pass, fromName: (info.shop && info.shop.name) || 'Barbershop' }, email,
      resetEmail({ name: user.displayName || '', email, link, site: site(), info }));
    return sent ? { ok: true } : { ok: true, fallback: true };
  } catch (e) { logger.warn('password reset email failed', e.message); return { ok: true, fallback: true }; }
});

// =============== phone notifications in the customer app (clientPush/) ===============
// A client turns them on from their booking page; the phone's push address is saved against their mobile number, so
// every later booking on that number reaches the same phone. Only this server reads clientPush/.
const pushKey = t => String(t).replace(/[/\s]/g, '_').slice(0, 400);
export const clientPush = onCall(async req => {
  await limit(req, 'cpush', 20, 60);
  const { id, a } = await bookingFromToken({ id: req.data && req.data.id, token: req.data && req.data.t });
  const phone = normalizePhone(a.phone || ''); if (!phone) throw new HttpsError('failed-precondition', 'This booking has no mobile number.');
  const tok = String(req.data.push || '').slice(0, 4096); if (tok.length < 20) throw new HttpsError('invalid-argument', 'This phone didn’t give a push address. Try again.');
  const ref = db.doc(`clientPush/${pushKey(tok)}`);
  if (req.data.off) { await ref.delete().catch(() => {}); return { ok: true, on: false }; }
  await ref.set({ token: tok, phone, bookingId: id, at: Date.now() }, { merge: true });
  return { ok: true, on: true };
});
// body: the same words as the text message, without the "REAL Barbers:" in front (the notification shows the name)
async function pushClient(phone, body, link, tag, info) {
  const num = normalizePhone(phone || ''); if (!num || !body) return 0;
  const snap = await db.collection('clientPush').where('phone', '==', num).limit(10).get(); if (snap.empty) return 0;
  const docs = snap.docs, title = (info && info.shop && info.shop.name) || 'REAL Barbers', text = String(body).replace(/^[^:]{1,40}:\s*/, '');
  try {
    const r = await getMessaging().sendEachForMulticast({ tokens: docs.map(d => d.data().token), webpush: { notification: { title, body: text, icon: `${site()}/assets/icons/app-192.png` }, fcmOptions: { link } }, data: { link, tag: String(tag || '').slice(0, 60) } });
    await Promise.all(r.responses.map((x, i) => !x.success && /registration-token-not-registered|invalid-argument|invalid-registration-token/.test((x.error && x.error.code) || '') ? docs[i].ref.delete().catch(() => {}) : null));
    return r.successCount;
  } catch (e) { logger.warn('client push failed', e.message); return 0; }
}
// Walk-in queue (QR): when someone leaves the queue, the person now first in line gets "You're next".
export const pushQueueNext = onDocumentWritten({ document: 'appointments/{id}' }, async event => {
  const b = event.data.before.exists ? event.data.before.data() : null, a = event.data.after.exists ? event.data.after.data() : null;
  const x = a || b; if (!x || x.source !== 'walk-in' || !b || b.status !== 'waiting' || (a && a.status === 'waiting')) return;
  const q = await db.collection('appointments').where('date', '==', x.date).where('source', '==', 'walk-in').where('status', '==', 'waiting').get();
  const next = q.docs.sort((m, n) => (m.data().queueNo || 0) - (n.data().queueNo || 0))[0]; if (!next || next.data().nextPushed) return;
  const n = next.data(), info = await loadInfo();
  if (await pushClient(n.phone, `You're next, ${String(n.name || '').split(' ')[0] || 'there'}. Please head back to the shop.`, bookingLink(next.id, n.token), `next-${next.id}`, info)) await next.ref.update({ nextPushed: true }).catch(() => {});
});

// Staff app: barbers who turned on notifications get their own news (free, unlike the texts below)
async function pushStaff(staffId, title, body, link = 'me') {
  if (!staffId) return 0;
  const snap = await db.collection('pushTokens').where('staffId', '==', staffId).get(); if (snap.empty) return 0;
  const docs = snap.docs.filter(d => d.data().token), url = `/${DASH_DIR}/#${link}`; if (!docs.length) return 0;
  try {
    const r = await getMessaging().sendEachForMulticast({ tokens: docs.map(d => d.data().token), webpush: { notification: { title, body, icon: '/assets/icons/staff-192.png' }, fcmOptions: { link: url } }, data: { link: url, tag: title.slice(0, 40) } });
    await Promise.all(r.responses.map((x, i) => !x.success && /registration-token-not-registered|invalid-argument|invalid-registration-token/.test((x.error && x.error.code) || '') ? docs[i].ref.delete().catch(() => {}) : null));
    return r.successCount;
  } catch (e) { logger.warn('staff push failed', e.message); return 0; }
}
async function textStaffMember(info, staffId, message) {
  if (!staffId) return false;
  const snap = await db.doc(`staff/${staffId}`).get(); const b = snap.exists ? snap.data() : null;
  const num = b && b.active !== false && b.textMe !== false && normalizePhone(b.phone || ''); if (!num) return false;
  return sendSms({ apiKey: SEMAPHORE_API_KEY.value(), sender: SMS_SENDER_NAME.value() }, num, `${(info.shop && info.shop.name) || 'REAL Barbers'}: ${message}`);
}
const ST = info => ({ booking: false, schedule: false, payslip: false, ...((info.policy || {}).staffTexts || {}) });
export const textStaffBookings = onDocumentWritten({ document: 'appointments/{id}', secrets: NOTIFY_SECRETS }, async event => {
  const b = event.data.before.exists ? event.data.before.data() : null, a = event.data.after.exists ? event.data.after.data() : null;
  if (!a || a.source === 'walk-in' || a.source === 'setmore' || !a.barberId || !a.date || a.date < phNow().date) return; // Setmore already tells its own bookings
  const info = await loadInfo(), sms = ST(info).booking;
  const tell = async (id, title, msg) => { await pushStaff(id, title, msg, 'me'); if (sms) await textStaffMember(info, id, `${title}: ${msg}`); };
  const live = x => x && ['booked', 'waiting'].includes(x.status), when = `${fmtDatePH(a.date)} ${fmt12(a.time)}`, what = `${a.name || 'a client'}${a.serviceIds ? ', ' + servicesById(info, a.serviceIds).map(s => s && s.name).filter(Boolean).join(' + ') : ''}`;
  if (live(a) && (!live(b) || b.barberId !== a.barberId)) await tell(a.barberId, 'New booking for you', `${when} with ${what}.`);
  else if (live(a) && live(b) && b.barberId === a.barberId && (b.date !== a.date || b.time !== a.time)) await tell(a.barberId, 'Booking moved', `${what} is now ${when}.`);
  else if (b && live(b) && a.status === 'cancelled' && b.barberId === a.barberId) await tell(a.barberId, 'Booking cancelled', `${what} on ${when}.`);
  if (live(b) && live(a) && b.barberId && b.barberId !== a.barberId) await tell(b.barberId, 'Booking moved to another barber', `${b.name || 'A booking'} on ${fmtDatePH(b.date)} ${fmt12(b.time)}.`);
});
export const textStaffSchedule = onDocumentWritten({ document: 'shiftChanges/{id}', secrets: NOTIFY_SECRETS }, async event => {
  const b = event.data.before.exists ? event.data.before.data() : null, a = event.data.after.exists ? event.data.after.data() : null;
  if (!a || !b || b.status !== 'requested' || !['approved', 'declined'].includes(a.status)) return;
  const info = await loadInfo(), msg = `Your schedule change for ${fmtDatePH(a.date)} was ${a.status}.`;
  await pushStaff(a.staffId, `Schedule change ${a.status}`, msg, 'me');
  if (ST(info).schedule) await textStaffMember(info, a.staffId, msg);
});
export const textStaffPayslip = onDocumentCreated({ document: 'payslips/{id}', secrets: NOTIFY_SECRETS }, async event => {
  const s = event.data && event.data.data(); if (!s || s.draft) return;
  const info = await loadInfo(), net = `P${Math.round(s.net || 0).toLocaleString('en-PH')} net${s.method ? ` by ${s.method}` : ''}`;
  await pushStaff(s.staffId, 'Your payslip is ready', `${net}. Tap to see it in My pay.`, 'me');
  if (ST(info).payslip) await textStaffMember(info, s.staffId, `Your payslip is ready: ${net}. See it in My pay on the dashboard.`);
});
const fmt12 = t => { const [h, m] = String(t || '0:0').split(':').map(Number); return `${h % 12 || 12}:${String(m || 0).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };

// =============== nightly email summary to the owner (Shop setup → Access & security) ===============
export const nightlySummary = onSchedule({ schedule: '30 21 * * *', timeZone: 'Asia/Manila', secrets: NOTIFY_SECRETS }, async () => {
  const info = await loadInfo(); if (!(info.policy || {}).nightEmail) return;
  const to = (info.shop && info.shop.ownerEmail) || SHOP_EMAIL.value(); if (!to) return;
  const d = phNow().date, P = n => 'P' + Math.round(n || 0).toLocaleString('en-PH');
  const [sales, appts, exps] = await Promise.all(['sales', 'appointments', 'expenses'].map(c => db.collection(c).where('date', '==', d).get()));
  const S = sales.docs.map(x => x.data()).filter(x => !x.voided), A = appts.docs.map(x => x.data()), E = exps.docs.map(x => x.data());
  const tot = S.reduce((t, x) => t + (x.total || 0) - (x.tip || 0), 0), tips = S.reduce((t, x) => t + (x.tip || 0), 0), byM = {};
  S.forEach(x => { const m = x.method || 'Cash'; byM[m] = (byM[m] || 0) + (x.total || 0); });
  const lines = [`Sales: ${P(tot)} from ${S.length} client${S.length === 1 ? '' : 's'}${Object.keys(byM).length ? ' (' + Object.entries(byM).map(([m, v]) => `${m} ${P(v)}`).join(', ') + ')' : ''}`, `Tips: ${P(tips)}`, `No-shows: ${A.filter(a => a.status === 'noshow').length} · Cancelled: ${A.filter(a => a.status === 'cancelled').length}`, `Expenses today: ${P(E.reduce((t, e) => t + (e.amount || 0), 0))}`, `Tomorrow: ${(await db.collection('appointments').where('date', '==', addDays(d, 1)).get()).docs.filter(x => ['booked', 'pending_payment'].includes(x.data().status)).length} bookings`];
  const name = (info.shop && info.shop.name) || 'REAL Barbers';
  await sendEmail({ user: SHOP_EMAIL.value(), pass: GMAIL_APP_PASSWORD.value(), fromName: name }, to, { subject: `${name} · ${fmtDatePH(d)}: ${P(tot)} from ${S.length} clients`, text: `${name} — ${fmtDatePH(d)}\n\n${lines.join('\n')}\n\nOpen the dashboard: ${site()}/r3al-hq-7m2k/#overview`, html: `<h2 style="font-family:sans-serif">${name} · ${fmtDatePH(d)}</h2><ul style="font-family:sans-serif;font-size:15px;line-height:1.6">${lines.map(l => `<li>${l.replace(/[<>&]/g, '')}</li>`).join('')}</ul><p style="font-family:sans-serif"><a href="${site()}/r3al-hq-7m2k/#overview">Open the dashboard</a></p>` });
});
// =============== text a group of clients (Dashboard → Clients → Text a group, owner) ===============
// One message to many clients; {name} becomes each first name. Skips clients who turned off reminder texts and
// duplicate numbers; at most 300 per send so a mistake can't empty the credits.
export const textGroup = onCall({ secrets: NOTIFY_SECRETS }, async req => {
  const me = await bossOf(req); if (!me) throw new HttpsError('permission-denied', 'Only the owner can text a group.');
  const ids = [...new Set((req.data && req.data.customerIds) || [])].slice(0, 300).map(String), msg = String(req.data && req.data.message || '').trim().slice(0, 480);
  if (!ids.length || msg.length < 10) throw new HttpsError('invalid-argument', 'Pick who to text and write the message.');
  const smsCfg = { apiKey: SEMAPHORE_API_KEY.value(), sender: SMS_SENDER_NAME.value() }, seen = new Set();
  let sent = 0, skipped = 0;
  for (const part of Array.from({ length: Math.ceil(ids.length / 50) }, (_, i) => ids.slice(i * 50, i * 50 + 50))) {
    const snaps = await db.getAll(...part.map(id => db.doc(`customers/${id}`)));
    for (const s of snaps) {
      const c = s.exists ? s.data() : null, num = c && (normalizePhone(c.phone) || '');
      if (!c || !num || c.noReminders || seen.has(num)) { skipped++; continue; } seen.add(num);
      const ok = await sendSms(smsCfg, num, msg.replace(/\{name\}/gi, String(c.name || '').split(' ')[0] || 'there'));
      ok ? sent++ : skipped++;
    }
  }
  await logActivity(me, 'visit', `Texted a group (${String(req.data.group || '').slice(0, 60)}): ${sent} sent, ${skipped} skipped`);
  return { sent, skipped };
});
// =============== text credits left (Semaphore) ===============
export const smsBalance = onCall({ secrets: [SEMAPHORE_API_KEY] }, async req => {
  const me = await adminOf(req); if (!me || roleOf(me) !== 'owner') throw new HttpsError('permission-denied', 'Only the owner can see this.');
  const key = SEMAPHORE_API_KEY.value(); if (!key || key === 'none') return { credits: null };
  try { const r = await fetch(`https://api.semaphore.co/api/v4/account?apikey=${encodeURIComponent(key)}`); if (!r.ok) return { credits: null }; const j = await r.json(); return { credits: Number(j.credit_balance ?? j.credits ?? 0) }; }
  catch (e) { logger.warn('smsBalance', e.message); return { credits: null }; }
});
// =============== end-of-day summary ===============
export const sendDaySummary = onCall({ secrets: NOTIFY_SECRETS }, async req => {
  const me = await adminOf(req); if (!me || roleOf(me) === 'staff') throw new HttpsError('permission-denied', 'Only the shop can do this.');
  const info = await loadInfo(), to = await ownerPhoneOf(info);
  if (!to) throw new HttpsError('failed-precondition', 'Add the owner’s mobile number in Shop setup → End-of-day summary.');
  const text = String(req.data && req.data.text || '').slice(0, 900);
  if (!text) throw new HttpsError('invalid-argument', 'Nothing to send.');
  const smsCfg = { apiKey: SEMAPHORE_API_KEY.value(), sender: SMS_SENDER_NAME.value() };
  const r = await sendSms(smsCfg, to, text);
  await logActivity(me, 'close', `Texted the day summary to the owner`);
  return { sms: r, to };
});

// =============== phone notifications (dashboard devices that turned them on: pushTokens/) ===============
// roles: who gets it ('owner', 'desk'). link: the dashboard page to open. Addresses that stopped working are removed.
async function sendPush(roles, title, body, link = '', tag = '') {
  const snap = await db.collection('pushTokens').where('role', 'in', roles).get(); if (snap.empty) return 0;
  const docs = snap.docs.filter(d => d.data().token), tokens = docs.map(d => d.data().token); if (!tokens.length) return 0;
  const base = `/${DASH_DIR}/`, url = base + (link ? '#' + link : '');
  try {
    const r = await getMessaging().sendEachForMulticast({ tokens, webpush: { notification: { title, body, icon: '/assets/logo-192.png' }, fcmOptions: { link: url } }, data: { link: url, tag: tag || title.slice(0, 40) } });
    await Promise.all(r.responses.map((x, i) => !x.success && /registration-token-not-registered|invalid-argument|invalid-registration-token/.test((x.error && x.error.code) || '') ? docs[i].ref.delete().catch(() => {}) : null));
    return r.successCount;
  } catch (e) { logger.warn('push failed', e.message); return 0; }
}
const DASH_DIR = 'r3al-hq-7m2k';
const pesoN = n => `₱${(Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-PH')}`;
// new online booking (paid), a GCash screenshot to check, a walk-in who joined with the QR
export const pushBookings = onDocumentWritten({ document: 'appointments/{id}' }, async event => {
  const b = event.data.before.exists ? event.data.before.data() : null, a = event.data.after.exists ? event.data.after.data() : null;
  if (!a || a.groupOf) return;
  const when = a.source === 'walk-in' ? 'today' : `${fmtDatePH(a.date)} ${a.time || ''}`.trim();
  if (a.source === 'online' && a.status === 'booked' && (!b || b.status !== 'booked') && !(a.proof && a.proof.status === 'approved'))
    return sendPush(['owner', 'desk'], 'New online booking', `${a.name || 'A client'} · ${when}`, 'schedule', 'bk-' + event.params.id);
  if (a.proof && a.proof.status === 'review' && (!b || !b.proof || b.proof.status !== 'review'))
    return sendPush(['owner', 'desk'], 'GCash screenshot to check', `${a.name || 'A client'} · ${when}`, 'schedule', 'pf-' + event.params.id);
  if (!b && a.source === 'walk-in' && a.fromQr) return sendPush(['owner', 'desk'], `Walk-in joined the queue${a.queueNo ? ' · #' + a.queueNo : ''}`, a.name || 'Walk-in', 'schedule', 'wq-' + event.params.id);
});
export const pushRequests = onDocumentCreated({ document: 'expenseRequests/{id}' }, async event => {
  const r = event.data && event.data.data(); if (!r || r.status !== 'requested') return;
  return sendPush(['owner'], `${r.byName || 'A staff member'} asks for ${pesoN(r.amount)}`, String(r.desc || '').slice(0, 120), 'money', 'rq-' + event.params.id);
});
export const pushShiftChanges = onDocumentCreated({ document: 'shiftChanges/{id}' }, async event => {
  const c = event.data && event.data.data(); if (!c || c.status !== 'requested') return;
  return sendPush(['owner'], `${c.byName || 'A staff member'} asks for a schedule change`, `${c.type === 'extra' ? 'Extra day' : c.type === 'swap' ? 'Day swap' : 'Covered by a colleague'} on ${fmtDatePH(c.date)}`, 'team', 'sc-' + event.params.id);
});
export const pushLowStock = onDocumentWritten({ document: 'inventory/{id}' }, async event => {
  const b = event.data.before.exists ? event.data.before.data() : null, a = event.data.after.exists ? event.data.after.data() : null;
  if (!a || !b || !((b.stock || 0) > (a.reorder || 0)) || !((a.stock || 0) <= (a.reorder || 0))) return; // only the moment it crosses the line
  return sendPush(['owner'], `${a.name} is ${(a.stock || 0) <= 0 ? 'out of stock' : 'running low'}`, `${a.stock || 0} ${a.unit || 'left'} · tap to order from the supplier`, 'stock', 'ls-' + event.params.id);
});
const fmtDatePH = d => { try { return new Date(`${d}T00:00:00Z`).toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }); } catch (_) { return d || ''; } };
