// Pure booking logic shared by the Cloud Functions.
// No Firebase imports here, so everything can be unit-tested with plain Node (see ../test).
import crypto from 'node:crypto';

export const TZ = '+08:00'; // Philippine time, no daylight saving
export const DEFAULT_POLICY = {
  deposit: 200,          // pesos, paid online to confirm a booking
  holdMinutes: 15,       // how long a slot is held while the customer pays
  rescheduleHours: 48,   // customers can reschedule up to this many hours before
  lateMinutes: 20,       // junior barbers (no down payment): this late = the slot can go to a walk-in; fit in later
  lateMinutesDeposit: 20, // senior barbers (down payment): over this late = deposit kept and the full price is owed
  cancelHours: 48,       // cancel at least this long before to get the down payment back; later = kept, split barber/shop
  cancelCutoffHours: 48, // closer than this, clients can't cancel online: they call the shop (same as the refund rule)
  leadMinutes: 60,       // earliest booking is this far from now
  bookAheadDays: 60,     // how far ahead customers can book (owner, Nov 2026)
  birthdayDays: 0,       // birthday promo: 0 = on the birthday itself only
  juniorStopMins: 120,   // junior barbers take bookings until 2 hours before their shift ends
  step: 60,              // bookings start on the hour; also the slot grid in minutes
  maxReschedules: 2,
  onlineBooking: true,   // the shop can switch online booking off in Shop setup
  rebookDays: 28,        // days after a visit to send a "time for a trim" text (0 = off)
  receiptTexts: true,    // text the client a short receipt after checkout (the full one goes by email)
  lastBooking: '19:00',  // latest start time for online bookings ('' = until the service would end at closing)
  clockStart: '09:00',   // staff time in by this; 9:01 is late (see lateFine)
  googleDailyMax: 30     // live Google reviews: website visits a day that may ask Google (free allowance is 1,000 a month)
};

export const pad = n => String(n).padStart(2, '0');
export const toMin = t => { const [h, m] = String(t).split(':').map(Number); return h * 60 + (m || 0); };
export const fromMin = m => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
export const startMs = (date, time) => Date.parse(`${date}T${time}:00${TZ}`);
export const addDays = (date, n) => { const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const dowOf = date => new Date(`${date}T00:00:00Z`).getUTCDay();
export function phNow(ms = Date.now()) {
  const d = new Date(ms + 8 * 3600e3);
  return { date: d.toISOString().slice(0, 10), min: d.getUTCHours() * 60 + d.getUTCMinutes(), time: d.toISOString().slice(11, 16) };
}
export const policyOf = info => ({ ...DEFAULT_POLICY, ...(info && info.policy || {}) });
export const slotId = (barberId, date, time) => `${barberId}_${date.replace(/-/g, '')}_${time.replace(':', '')}`;
// Grid slots a booking occupies. Start is snapped down and the end up to the grid, so a phone booking
// at 10:30 for 45 min blocks the 10:00 and 11:00 slots.
export function blockTimes(time, mins, step) {
  const s = Math.floor(toMin(time) / step) * step, e = Math.max(s + step, Math.ceil((toMin(time) + mins) / step) * step);
  return Array.from({ length: (e - s) / step }, (_, i) => fromMin(s + i * step));
}
export function isActiveSlot(slot, now) {
  if (!slot) return false;
  return slot.state === 'booked' || (slot.state === 'held' && (slot.holdUntil || 0) > now);
}
// holiday dates (info.specialHours) override the weekday's hours
export function hoursFor(info, date) {
  const sp = (info.specialHours || []).find(x => x.date === date), h = (info.hours || []).find(x => x.d === dowOf(date));
  return sp ? { ...(h || {}), ...sp, closed: !!sp.closed } : h;
}
// Staff shifts (same as public/assets/shared.js): staff.shifts = { 0: ['11:00', '20:00'], ... }, 0 = Sunday; no entry = day off.
export function shiftOf(b, date, info = {}) {
  const o = b.dates && Object.prototype.hasOwnProperty.call(b.dates, date) ? b.dates[date] : undefined;
  if (o !== undefined) return o && o[0] && o[1] ? { start: o[0], end: o[1] } : null;
  const d = dowOf(date);
  if (b.shifts && Object.keys(b.shifts).length) { const s = b.shifts[d]; return s && s[0] && s[1] ? { start: s[0], end: s[1] } : null; }
  if (!(b.days || []).includes(d)) return null;
  const h = hoursFor(info, date) || {}; return { start: b.shiftStart || h.open || '09:00', end: h.close || '20:00' };
}
export const isJunior = b => (b.role || 'barber') === 'barber' && (b.tiers || []).length > 0 && !(b.tiers || []).includes('deluxe');
export function lastStartFor(b, shift, mins, pol) { const end = toMin(shift.end); return isJunior(b) ? Math.min(end - mins, end - (pol.juniorStopMins ?? 120)) : end - mins; }
// Weekly extras (Staff → Edit → Weekly schedule): breaks = { 1: ['13:00', '14:00'] } (no online bookings overlap it),
// lastBook = { 1: '17:30' } (latest online start that weekday). Not applied on one-day changes (b.dates).
export function inShift(b, date, time, mins, info, pol) {
  const s = shiftOf(b, date, info); if (!s) return false;
  const m = toMin(time); if (m < toMin(s.start) || m > lastStartFor(b, s, mins, pol)) return false;
  if (b.dates && Object.prototype.hasOwnProperty.call(b.dates, date)) return true;
  const d = dowOf(date), br = (b.breaks || {})[d], lb = (b.lastBook || {})[d];
  if (lb && m > toMin(lb)) return false;
  if (br && br[0] && br[1] && m < toMin(br[1]) && m + mins > toMin(br[0])) return false;
  return true;
}
export const servicesById = (info, ids) => (ids || []).map(id => (info.services || []).find(s => s.id === id));

// Normalise a Philippine mobile number to 09XXXXXXXXX, or return '' if it isn't one.
export function normalizePhone(p) {
  let d = String(p || '').replace(/\D/g, '');
  if (d.startsWith('63')) d = '0' + d.slice(2);
  if (d.length === 10 && d.startsWith('9')) d = '0' + d;
  return /^09\d{9}$/.test(d) ? d : '';
}
export const validEmail = e => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(e || '').trim());

// Barbers who can do every selected service, work that day and (if asked) match the chosen barber.
export const canServe = (b, services) => services.every(s => (b.groups || ['him']).includes(s.group || 'him') && (!s.tier || !(b.tiers || []).length || b.tiers.includes(s.tier)));
// Men's bookings: exactly one haircut (Deluxe or Regular), plus add-ons not already inside a promo.
export function comboError(info, services) {
  const g = (services[0] || {}).group || 'him';
  if (!(info.services || []).some(s => (s.group || 'him') === g && s.kind === 'base' && s.active !== false)) return '';
  const bases = services.filter(s => s.kind === 'base');
  if (bases.length !== 1) return bases.length ? 'Pick only one haircut: Deluxe or Regular.' : 'Pick a haircut first: Deluxe or Regular.';
  const dup = services.find(s => (bases[0].includes || []).includes(s.id));
  return dup ? `${dup.name} is already part of ${bases[0].name.split(' · ')[0]}.` : '';
}
// who can take these services on that date; with `time` and `mins`, only those whose shift allows a booking then
export function eligibleBarbers(info, services, date, barberId, time, mins) {
  const pol = policyOf(info);
  return (info.barbers || [])
    .filter(b => b.active !== false && !b.noOnline && shiftOf(b, date, info) && !(b.off || []).includes(date)) // off = leave days; noOnline = walk-ins only
    .filter(b => !time || inShift(b, date, time, mins, info, pol))
    .filter(b => canServe(b, services))
    .filter(b => !barberId || b.id === barberId)
    .sort((a, b) => (a.chair || 99) - (b.chair || 99))
    .map(b => b.id);
}

// Validate a booking request from the website. Returns {ok:false,error} or {ok:true, ...normalised}.
export function validateRequest(info, data, now = Date.now()) {
  const pol = policyOf(info);
  const r = data || {};
  const first = String(r.first || '').trim().replace(/\s+/g, ' ').slice(0, 40), last = String(r.last || '').trim().replace(/\s+/g, ' ').slice(0, 40);
  const name = (first || last ? [first, last].filter(Boolean).join(' ') : String(r.name || '').trim()).slice(0, 80);
  const phone = normalizePhone(r.phone);
  const email = String(r.email || '').trim().toLowerCase().slice(0, 120);
  const notes = String(r.notes || '').trim().slice(0, 400);
  const date = String(r.date || '');
  const time = String(r.time || '');
  const ids = Array.isArray(r.serviceIds) ? [...new Set(r.serviceIds.map(String))].slice(0, 6) : [];
  if (pol.onlineBooking === false) return { ok: false, error: 'Online booking is off right now. Please call or message the shop to book.' };
  if (!name) return { ok: false, error: 'Enter your name.' };
  if (!phone) return { ok: false, error: 'Enter a valid mobile number, like 0917 123 4567.' };
  if (!email) return { ok: false, error: 'Enter your email address.' };
  if (!validEmail(email)) return { ok: false, error: 'Check your email address, like juan@gmail.com.' }; // required; whether we also email updates is the client's choice (emailNotify)
  if (r.consent !== true) return { ok: false, error: 'Please agree to the booking policy.' };
  if (!ids.length) return { ok: false, error: 'Pick at least one service.' };
  const services = servicesById(info, ids);
  if (services.some(s => !s || s.active === false)) return { ok: false, error: 'One of the services is no longer offered. Refresh the page.' };
  if (new Set(services.map(s => s.group || 'him')).size > 1) return { ok: false, error: 'Book men’s and women’s services separately.' };
  const combo = comboError(info, services); if (combo) return { ok: false, error: combo };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return { ok: false, error: 'Pick a date and time.' };
  if (toMin(time) % pol.step !== 0) return { ok: false, error: 'Pick one of the listed times.' };
  const today = phNow(now).date;
  if (date < today || date > addDays(today, pol.bookAheadDays)) return { ok: false, error: `You can book up to ${pol.bookAheadDays} days ahead.` };
  const h = hoursFor(info, date);
  if (!h || h.closed) return { ok: false, error: 'The shop is closed that day.' };
  const mins = Math.max(pol.step, services.reduce((t, s) => t + (s.mins === 0 ? 0 : Number(s.mins) || pol.step), 0)); // add-ons with 0 min fit inside the hour
  const start = toMin(time);
  if (start < toMin(h.open) || start + mins > toMin(h.close)) return { ok: false, error: 'That time is outside opening hours.' };
  if (pol.lastBooking && start > toMin(pol.lastBooking)) return { ok: false, error: `The last booking of the day starts at ${fmtTime(pol.lastBooking)}.` };
  const at = startMs(date, time);
  if (at < now + pol.leadMinutes * 60e3) return { ok: false, error: `Book at least ${pol.leadMinutes} minutes ahead.` };
  const barberId = String(r.barberId || '');
  const barbers = eligibleBarbers(info, services, date, barberId, time, mins);
  if (!barbers.length) {
    const who = (info.barbers || []).find(b => b.id === barberId);
    if (who && !canServe(who, services)) return { ok: false, error: `${who.name || 'That barber'} doesn’t do that haircut. Pick another barber or haircut.` };
    if (eligibleBarbers(info, services, date, barberId).length) return { ok: false, error: barberId ? `${(who && who.name) || 'That barber'} can’t take a booking at that time. Pick an earlier time.` : 'No one can take a booking at that time. Pick another time.' };
    return { ok: false, error: barberId ? 'That barber isn’t in on that day.' : 'No barber offers that on that day.' };
  }
  return { ok: true, name, ...(first || last ? { first, last } : {}), phone, email, notes, date, time, mins, at, services, serviceIds: ids, barbers, times: blockTimes(time, mins, pol.step), policy: pol };
}

export function apptMins(appt, info) {
  const pol = policyOf(info);
  return Number(appt.mins) || servicesById(info, appt.serviceIds).reduce((t, s) => t + (Number(s && s.mins) || pol.step), 0) || pol.step;
}
// Slots an appointment should occupy right now ([] when it shouldn't block the calendar), as {id, time}.
export function desiredSlots(appt, info) {
  if (!appt) return [];
  if (!['pending_payment', 'booked', 'waiting', 'inchair'].includes(appt.status)) return [];
  if (appt.source === 'walk-in' || !appt.barberId || !appt.date || !appt.time) return [];
  return blockTimes(appt.time, apptMins(appt, info), policyOf(info).step).map(t => ({ id: slotId(appt.barberId, appt.date, t), time: t }));
}
export const desiredBlocks = (appt, info) => desiredSlots(appt, info).map(s => s.id);
export const slotStateFor = status => status === 'pending_payment' ? 'held' : 'booked';

// PayMongo webhook signature: header "t=<ts>,te=<test sig>,li=<live sig>", HMAC-SHA256 of "<t>.<raw body>".
export function verifyPaymongoSignature(header, rawBody, secret, { now = Date.now(), toleranceSec = 600 } = {}) {
  if (!header || !secret) return { ok: false };
  const parts = Object.fromEntries(String(header).split(',').map(p => { const i = p.indexOf('='); return [p.slice(0, i).trim(), p.slice(i + 1).trim()]; }));
  const t = parts.t;
  if (!t) return { ok: false };
  if (Math.abs(now / 1000 - Number(t)) > toleranceSec) return { ok: false, reason: 'stale' };
  const expected = crypto.createHmac('sha256', secret).update(`${t}.${rawBody}`).digest('hex');
  const eq = s => !!s && s.length === expected.length && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(expected));
  if (eq(parts.li)) return { ok: true, livemode: true };
  if (eq(parts.te)) return { ok: true, livemode: false };
  return { ok: false };
}

export function newToken() { return crypto.randomBytes(18).toString('base64url'); }
export function tokenMatches(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}
export function bookingCode() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.randomBytes(6), b => abc[b % abc.length]).join('');
}

// ---------- message text ----------
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function fmtTime(t) { const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${pad(m)} ${h >= 12 ? 'PM' : 'AM'}`; }
export function fmtDate(date) { const d = new Date(`${date}T00:00:00Z`); return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`; }
const shopName = info => (info.shop && info.shop.name) || 'The barbershop';
export const firstName = n => String(n || '').trim().split(/\s+/)[0] || 'there';

// SMS bodies stay plain text with no links: PH networks may block texts that contain URLs.
export function smsText(kind, b, info) {
  const pol = policyOf(info), when = `${fmtDate(b.date)}, ${fmtTime(b.time)}`, who = b.barberName || 'your barber', shop = shopName(info);
  const mail = !!b.email && b.emailNotify !== false; // clients without email find their booking in My visits on the website (sign in with this number)
  switch (kind) {
    case 'confirmed': return `${shop}: You're booked with ${who} on ${when}. ${b.depositNone ? 'No down payment needed, pay at the shop.' : `P${pol.deposit} deposit received.`} Code ${b.code}. ${b.depositNone ? `Arriving ${pol.lateMinutes}+ min late, your slot may go to a walk-in.` : `Over ${pol.lateMinutesDeposit ?? 20} min late: deposit kept and full price owed. Cancel ${pol.cancelHours ?? 48}+ hrs before for a refund.`} ${mail ? 'Details sent to your email.' : 'See it in My visits on our website.'}`;
    case 'reminder': return `${shop}: Reminder, your appointment with ${who} is tomorrow, ${when}. Code ${b.code}. Need to change it? ${mail ? 'Use the link in your email.' : 'Go to My visits on our website.'}`;
    case 'soon': return `${shop}: See you at ${fmtTime(b.time)} today with ${who}. Please arrive on time. Code ${b.code}.`;
    case 'rescheduled': return `${shop}: Your booking ${b.code} is moved to ${when} with ${who}.`;
    case 'cancelled': return `${shop}: Your booking ${b.code} for ${when} is cancelled.`;
    case 'slot_lost': return `${shop}: We got your P${pol.deposit} deposit, but that time was taken while you paid. We'll call you to rebook. Code ${b.code}.`;
    case 'rebook': return `${shop}: Hi ${firstName(b.name)}, it's been ${Math.round(pol.rebookDays / 7)} weeks since your last cut. Book online at our website or call ${(info.shop && info.shop.phone) || 'the shop'}.`;
    case 'proof_rejected': return `${shop}: We couldn't confirm your GCash payment for booking ${b.code}. Please call ${(info.shop && info.shop.phone) || 'the shop'}${mail ? ' or check your email' : ''}.`;
    case 'rate': return `${shop}: Thanks for coming in, ${firstName(b.name)}! How was your cut with ${who}? Rate your visit ${mail ? 'with the link in your email' : 'in My visits on our website'}.`;
    case 'slot_open': return `${shop}: A slot just opened on ${fmtDate(b.date)} at ${fmtTime(b.time)}${b.barberName ? ' with ' + b.barberName : ''}. First to book online gets it.${mail ? ' Details in your email.' : ''}`;
  }
  return '';
}

const forShopKind = k => k.startsWith('shop_');
export function emailContent(kind, b, info, link) {
  const pol = policyOf(info), shop = shopName(info), when = `${fmtDate(b.date)} at ${fmtTime(b.time)}`;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const subjects = {
    confirmed: `Booking confirmed: ${when}`,
    reminder: `Reminder: your appointment tomorrow, ${fmtTime(b.time)}`,
    rescheduled: `Booking moved to ${when}`,
    cancelled: `Booking cancelled: ${when}`,
    slot_lost: 'We received your deposit, but your time was taken',
    shop_new: `New booking: ${b.name}, ${when}`,
    shop_cancelled: `Cancelled: ${b.name}, ${when}`,
    shop_attention: `Needs attention: ${b.name} paid but the slot was taken`,
    rebook: 'Time for a fresh cut?',
    slot_open: `A slot opened: ${when}`,
    proof_rejected: 'We couldn’t confirm your GCash payment',
    rate: 'How was your cut?',
    shop_proof: `GCash screenshot to check: ${b.name}, ${when}`
  };
  const lines = {
    confirmed: [`Hi ${b.name}, you're booked.`, b.depositNone ? 'No down payment needed. You pay the full price at the shop.' : `We received your ₱${pol.deposit} deposit${b.depositMethod ? ' via ' + b.depositMethod : ''}. It goes toward your bill.`],
    reminder: [`Hi ${b.name}, this is a reminder of your appointment tomorrow.`],
    rescheduled: [`Hi ${b.name}, your booking has a new time.`],
    cancelled: [`Hi ${b.name}, your booking is cancelled.`, b.depositStatus === 'refund_due' ? `You cancelled more than ${pol.cancelHours ?? 48} hours before, so we'll send your ₱${pol.deposit} down payment back.` : b.depositNone ? 'There was no down payment on this booking.' : `You cancelled less than ${pol.cancelHours ?? 48} hours before, so the ₱${pol.deposit} down payment isn't refunded.`],
    slot_lost: [`Hi ${b.name}, we received your ₱${pol.deposit} deposit, but someone else confirmed that time while you were paying.`, 'The shop will call you to pick a new time or refund your deposit.'],
    shop_new: [`${b.name} (${b.phone}, ${b.email}) booked online and paid the deposit.`],
    shop_cancelled: [`${b.name} (${b.phone}) cancelled their booking online.`, b.depositStatus === 'refund_due' ? `It was more than ${pol.cancelHours ?? 48} hours ahead: send the ₱${pol.deposit} down payment back, then mark it refunded in the dashboard.` : b.depositNone ? 'No down payment on this booking.' : 'The down payment is kept (half goes to the barber).'],
    shop_attention: [`${b.name} (${b.phone}) paid the deposit after their hold expired and the slot was taken. Call them to rebook or refund it in PayMongo.`],
    rebook: [`Hi ${firstName(b.name)}, it's been about ${Math.round(pol.rebookDays / 7)} weeks since your last visit.`, 'Book your next cut online in a minute.'],
    slot_open: [`Hi ${firstName(b.name)}, you're on our waitlist and a slot just opened.`, 'It goes to whoever books first, so grab it soon.'],
    proof_rejected: [`Hi ${b.name}, we couldn't match your GCash screenshot to a payment, so this booking isn't confirmed yet.`, `Please call or message the shop at ${(info.shop && info.shop.phone) || ''} and we'll sort it out.`],
    rate: [`Hi ${firstName(b.name)}, thanks for coming in.`, `How was your cut with ${b.barberName || 'us'}? It takes 10 seconds and helps the team.`],
    shop_proof: [`${b.name} (${b.phone}) sent a GCash screenshot for their booking. Check it in the dashboard and approve it if the payment came in.`]
  };
  const forShop = forShopKind(kind);
  const rows = kind === 'rebook' ? [] : kind === 'slot_open' ? [['When', when], ['Barber', b.barberName || 'Any barber']]
    : [['Booking code', b.code], ['When', when], ['Barber', b.barberName || 'Any barber'], ['Services', (b.serviceNames || []).join(', ')]];
  const button = forShopKind(kind) ? 'Open the dashboard' : kind === 'rate' ? 'Rate your visit' : ['rebook', 'slot_open'].includes(kind) ? 'Book now' : 'View or change your booking';
  const policy = forShop || ['rebook', 'slot_open', 'rate'].includes(kind) ? '' : `<p style="color:#555;font-size:13px">${b.depositNone ? `If you're ${pol.lateMinutes} minutes late or more, your slot may go to a walk-in. We'll fit you in at the next free time if we can.` : `If you're more than ${pol.lateMinutesDeposit ?? 20} minutes late, the down payment is kept and the full price of your service is still due, for the barber's time. Cancel at least ${pol.cancelHours ?? 48} hours before to get the down payment back.`} You can reschedule up to ${pol.rescheduleHours} hours before your appointment.</p>`;
  const html = `<div style="font-family:Arial,sans-serif;max-width:520px;color:#111">
<h2 style="margin:0 0 12px">${esc(shop)}</h2>
${lines[kind].map(l => `<p>${esc(l)}</p>`).join('')}
<table style="border-collapse:collapse;margin:12px 0">${rows.map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#555">${esc(k)}</td><td style="padding:4px 0"><b>${esc(v)}</b></td></tr>`).join('')}</table>
${link ? `<p><a href="${esc(link)}" style="display:inline-block;background:#111;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">${button}</a></p>` : ''}
${policy}
<p style="color:#555;font-size:13px">${esc(info.shop && info.shop.address || '')}<br>${esc(info.shop && info.shop.phone || '')}</p></div>`;
  const text = [...lines[kind], '', ...rows.map(([k, v]) => `${k}: ${v}`), link ? `\n${link}` : ''].join('\n');
  return { subject: `${shop}: ${subjects[kind]}`, html, text };
}

// Which part of the day a time falls in (used by the waitlist).
export const windowOf = t => toMin(t) < 720 ? 'morning' : toMin(t) < 1020 ? 'afternoon' : 'evening';
export const parseSlotId = id => { const p = String(id).split('_'); if (p.length < 3) return null; const hm = p.pop(), d = p.pop(); return { barberId: p.join('_'), date: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`, time: `${hm.slice(0, 2)}:${hm.slice(2, 4)}` }; };
// Does a freed slot suit a waitlist entry? entry: {barberId, window}
export const waitlistMatches = (entry, slot) => (!entry.barberId || entry.barberId === slot.barberId) && (!entry.window || entry.window === 'any' || entry.window === windowOf(slot.time));

// "Book again" link: same services and barber as a past visit, if they're still on the menu / working.
// site/?svc=h1,h6&barber=lyndon#book  — the website picks them and jumps to the date step.
export function rebookLink(site, visit, info) {
  const svcIds = (visit.serviceIds || (visit.lines || []).filter(l => l.kind === 'service').map(l => l.ref)).filter(id => (info.services || []).some(s => s.id === id && s.active !== false));
  const p = new URLSearchParams();
  if (svcIds.length) p.set('svc', [...new Set(svcIds)].join(','));
  if (visit.barberId && (info.barbers || []).some(b => b.id === visit.barberId && b.active !== false && !b.noOnline)) p.set('barber', visit.barberId);
  const q = p.toString().replace(/%2C/g, ',');
  return `${String(site).replace(/\/+$/, '')}/${q ? '?' + q : ''}#book`;
}

// ---------- promo codes (same rules as the website, public/assets/shared.js) ----------
export function promoCheck(promo, total, today) {
  if (!promo || promo.active === false) return { ok: false, error: 'That promo code isn’t valid.' };
  if (promo.expires && today > promo.expires) return { ok: false, error: 'That promo code has expired.' };
  if (promo.maxUses && (promo.uses || 0) >= promo.maxUses) return { ok: false, error: 'That promo code has been used up.' };
  if (promo.minSpend && total < promo.minSpend) return { ok: false, error: `That code needs at least ₱${promo.minSpend} in services.` };
  const v = Math.max(0, Number(promo.value) || 0);
  const off = Math.min(total, promo.kind === 'amount' ? v : Math.floor(total * Math.min(v, 100) / 100));
  if (!off) return { ok: false, error: 'That promo code isn’t valid.' };
  return { ok: true, off, label: promo.kind === 'amount' ? `₱${v} off` : `${v}% off` };
}
// Birthday as "MM-DD" (no year). Anything else becomes ''. Feb 29 is allowed.
export function cleanBday(v) {
  const m = /^(\d{1,2})-(\d{1,2})$/.exec(String(v || '').trim()); if (!m) return '';
  const mo = +m[1], d = +m[2], max = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
  return max && d >= 1 && d <= max ? `${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}` : '';
}
export const cleanCode = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20);
// Payment screenshots are stored as small JPEG data URLs (no Firebase Storage needed).
export const validProofImage = s => typeof s === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s) && s.length < 900000;

// ---------- loyalty card (same as public/assets/shared.js) ----------
export function loyaltyPlan(shop = {}, services = []) {
  const every = Math.max(0, parseInt(shop.loyaltyEvery, 10) || 0); if (!every) return null;
  const at = Math.max(0, parseInt(shop.loyaltyMidAt, 10) || 0), pct = Math.max(0, Math.min(100, Number(shop.loyaltyMidPct) || 0)), sv = services.find(x => x.id === shop.loyaltyFreeService);
  return { every, midAt: at > 0 && at < every && pct > 0 ? at : 0, midPct: pct, freeId: sv ? sv.id : '', freeName: sv ? sv.name : 'haircut' };
}
export function loyaltyReward(L, n) {
  if (!L || !L.every || n < 1) return null;
  const k = (n - 1) % L.every + 1;
  if (k === L.every) return { kind: 'free', k, label: `free ${L.freeName || 'haircut'}` };
  if (L.midAt && k === L.midAt) return { kind: 'percent', k, value: L.midPct, label: `${L.midPct}% off` };
  return null;
}
export const loyaltyFor = (info, visits) => { const L = loyaltyPlan(info.shop || {}, info.services || []); return L ? { ...L, visits, nextFree: (loyaltyReward(L, visits + 1) || {}).kind === 'free' } : null; };

// ---------- receipts ----------
// What the client may see of a sale: no commission, cost or staff pay. `barberName` is passed in.
// "Cash", or for a split bill "Cash ₱200 + GCash ₱150"
export const payLabel = s => Array.isArray(s.split) && s.split.length ? s.split.map(x => `${x.m} ₱${(Math.round((Number(x.amt) || 0) * 100) / 100).toLocaleString('en-PH')}`).join(' + ') : (s.method || '');
export function receiptView(id, s, info, barberName = '', visits = 0) {
  const sh = info.shop || {};
  const lines = (s.lines || []).map(l => ({ name: String(l.name || 'Item'), qty: Number(l.qty) || 1, price: Number(l.price) || 0 }));
  const paidAtShop = Math.max(0, (Number(s.total) || 0) - (Number(s.depositCredit) || 0));
  return {
    id, date: s.date, time: s.time, name: s.name && s.name !== 'Walk-in' ? String(s.name) : '', barberName,
    lines, discount: Number(s.discount) || 0, discountNote: s.discountNote || '', tip: Number(s.tip) || 0, total: Number(s.total) || 0,
    depositCredit: Number(s.depositCredit) || 0, paidAtShop, method: payLabel(s), cash: Number(s.cash) || 0,
    surcharge: Number(s.surcharge) || 0, tax: s.tax && s.tax.type === 'vat' ? { type: 'vat', vatable: Number(s.tax.vatable) || 0, vat: Number(s.tax.vat) || 0, exempt: Number(s.tax.exempt) || 0 } : null,
    orNo: s.orNo || '', shop: { name: sh.name || '', wordmark: sh.wordmark || '', address: sh.address || '', phone: sh.phone || '', tagline: sh.tagline || '', tin: sh.tin || '', birPermit: sh.birPermit || '' },
    loyalty: s.customerId ? loyaltyFor(info, visits) : null
  };
}
const peso = n => `P${(Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-PH')}`;
// Text receipt: no link (PH networks may block texts with URLs), just the essentials
export function receiptSms(r, info) {
  const items = r.lines.map(l => `${l.name}${l.qty > 1 ? ' x' + l.qty : ''} ${peso(l.price * l.qty)}`).join(', ');
  const paid = r.depositCredit ? `${peso(r.paidAtShop)} ${r.method} + ${peso(r.depositCredit)} deposit` : `${peso(r.total)} ${r.method}`;
  return `${shopName(info)} receipt ${fmtDate(r.date)} ${fmtTime(r.time)}: ${items}${r.discount ? `, less ${peso(r.discount)}` : ''}${r.tip ? `, tip ${peso(r.tip)}` : ''}. Total ${peso(r.total)}, paid ${paid}. Thank you!`.slice(0, 450);
}
export function receiptEmail(r, info, link) {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const row = (k, v, b) => `<tr><td style="padding:4px 16px 4px 0;color:#555">${esc(k)}</td><td style="padding:4px 0;text-align:right">${b ? '<b>' : ''}${esc(v)}${b ? '</b>' : ''}</td></tr>`;
  const rows = [...r.lines.map(l => row(`${l.name}${l.qty > 1 ? ' ×' + l.qty : ''}`, peso(l.price * l.qty).replace('P', '₱'))),
    r.discount ? row(`Discount${r.discountNote ? ` (${r.discountNote})` : ''}`, '−' + peso(r.discount).replace('P', '₱')) : '', r.tip ? row('Tip', peso(r.tip).replace('P', '₱')) : '',
    r.surcharge ? row('Payment fee', peso(r.surcharge).replace('P', '₱')) : '',
    row('Total', peso(r.total).replace('P', '₱'), true),
    ...(r.tax ? [row('VATable sales', peso(r.tax.vatable).replace('P', '₱')), row('VAT-exempt sales', peso(r.tax.exempt).replace('P', '₱')), row('VAT (12%)', peso(r.tax.vat).replace('P', '₱'))] : []), r.depositCredit ? row('Deposit paid online', '−' + peso(r.depositCredit).replace('P', '₱')) : '',
    row(`Paid at the shop (${r.method})`, peso(r.paidAtShop).replace('P', '₱'), true)].join('');
  const html = `<div style="font-family:Arial,sans-serif;max-width:520px;color:#111"><h2 style="margin:0 0 4px">${esc(shopName(info))}</h2>
<p style="margin:0 0 12px;color:#555">Receipt · ${esc(fmtDate(r.date))}, ${esc(fmtTime(r.time))}${r.barberName ? ` · with ${esc(r.barberName)}` : ''}</p>
<p>Hi ${esc(firstName(r.name))}, thanks for coming in. Here's your receipt.</p>
<table style="border-collapse:collapse;margin:12px 0;min-width:280px">${rows}</table>
${link ? `<p><a href="${esc(link)}" style="display:inline-block;background:#111;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">View receipt</a></p>` : ''}
<p style="color:#555;font-size:13px">${esc(info.shop && info.shop.address || '')}<br>${esc(info.shop && info.shop.phone || '')}</p></div>`;
  return { subject: `${shopName(info)}: Your receipt, ${fmtDate(r.date)}`, html, text: receiptSms(r, info) + (link ? `\n${link}` : '') };
}

// Live walk-in queue for the website, with no names: who is waiting, in the chair, or booked today.
// t: "w" waiting walk-in, "c" in the chair, "b" booked; s = start (minutes after midnight), m = length in minutes.
export function queueItems(appts, info, date) {
  const svcMin = ids => (ids || []).reduce((t, id) => t + (((info.services || []).find(s => s.id === id) || {}).mins || 0), 0) || 40;
  const items = (appts || []).filter(a => a.date === date && ["waiting", "inchair", "booked"].includes(a.status)).map(a => {
    const [h, mm] = String(a.time || "0:0").split(":").map(Number);
    return { t: a.status === "waiting" ? "w" : a.status === "inchair" ? "c" : "b", s: h * 60 + (mm || 0), m: a.mins || svcMin(a.serviceIds), ...(a.startedAt ? { st: a.startedAt } : {}) };
  });
  return { date, items, at: Date.now() };
}

// ---------- client accounts ----------
// What a client sees when they log in with their number: their bookings, visits, receipts and loyalty.
// Same code on the server (functions/src/core.js) and in the demo (public/assets/shared.js).
export function accountView({ phone, customers = [], appts = [], sales = [], info, today }) {
  const svcName = id => ((info.services || []).find(s => s.id === id) || {}).name || 'Service';
  const bName = id => ((info.barbers || []).find(b => b.id === id) || {}).name || '';
  const c = customers.find(x => x.name) || {};
  const cIds = new Set(customers.map(x => x.id));
  const upcoming = appts.filter(a => ['booked', 'pending_payment', 'waiting', 'inchair'].includes(a.status) && a.date >= today)
    .sort((x, y) => (x.date + x.time).localeCompare(y.date + y.time)).slice(0, 10)
    .map(a => ({ id: a.id, token: a.token || '', date: a.date, time: a.time, status: a.status, source: a.source || '', services: (a.serviceIds || []).map(svcName), barberName: a.anyBarber ? '' : bName(a.barberId), queueNo: a.queueNo || 0, paid: !!(a.deposit && a.deposit.status === 'paid'), people: 1 + (a.guests || []).length }));
  const againOf = s => ({ svc: (s.lines || []).filter(l => l.kind === 'service').map(l => l.ref).filter(id => (info.services || []).some(x => x.id === id && x.active !== false)), barber: (info.barbers || []).some(b => b.id === s.barberId && b.active !== false && !b.noOnline) ? s.barberId : '' });
  const paid = sales.filter(s => cIds.has(s.customerId) || (s.phone && s.phone.replace(/\D/g, '').replace(/^63/, '0') === phone))
    .sort((x, y) => (y.date + (y.time || '')).localeCompare(x.date + (x.time || '')));
  const visits = paid.slice(0, 30).map(s => ({ date: s.date, time: s.time || '', services: (s.lines || []).map(l => l.name + (l.qty > 1 ? ' ×' + l.qty : '')), barberName: bName(s.barberId), total: Number(s.total) || 0,
    receipt: s.rtoken ? { id: s.id, t: s.rtoken } : null, again: againOf(s) }));
  const last = paid[0];
  return {
    name: c.name || (appts[0] && appts[0].name) || '', phone, birthday: c.birthday || '',
    upcoming, visits, visitCount: paid.length, since: paid.length ? paid[paid.length - 1].date : '', email: c.email || '',
    favBarber: (() => { const n = {}; paid.slice(0, 12).forEach(x => { if (x.barberId) n[x.barberId] = (n[x.barberId] || 0) + 1; }); const top = Object.entries(n).sort((x, y) => y[1] - x[1])[0]; return top && top[1] >= 2 && (info.barbers || []).some(b => b.id === top[0] && b.active !== false && !b.noOnline) ? { id: top[0], name: bName(top[0]), visits: top[1] } : null; })(),
    coupons: customers.flatMap(x => x.coupons || []).filter(cp => couponLive(cp, today)).map(cp => ({ id: cp.id, label: couponLabel(cp, info.services || [], (info.shop || {}).currency || '₱'), note: cp.note || '', expires: cp.expires || '' })),
    loyalty: loyaltyFor(info, paid.length),
    again: last ? { svc: (last.lines || []).filter(l => l.kind === 'service').map(l => l.ref).filter(id => (info.services || []).some(s => s.id === id && s.active !== false)), barber: (info.barbers || []).some(b => b.id === last.barberId && !b.noOnline) ? last.barberId : '' } : null
  };
}

// Down payment for one person's booking: none when their barber is set to "no down payment" (junior barbers),
// Only senior barbers take one: for "any available", it's needed only when every barber who could take it is a senior. Same rule as the website.
export function depositFor(info, barberId, services) {
  const pol = policyOf(info), bs = info.barbers || [];
  if (barberId) { const b = bs.find(x => x.id === barberId); return b && b.noDeposit ? 0 : pol.deposit; }
  const can = bs.filter(b => b.active !== false && canServe(b, services || []));
  return can.length && can.every(b => !b.noDeposit) ? pol.deposit : 0;
}

// Service options (e.g. polish on a manicure): { serviceId: optionId } on a booking. Keeps only real options
// of services in the booking; withOption folds the pick into the name and price.
export function cleanOptions(info, ids, raw) {
  const out = {}; if (!raw || typeof raw !== "object") return out;
  for (const id of ids || []) { const s = (info.services || []).find(x => x.id === id), o = s && (s.options || []).find(x => x.id === raw[id]); if (o) out[id] = o.id; }
  return out;
}
export const withOption = (s, opts) => { const o = s && (s.options || []).find(x => x.id === (opts || {})[s.id]); return o ? { ...s, name: `${s.name} + ${o.name}`, price: (Number(s.price) || 0) + (Number(o.add) || 0) } : s; };

// Late and cancel rules depend on the barber level. Junior barbers (no down payment): 5 minutes, then the slot can
// go to a walk-in and the client is fitted in at the next free time. Senior barbers (down payment): 20 minutes;
// over that the down payment is kept and the full price is owed. Cancelling 48+ hours before gets the down
// payment back; later, it's kept and split between the barber and the shop.
export const hasDeposit = a => !!(a && a.deposit && a.deposit.status !== 'none' && (a.deposit.amount || 0) > 0);
export const lateLimit = (a, pol) => hasDeposit(a) ? (pol.lateMinutesDeposit ?? 20) : (pol.lateMinutes ?? 20);
export const refundOnCancel = (a, pol, now = Date.now()) => hasDeposit(a) && a.deposit.status === 'paid' && (a.startAt || 0) - now >= (pol.cancelHours ?? 48) * 3600e3;

// ---------- time clock ----------
// 9:01 is late. Each started 15 minutes late costs the person's late rate (seniors ₱50, juniors ₱15):
// 9:01–9:15 → 1 × rate, 9:16–9:30 → 2 × rate, and so on. Times are "HH:MM" in Philippine time.
export const CLOCK_START = '09:00';
export function lateFine(inHM, startHM, rate) {
  const mins = Math.max(0, toMin(inHM) - toMin(startHM || CLOCK_START)), blocks = mins > 0 ? Math.ceil(mins / 15) : 0;
  return { mins, blocks, fine: blocks * Math.max(0, Number(rate) || 0) };
}
export const lateRateOf = b => (b && b.lateFine != null && b.lateFine !== '') ? Math.max(0, Number(b.lateFine) || 0) : (b && (b.role || 'barber') === 'barber' ? ((b.tiers || []).includes('deluxe') ? 50 : 15) : 0);
export const shiftStartOf = (b, pol, date) => (b && date && b.dates && b.dates[date] && b.dates[date][0]) || (b && date && b.shifts && b.shifts[dowOf(date)] && b.shifts[dowOf(date)][0]) || (b && b.shiftStart) || (pol && pol.clockStart) || CLOCK_START;
// Who can do what in the dashboard (admins/{uid}.role). A missing role means owner (accounts made before roles).
export const ACCESS = { owner: 'Owner (everything)', desk: 'Receptionist (bookings, checkout, clients)', staff: 'Own schedule and pay only' };
// Extra access the owner can give one person on top of their role (Staff → Edit → Sign-in → Extra access)
export const PERMS = { stock: 'Inventory, suppliers and orders', money: 'Income & expenses (add and edit expenses)', reports: 'Reports', void: 'Void sales', editSale: 'Fix sales without asking the owner' };
export const cleanPerms = (list, discMax) => ({ perms: [...new Set((Array.isArray(list) ? list : []).map(String).filter(k => Object.hasOwn(PERMS, k)))], discMax: discMax === '' || discMax == null ? null : Math.max(0, Math.min(100, Math.round(Number(discMax) || 0))) });
// No role saved = owner (accounts made before roles existed), same as firestore.rules. Anything unrecognised gets the
// least access, never the most.
export const roleOf = a => { const r = a && a.role; if (r === undefined) return 'owner'; return Object.hasOwn(ACCESS, r) ? r : 'staff'; };

// ---------- client coupons (given in Edit client, used at checkout) ----------
// { id, kind: 'amount' | 'percent' | 'service', value, svcId, note, expires: 'YYYY-MM-DD' | '', at, used, usedAt, saleId }
export const couponLive = (cp, today) => !!cp && !cp.used && (!cp.expires || cp.expires >= today);
export function couponLabel(cp, services = [], cur = '₱') {
  if (!cp) return '';
  if (cp.kind === 'percent') return `${Number(cp.value) || 0}% off`;
  if (cp.kind === 'service') { const s = services.find(x => x.id === cp.svcId); return `Free ${s ? s.name : 'service'}`; }
  return `${cur}${(Number(cp.value) || 0).toLocaleString('en-PH')} off`;
}

// Shown on the two-step screen so the owner knows where the code went, without printing the whole address
export const maskEmail = e => { const [u, d] = String(e || '').split('@'); if (!u || !d) return ''; return `${u.slice(0, 2)}${'•'.repeat(Math.max(1, Math.min(6, u.length - 2)))}@${d}`; };
export const maskPhone = p => { const x = String(p || '').replace(/\D/g, ''); return x.length >= 7 ? `${x.slice(0, 4)} ••• ${x.slice(-4)}` : ''; };

// System evaluation (evaluate.html → submitEvaluation): check and tidy one questionnaire before saving.
// Statement ids look like "us2"; answers are 1–5. Returns { ok, rec } or { ok: false, why }.
export const EVAL_GROUPS = ['owner', 'staff', 'client', 'it'];
export function cleanEvaluation(d) {
  d = d || {};
  if (!EVAL_GROUPS.includes(d.group)) return { ok: false, why: 'Pick who you are first.' };
  if (d.consent !== true) return { ok: false, why: 'Please tick the agreement box to send your answers.' };
  const answers = {}, src = d.answers && typeof d.answers === 'object' ? d.answers : {};
  for (const [k, v] of Object.entries(src)) { if (!/^[a-z]{2}\d$/.test(k)) continue; const n = Number(v); if (Number.isInteger(n) && n >= 1 && n <= 5) answers[k] = n; }
  const n = Object.keys(answers).length;
  if (n < 10 || n > 40) return { ok: false, why: 'Please answer every statement.' };
  const txt = (v, max) => String(v || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
  return { ok: true, rec: { group: d.group, answers, name: txt(d.name, 60), comment: txt(d.comment, 800), consent: true } };
}

// Google reviews (Places API New) → only what the website shows, with everything Google requires for attribution:
// the author's name, photo and profile link, a link to each review on Google Maps, and whether Google translated it.
export function googleReviewsView(j) {
  j = j || {};
  const txt = x => (x && typeof x.text === 'string' ? x.text : '');
  return {
    ok: true, rating: Number(j.rating) || null, count: Number(j.userRatingCount) || 0, mapsUri: String(j.googleMapsUri || ''),
    reviews: (Array.isArray(j.reviews) ? j.reviews : []).slice(0, 5).map(r => {
      const a = r.authorAttribution || {}, t = r.text || {}, o = r.originalText || {};
      return { rating: Math.max(0, Math.min(5, Number(r.rating) || 0)), text: txt(t) || txt(o), original: txt(o),
        translated: !!(t.languageCode && o.languageCode && t.languageCode !== o.languageCode), when: String(r.relativePublishTimeDescription || ''),
        author: String(a.displayName || 'Google user'), authorUri: String(a.uri || ''), photo: String(a.photoUri || ''), uri: String(r.googleMapsUri || '') };
    })
  };
}

// ---------- purchase orders to a supplier (Inventory → Orders) ----------
const pesoPO = n => `₱${(Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export function poLines(po) { return (po.items || []).filter(l => (Number(l.qty) || 0) > 0).map(l => ({ name: String(l.name || 'Item'), qty: Number(l.qty) || 0, unit: String(l.unit || ''), cost: Number(l.cost) || 0, sku: String(l.sku || '') })); }
export function poText(po, sup, info) {
  const sh = info.shop || {}, lines = poLines(po);
  return [`Purchase order ${po.no} from ${sh.name || 'the shop'}`, sup && sup.contact ? `Hi ${sup.contact},` : 'Hi,', 'Please deliver:',
    ...lines.map(l => `- ${l.name}${l.sku ? ` (${l.sku})` : ''} x${l.qty}${l.unit ? ' ' + l.unit : ''}`),
    po.expected ? `Needed by ${fmtDate(po.expected)}.` : '', `Deliver to: ${sh.address || ''}`, po.note ? `Note: ${po.note}` : '',
    `Please confirm. ${sh.phone ? 'Call or text ' + sh.phone + '.' : ''}`].filter(Boolean).join('\n');
}
export function poSms(po, sup, info) {
  const lines = poLines(po).map(l => `${l.name} x${l.qty}`).join(', ');
  return `${shopName(info)} order ${po.no}: ${lines}.${po.expected ? ` Needed by ${fmtDate(po.expected)}.` : ''} Please confirm${(info.shop || {}).phone ? ' at ' + info.shop.phone : ''}. Thank you!`.slice(0, 450);
}
export function poEmail(po, sup, info) {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sh = info.shop || {}, lines = poLines(po), total = lines.reduce((t, l) => t + l.qty * l.cost, 0), hasCost = lines.some(l => l.cost > 0);
  const rows = lines.map(l => `<tr><td style="padding:6px 10px;border-bottom:1px solid #eee">${esc(l.name)}${l.sku ? `<div style="color:#777;font-size:12px">${esc(l.sku)}</div>` : ''}</td><td style="padding:6px 10px;border-bottom:1px solid #eee;text-align:right">${l.qty}${l.unit ? ' ' + esc(l.unit) : ''}</td>${hasCost ? `<td style="padding:6px 10px;border-bottom:1px solid #eee;text-align:right">${pesoPO(l.cost)}</td><td style="padding:6px 10px;border-bottom:1px solid #eee;text-align:right">${pesoPO(l.qty * l.cost)}</td>` : ''}</tr>`).join('');
  const html = `<div style="font-family:Arial,sans-serif;max-width:640px;color:#111">
    <h2 style="margin:0 0 4px">Purchase order ${esc(po.no)}</h2><p style="margin:0 0 16px;color:#555">${esc(sh.name || '')} · ${esc(fmtDate(po.date || ''))}</p>
    <p>${sup && sup.contact ? `Hi ${esc(sup.contact)},` : 'Hello,'}</p><p>Please deliver the items below${po.expected ? ` by <b>${esc(fmtDate(po.expected))}</b>` : ''}.</p>
    <table style="border-collapse:collapse;width:100%;font-size:14px"><thead><tr style="background:#f4f4f4"><th style="padding:6px 10px;text-align:left">Item</th><th style="padding:6px 10px;text-align:right">Qty</th>${hasCost ? '<th style="padding:6px 10px;text-align:right">Unit cost</th><th style="padding:6px 10px;text-align:right">Amount</th>' : ''}</tr></thead><tbody>${rows}</tbody>
    ${hasCost ? `<tfoot><tr><td colspan="3" style="padding:8px 10px;text-align:right"><b>Total</b></td><td style="padding:8px 10px;text-align:right"><b>${pesoPO(total)}</b></td></tr></tfoot>` : ''}</table>
    <p style="margin-top:16px"><b>Deliver to:</b> ${esc(sh.name || '')}, ${esc(sh.address || '')}</p>${po.note ? `<p><b>Note:</b> ${esc(po.note)}</p>` : ''}
    <p>Please reply to confirm the order and the delivery date.${sh.phone ? ` You can also call or text ${esc(sh.phone)}.` : ''}</p><p>Thank you,<br>${esc(sh.name || '')}</p></div>`;
  return { subject: `Purchase order ${po.no} from ${shopName(info)}`, html, text: poText(po, sup, info) };
}

// ---------- payslip by email (Payroll → Email it) ----------
export function payslipEmail(p, info) {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sh = info.shop || {}, M = n => pesoPO(n), adv = (p.adv || []).reduce((t, x) => t + (Number(x.amount) || 0), 0), g = p.gov || null;
  const row = (k, v, b) => `<tr><td style="padding:4px 16px 4px 0;color:#555">${esc(k)}</td><td style="padding:4px 0;text-align:right">${b ? '<b>' : ''}${esc(v)}${b ? '</b>' : ''}</td></tr>`;
  const ded = [row(`Late (${p.lates || 0} time${p.lates === 1 ? '' : 's'})`, '−' + M(p.fines || 0)), adv ? row('Cash advance', '−' + M(adv)) : '', g ? row('SSS', '−' + M(g.sss)) + row('PhilHealth', '−' + M(g.ph)) + row('Pag-IBIG', '−' + M(g.hdmf)) : ''].join('');
  const period = `${fmtDate(p.from || '')} – ${fmtDate(p.to || '')}`;
  const html = `<div style="font-family:Arial,sans-serif;max-width:520px;color:#111"><h2 style="margin:0">${esc(sh.name || '')} · Payslip</h2><p style="color:#555;margin:4px 0 16px">${esc(p.name || '')} · ${esc(period)}</p>
    <table style="border-collapse:collapse;width:100%;font-size:14px"><tr><td colspan="2" style="padding:8px 0 4px"><b>Earnings</b></td></tr>
    ${row('Base pay', M(p.base))}${row(`Commission (${p.rate || 0}% of ${M(p.svc)})`, M(p.comm))}${p.dep ? row('Share of kept down payments', M(p.dep)) : ''}${row('Tips', M(p.tips))}${row('Gross pay', M(p.gross), true)}
    <tr><td colspan="2" style="padding:12px 0 4px"><b>Deductions</b></td></tr>${ded}
    <tr><td style="padding:12px 16px 0 0;font-size:16px"><b>Net pay</b></td><td style="padding:12px 0 0;text-align:right;font-size:16px"><b>${M(p.net)}</b></td></tr></table>
    <p style="color:#555;font-size:13px;margin-top:16px">Days in: ${p.days || 0}${p.paidLeave ? ` · paid leave ${p.paidLeave}` : ''}${p.unpaidLeave ? ` · unpaid leave ${p.unpaidLeave}` : ''}. Paid ${esc(fmtDate(p.paidOn || ''))}${p.method ? ' by ' + esc(p.method) : ''}.</p>
    <p style="color:#555;font-size:13px">Questions about this payslip? Talk to the owner. You can also see it any time in the dashboard under My pay.</p></div>`;
  const text = `${sh.name || ''} payslip for ${p.name || ''}, ${period}: gross ${M(p.gross)}, deductions ${M(round2c((p.fines || 0) + adv + (g ? g.ee : 0)))}, net ${M(p.net)}.`;
  return { subject: `${shopName(info)}: your payslip for ${period}`, html, text };
}
const round2c = n => Math.round((Number(n) || 0) * 100) / 100;

// Password reset email for a dashboard sign-in (sent by the shop's Gmail instead of Firebase's plain one).
// link: the shop's own "set a new password" page with the one-time code; it works for 1 hour.
export function resetEmail({ name = '', email = '', link, site = '', info = {} }) {
  const sh = info.shop || {}, shop = shopName(info), first = String(name || '').trim().split(/\s+/)[0];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const logo = site ? `${site}/assets/logo-192.png` : '';
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:0;background:#f1f0ed">
<div style="display:none;max-height:0;overflow:hidden">Set a new password for your ${esc(shop)} dashboard sign-in. The link works for 1 hour.</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f1f0ed;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:#ffffff;border-radius:16px;overflow:hidden;font-family:Arial,Helvetica,sans-serif;color:#1a1a1a">
  <tr><td style="background:#0b0b0c;padding:22px 28px" align="left">
    <table role="presentation" cellspacing="0" cellpadding="0"><tr>
      ${logo ? `<td style="padding-right:12px"><img src="${esc(logo)}" width="40" height="40" alt="" style="display:block;border-radius:50%"></td>` : ''}
      <td style="color:#ffffff;font:800 18px/1.2 Arial,Helvetica,sans-serif;letter-spacing:2px">${esc(sh.wordmark || shop.toUpperCase())}</td>
    </tr></table></td></tr>
  <tr><td style="height:4px;background:#c8102e;line-height:4px;font-size:0">&nbsp;</td></tr>
  <tr><td style="padding:32px 28px 8px">
    <p style="margin:0 0 6px;font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#8a8580;font-weight:700">Dashboard sign-in</p>
    <h1 style="margin:0 0 16px;font-size:24px;line-height:1.25;color:#0b0b0c">Set a new password</h1>
    <p style="margin:0 0 14px;font-size:15px;line-height:1.6">Hi${first ? ` ${esc(first)}` : ''}, someone asked to reset the password for <b>${esc(email)}</b> on the ${esc(shop)} dashboard. Tap the button to choose a new one.</p>
  </td></tr>
  <tr><td style="padding:8px 28px 8px" align="left">
    <table role="presentation" cellspacing="0" cellpadding="0"><tr><td style="background:#0b0b0c;border-radius:10px">
      <a href="${esc(link)}" style="display:inline-block;padding:14px 26px;color:#ffffff;text-decoration:none;font:700 16px/1 Arial,Helvetica,sans-serif">Set a new password</a>
    </td></tr></table></td></tr>
  <tr><td style="padding:14px 28px 8px">
    <p style="margin:0 0 14px;font-size:13px;line-height:1.6;color:#555">The link works for <b>1 hour</b> and only once. If it has run out, go to the sign-in page and tap <b>Forgot password?</b> again.</p>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f7f6f3;border-radius:10px"><tr><td style="padding:14px 16px;font-size:13px;line-height:1.6;color:#444">
      <b style="color:#1a1a1a">Didn’t ask for this?</b> You can ignore this email. Your password stays the same, and nobody can change it without this link. If you keep getting these, tell the owner.
    </td></tr></table>
    <p style="margin:18px 0 6px;font-size:12px;line-height:1.5;color:#8a8580">Button not working? Copy this address into your browser:</p>
    <p style="margin:0 0 24px;font-size:12px;line-height:1.5;word-break:break-all"><a href="${esc(link)}" style="color:#1b5cff">${esc(link)}</a></p>
  </td></tr>
  <tr><td style="padding:18px 28px;border-top:1px solid #ecebe8;font-size:12px;line-height:1.6;color:#8a8580">
    ${esc(shop)}${sh.address ? ` · ${esc(sh.address)}` : ''}${sh.phone ? `<br>${esc(sh.phone)}` : ''}<br>For ${esc(shop)} staff. Never share this link or your password with anyone, including the shop.
  </td></tr>
</table></td></tr></table></body></html>`;
  const text = `${shop}: set a new password\n\nHi${first ? ` ${first}` : ''}, someone asked to reset the password for ${email} on the ${shop} dashboard. Open this link to choose a new one (it works for 1 hour, once):\n\n${link}\n\nDidn't ask for this? Ignore this email; your password stays the same.\n\n${shop}${sh.address ? `, ${sh.address}` : ''}`;
  return { subject: `${shop}: set a new password for the dashboard`, html, text };
}
