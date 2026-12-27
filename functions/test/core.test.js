import { roleOf } from '../src/core.js';
// Run with: npm test   (inside functions/). Uses only Node's built-in test runner.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  validateRequest, normalizePhone, blockTimes, slotId, isActiveSlot, desiredBlocks, eligibleBarbers,
  verifyPaymongoSignature, phNow, startMs, smsText, emailContent, cleanBday
} from '../src/core.js';

const info = {
  shop: { name: 'REAL Barbers', address: 'Antipolo', phone: '0906 567 4507' },
  policy: { deposit: 200, holdMinutes: 15, leadMinutes: 60, bookAheadDays: 30, step: 30 },
  hours: [0, 1, 2, 3, 4, 5, 6].map(d => ({ d, open: '09:00', close: '20:00', closed: d === 1 })),
  services: [
    { id: 'cut', name: 'Deluxe Haircut', price: 399, mins: 60, group: 'him', active: true },
    { id: 'beard', name: 'Beard Sculpting', price: 230, mins: 30, group: 'him', active: true },
    { id: 'blow', name: 'Blow Dry', price: 230, mins: 60, group: 'her', active: true },
    { id: 'old', name: 'Old', price: 1, mins: 30, group: 'him', active: false }
  ],
  barbers: [
    { id: 'rey', name: 'Reymart', days: [0, 2, 3, 4, 5, 6], groups: ['him'], chair: 1 },
    { id: 'lyn', name: 'Lyndon', days: [0, 2, 3, 4, 5, 6], groups: ['him'], chair: 2 },
    { id: 'dave', name: 'Dave', days: [0, 2, 3, 4, 5, 6], groups: ['her'], chair: 3 }
  ]
};
// Wed 4 Nov 2026, 10:00 PH time
const NOW = Date.parse('2026-11-04T10:00:00+08:00');
const base = { name: 'Juan', phone: '0917 123 4567', email: 'juan@example.com', consent: true, serviceIds: ['cut'], date: '2026-11-05', time: '14:00' };

test('phone numbers normalise to 09XXXXXXXXX', () => {
  assert.equal(normalizePhone('+63 917 123 4567'), '09171234567');
  assert.equal(normalizePhone('639171234567'), '09171234567');
  assert.equal(normalizePhone('9171234567'), '09171234567');
  assert.equal(normalizePhone('12345'), '');
});

test('PH time helpers', () => {
  assert.deepEqual(phNow(NOW), { date: '2026-11-04', min: 600, time: '10:00' });
  assert.equal(startMs('2026-11-04', '10:00'), NOW);
});

test('valid request picks eligible barbers and blocks', () => {
  const v = validateRequest(info, { ...base, serviceIds: ['cut', 'beard'] }, NOW);
  assert.equal(v.ok, true);
  assert.equal(v.mins, 90);
  assert.deepEqual(v.times, ['14:00', '14:30', '15:00']);
  assert.deepEqual(v.barbers, ['rey', 'lyn']);
});

test('request rules', () => {
  const bad = (patch, msg) => { const v = validateRequest(info, { ...base, ...patch }, NOW); assert.equal(v.ok, false, msg); return v.error; };
  bad({ consent: false }, 'consent');
  bad({ email: 'nope' }, 'email');
  bad({ email: '' }, 'email is required');
  { const v = validateRequest(info, { ...base, first: ' Juan ', last: 'Dela  Cruz' }, NOW); assert.equal(v.ok, true); assert.equal(v.name, 'Juan Dela Cruz'); assert.equal(v.last, 'Dela Cruz'); }
  bad({ serviceIds: ['old'] }, 'inactive service');
  bad({ serviceIds: ['cut', 'blow'] }, 'mixed groups');
  bad({ date: '2026-11-09' }, 'closed Monday');
  bad({ time: '19:30' }, 'runs past closing');
  bad({ time: '14:15' }, 'off-grid');
  bad({ date: '2026-11-04', time: '10:30' }, 'inside lead time');
  bad({ date: '2026-12-20' }, 'too far ahead');
  bad({ barberId: 'dave' }, 'barber cannot do men’s cut');
  assert.equal(validateRequest(info, { ...base, date: '2026-11-04', time: '11:00' }, NOW).ok, true);
});

test('eligible barbers respect days and groups', () => {
  assert.deepEqual(eligibleBarbers(info, [info.services[2]], '2026-11-05', ''), ['dave']);
  assert.deepEqual(eligibleBarbers(info, [info.services[0]], '2026-11-05', 'lyn'), ['lyn']);
});

test('slot helpers', () => {
  assert.deepEqual(blockTimes('09:00', 60, 30), ['09:00', '09:30']);
  assert.equal(slotId('rey', '2026-11-05', '09:30'), 'rey_20261105_0930');
  assert.equal(isActiveSlot({ state: 'held', holdUntil: NOW + 1 }, NOW), true);
  assert.equal(isActiveSlot({ state: 'held', holdUntil: NOW - 1 }, NOW), false);
  assert.equal(isActiveSlot({ state: 'booked' }, NOW), true);
  const appt = { status: 'booked', source: 'phone', barberId: 'rey', date: '2026-11-05', time: '09:00', serviceIds: ['cut'] };
  assert.deepEqual(desiredBlocks(appt, info), ['rey_20261105_0900', 'rey_20261105_0930']);
  assert.deepEqual(desiredBlocks({ ...appt, status: 'cancelled' }, info), []);
  assert.deepEqual(desiredBlocks({ ...appt, source: 'walk-in' }, info), []);
});

test('PayMongo signature check', () => {
  const secret = 'whsk_test', body = '{"data":{"id":"evt_1"}}', t = Math.floor(NOW / 1000);
  const sig = crypto.createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
  assert.deepEqual(verifyPaymongoSignature(`t=${t},te=${sig},li=`, body, secret, { now: NOW }), { ok: true, livemode: false });
  assert.deepEqual(verifyPaymongoSignature(`t=${t},te=,li=${sig}`, body, secret, { now: NOW }), { ok: true, livemode: true });
  assert.equal(verifyPaymongoSignature(`t=${t},te=${sig},li=`, body + ' ', secret, { now: NOW }).ok, false);
  assert.equal(verifyPaymongoSignature(`t=${t},te=${sig},li=`, body, 'other', { now: NOW }).ok, false);
  assert.equal(verifyPaymongoSignature(`t=${t - 3600},te=${sig},li=`, body, secret, { now: NOW }).ok, false);
});

test('messages', () => {
  const b = { code: 'AB12CD', name: 'Juan', date: '2026-11-05', time: '14:00', barberName: 'Reymart', serviceNames: ['Deluxe Haircut'] };
  const sms = smsText('confirmed', b, info);
  assert.match(sms, /Thu 5 Nov, 2:00 PM/);
  assert.doesNotMatch(sms, /https?:/);
  assert.ok(!/^TEST/i.test(sms));
  const mail = emailContent('confirmed', b, info, 'https://x.web.app/booking.html?id=1&t=2');
  assert.match(mail.subject, /Booking confirmed/);
  assert.match(mail.html, /booking\.html\?id=1&amp;t=2/);
});

import { windowOf, parseSlotId, waitlistMatches } from '../src/core.js';
test('waitlist helpers', () => {
  assert.equal(windowOf('09:30'), 'morning');
  assert.equal(windowOf('13:00'), 'afternoon');
  assert.equal(windowOf('18:30'), 'evening');
  assert.deepEqual(parseSlotId('rey_20261105_1430'), { barberId: 'rey', date: '2026-11-05', time: '14:30' });
  assert.deepEqual(parseSlotId('a_b_20261105_0900'), { barberId: 'a_b', date: '2026-11-05', time: '09:00' });
  const slot = { barberId: 'rey', time: '14:30' };
  assert.equal(waitlistMatches({ barberId: '', window: 'any' }, slot), true);
  assert.equal(waitlistMatches({ barberId: 'lyn', window: 'any' }, slot), false);
  assert.equal(waitlistMatches({ barberId: 'rey', window: 'morning' }, slot), false);
  assert.equal(waitlistMatches({ barberId: 'rey', window: 'afternoon' }, slot), true);
});
test('trim reminder and slot-opened messages', () => {
  const p = { name: 'Juan dela Cruz', date: '2026-11-06', time: '14:30', barberName: 'Reymart' };
  for (const k of ['rebook', 'slot_open']) {
    const sms = smsText(k, p, info);
    assert.ok(sms.length > 20 && !/https?:/.test(sms), k);
    assert.ok(!/^TEST/i.test(sms));
    const mail = emailContent(k, p, info, 'https://x.web.app/#book');
    assert.match(mail.html, /Book now/);
  }
  assert.match(smsText('rebook', p, info), /Hi Juan, it's been 4 weeks/);
  assert.match(smsText('slot_open', p, info), /Fri 6 Nov at 2:30 PM with Reymart/);
});

test('men pick one Deluxe or Regular haircut, plus add-ons, with the right barbers', () => {
  const t = {
    ...info,
    services: [
      { id: 'dlx', name: 'Deluxe Haircut', price: 399, mins: 60, group: 'him', kind: 'base', tier: 'deluxe', active: true },
      { id: 'bl1', name: 'BL1 · Deluxe + Beard', price: 600, mins: 60, group: 'him', kind: 'base', tier: 'deluxe', includes: ['beard'], active: true },
      { id: 'reg', name: 'Regular Haircut', price: 249, mins: 60, group: 'him', kind: 'base', tier: 'regular', active: true },
      { id: 'beard', name: 'Beard Sculpting', price: 230, mins: 30, group: 'him', kind: 'extra', active: true },
      { id: 'blow', name: 'Blow Dry', price: 230, mins: 60, group: 'her', active: true }
    ],
    barbers: [
      { id: 'lyndon', groups: ['him'], tiers: ['deluxe'], days: [0, 1, 2, 3, 4, 5, 6] },
      { id: 'mac', groups: ['him'], tiers: ['regular'], days: [0, 1, 2, 3, 4, 5, 6] },
      { id: 'dave', groups: ['her'], days: [0, 1, 2, 3, 4, 5, 6] }
    ]
  };
  const go = ids => validateRequest(t, { ...base, serviceIds: ids }, NOW);
  assert.deepEqual(go(['dlx', 'beard']).barbers, ['lyndon']);
  assert.deepEqual(go(['reg', 'beard']).barbers, ['mac']);
  assert.match(go(['beard']).error, /haircut first/);
  assert.match(go(['dlx', 'reg']).error, /only one haircut/);
  assert.match(go(['bl1', 'beard']).error, /already part of BL1/);
  assert.match(validateRequest(t, { ...base, serviceIds: ['reg'], barberId: 'lyndon' }, NOW).error, /doesn’t do that haircut/);
  assert.equal(go(['blow']).ok, true); // women's services have no haircut rule
});

test('no online booking starts after the last booking time (7:00 PM by default)', () => {
  const t = { ...info, hours: [0, 1, 2, 3, 4, 5, 6].map(d => ({ d, open: '09:00', close: '20:00' })), services: [{ id: 'cut', name: 'Eyebrows', price: 120, mins: 15, group: 'him', active: true }], barbers: [{ id: 'mac', groups: ['him'], days: [0, 1, 2, 3, 4, 5, 6] }] };
  const at = time => validateRequest(t, { ...base, serviceIds: ['cut'], barberId: '', time }, NOW);
  assert.equal(at('19:00').ok, true);
  assert.match(at('19:30').error, /last booking of the day starts at 7:00 PM/);
  assert.equal(validateRequest({ ...t, policy: { lastBooking: '' } }, { ...base, serviceIds: ['cut'], barberId: '', time: '19:00' }, NOW).ok, true);
});

test('bookings start on the hour, and phone bookings at :30 block the hours they touch', () => {
  const t = { ...info, policy: { ...info.policy, step: undefined } }; delete t.policy.step;
  assert.equal(validateRequest(t, { ...base, time: '14:00' }, NOW).ok, true);
  assert.match(validateRequest(t, { ...base, time: '14:30' }, NOW).error, /listed times/);
  assert.deepEqual(blockTimes('10:00', 45, 60), ['10:00']);
  assert.deepEqual(blockTimes('10:00', 90, 60), ['10:00', '11:00']);
  assert.deepEqual(blockTimes('10:30', 45, 60), ['10:00', '11:00']);
});

test('"Book again" link keeps the same services and barber, dropping anything no longer offered', async () => {
  const { rebookLink } = await import('../src/core.js');
  const inf = { services: [{ id: 'h1' }, { id: 'h6' }, { id: 'old', active: false }], barbers: [{ id: 'lyndon' }, { id: 'left', active: false }] };
  assert.equal(rebookLink('https://r3albarbers.com/', { serviceIds: ['h1', 'h6'], barberId: 'lyndon' }, inf), 'https://r3albarbers.com/?svc=h1,h6&barber=lyndon#book');
  assert.equal(rebookLink('https://x.app', { lines: [{ kind: 'service', ref: 'h1' }, { kind: 'product', ref: 'p' }, { kind: 'service', ref: 'old' }], barberId: 'left' }, inf), 'https://x.app/?svc=h1#book');
  assert.equal(rebookLink('.', {}, inf), './#book');
});

import { promoCheck, cleanCode, validProofImage } from '../src/core.js';
test('promo codes: percent, amount, expiry, limits', () => {
  assert.deepEqual(promoCheck({ kind: 'percent', value: 10 }, 399, '2026-11-13'), { ok: true, off: 39, label: '10% off' });
  assert.equal(promoCheck({ kind: 'amount', value: 500 }, 399, '2026-11-13').off, 399);
  assert.equal(promoCheck({ kind: 'amount', value: 50, expires: '2026-11-01' }, 399, '2026-11-13').ok, false);
  assert.equal(promoCheck({ kind: 'amount', value: 50, maxUses: 5, uses: 5 }, 399, '2026-11-13').ok, false);
  assert.equal(promoCheck({ kind: 'amount', value: 50, active: false }, 399, '2026-11-13').ok, false);
  assert.equal(promoCheck({ kind: 'amount', value: 50, minSpend: 500 }, 399, '2026-11-13').ok, false);
  assert.equal(cleanCode(' real-10 '), 'REAL10');
});
test('payment screenshots must be small images', () => {
  assert.equal(validProofImage('data:image/jpeg;base64,AAAA'), true);
  assert.equal(validProofImage('data:text/html;base64,AAAA'), false);
  assert.equal(validProofImage('data:image/jpeg;base64,' + 'A'.repeat(900000)), false);
});

test('cleanBday keeps a valid month-day and drops anything else', () => {
  assert.equal(cleanBday('3-7'), '03-07');
  assert.equal(cleanBday('02-29'), '02-29');
  assert.equal(cleanBday('02-30'), '');
  assert.equal(cleanBday('13-01'), '');
  assert.equal(cleanBday('0-5'), '');
  assert.equal(cleanBday(''), '');
});

test('receipts show the client only what they paid, never commission', async () => {
  const { receiptView, receiptSms } = await import('../src/core.js');
  const info = { shop: { name: 'REAL Barbers', loyaltyEvery: 10 } };
  const r = receiptView('s1', { date: '2026-11-16', time: '14:00', name: 'Juan Dela Cruz', customerId: 'c1', lines: [{ name: 'Deluxe Haircut', qty: 1, price: 399, ref: 'h1' }],
    total: 399, depositCredit: 200, method: 'Cash', commission: 199, rate: 50 }, info, 'Reymart', 4);
  assert.equal(r.paidAtShop, 199);
  assert.equal(r.commission, undefined);
  assert.equal(r.loyalty.every, 10); assert.equal(r.loyalty.visits, 4); assert.equal(r.loyalty.midAt, 0);
  const t = receiptSms(r, info);
  assert.match(t, /Deluxe Haircut P399/); assert.match(t, /paid P199 Cash \+ P200 deposit/); assert.doesNotMatch(t, /http/);
  assert.equal(receiptView('s2', { name: 'Walk-in', lines: [] }, info).name, '');
});

test('client account shows bookings, paid visits with receipts, loyalty and book-again', async () => {
  const { accountView, queueItems } = await import('../src/core.js');
  const info = { shop: { loyaltyEvery: 5 }, services: [{ id: 'h1', name: 'Deluxe Haircut', mins: 60 }], barbers: [{ id: 'rey', name: 'Reymart' }] };
  const v = accountView({ phone: '09170000100', today: '2026-11-16', info,
    customers: [{ id: 'c0', name: 'Marco Reyes', birthday: '11-16' }],
    appts: [{ id: 'a1', token: 'tk', date: '2026-11-18', time: '10:00', status: 'booked', serviceIds: ['h1'], barberId: 'rey' }, { id: 'a0', date: '2026-11-01', time: '10:00', status: 'done', serviceIds: ['h1'] }],
    sales: [{ id: 's1', customerId: 'c0', date: '2026-11-01', time: '10:30', lines: [{ kind: 'service', ref: 'h1', name: 'Deluxe Haircut', qty: 1 }], barberId: 'rey', total: 399, rtoken: 'rt', commission: 199 }] });
  assert.equal(v.name, 'Marco Reyes');
  assert.equal(v.upcoming.length, 1); assert.equal(v.upcoming[0].barberName, 'Reymart');
  assert.deepEqual(v.visits[0].receipt, { id: 's1', t: 'rt' }); assert.equal(v.visits[0].commission, undefined);
  assert.deepEqual(v.again, { svc: ['h1'], barber: 'rey' });
  assert.equal(v.loyalty.visits, 1);
  const q = queueItems([{ date: '2026-11-16', status: 'waiting', time: '09:40', serviceIds: ['h1'], name: 'Secret' }, { date: '2026-11-16', status: 'done', time: '09:00' }], info, '2026-11-16');
  assert.equal(q.items.length, 1); assert.equal(q.items[0].m, 60); assert.equal(JSON.stringify(q).includes('Secret'), false);
});

test('no down payment for junior barbers, including "any available" when only juniors can do it', async () => {
  const { depositFor } = await import('../src/core.js');
  const info = { policy: { deposit: 200 }, barbers: [{ id: 'rey', tiers: ['deluxe'], groups: ['him'] }, { id: 'jay', tiers: ['regular'], groups: ['him'], noDeposit: true }] };
  const regular = [{ id: 'h9', group: 'him', tier: 'regular' }], deluxe = [{ id: 'h1', group: 'him', tier: 'deluxe' }];
  assert.equal(depositFor(info, 'jay', regular), 0);
  assert.equal(depositFor(info, 'rey', deluxe), 200);
  assert.equal(depositFor(info, '', regular), 0);
  assert.equal(depositFor(info, '', deluxe), 200);
  // any available where a senior and a junior could both do it: no down payment (only seniors take one)
  const both = { ...info, barbers: [...info.barbers, { id: 'lyn', tiers: ['regular', 'deluxe'], groups: ['him'] }] };
  assert.equal(depositFor(both, '', regular), 0);
});

test('late limit and refund depend on whether the booking has a down payment', async () => {
  const { lateLimit, refundOnCancel, cleanOptions, withOption } = await import('../src/core.js');
  const pol = { lateMinutes: 5, lateMinutesDeposit: 20, cancelHours: 48 };
  const senior = { deposit: { amount: 200, status: 'paid' }, startAt: Date.now() + 72 * 3600e3 }, junior = { deposit: { amount: 0, status: 'none' } };
  assert.equal(lateLimit(senior, pol), 20); assert.equal(lateLimit(junior, pol), 5);
  assert.equal(refundOnCancel(senior, pol), true);
  assert.equal(refundOnCancel({ ...senior, startAt: Date.now() + 24 * 3600e3 }, pol), false);
  assert.equal(refundOnCancel(junior, pol), false);
  const info = { services: [{ id: 'n1', name: 'Manicure', price: 160, options: [{ id: 'reg', name: 'Regular polish', add: 30 }] }] };
  assert.deepEqual(cleanOptions(info, ['n1'], { n1: 'reg', x: 'y' }), { n1: 'reg' });
  assert.deepEqual(cleanOptions(info, ['n1'], { n1: 'fake' }), {});
  const s = withOption(info.services[0], { n1: 'reg' }); assert.equal(s.price, 190); assert.equal(s.name, 'Manicure + Regular polish');
});

test('a barber on leave is not offered that day, and 0-minute add-ons fit in the hour', async () => {
  const { eligibleBarbers } = await import('../src/core.js');
  const info = { barbers: [{ id: 'v', days: [0, 1, 2, 3, 4, 5, 6], groups: ['him'], tiers: ['regular'], off: ['2026-12-01'] }] };
  const svc = [{ id: 'h9', group: 'him', tier: 'regular' }];
  assert.deepEqual(eligibleBarbers(info, svc, '2026-12-01'), []);
  assert.deepEqual(eligibleBarbers(info, svc, '2026-12-02'), ['v']);
});

test('late fines: 9:01 is late, each started 15 minutes costs the rate', async () => {
  const { lateFine, lateRateOf } = await import('../src/core.js');
  assert.deepEqual(lateFine('09:00', '09:00', 50), { mins: 0, blocks: 0, fine: 0 });
  assert.deepEqual(lateFine('08:40', '09:00', 50), { mins: 0, blocks: 0, fine: 0 });
  assert.equal(lateFine('09:01', '09:00', 15).fine, 15);
  assert.equal(lateFine('09:15', '09:00', 15).fine, 15);
  assert.equal(lateFine('09:16', '09:00', 15).fine, 30);
  assert.equal(lateFine('09:31', '09:00', 50).fine, 150);
  assert.equal(lateRateOf({ role: 'barber', tiers: ['deluxe'] }), 50);
  assert.equal(lateRateOf({ role: 'barber', tiers: ['regular'] }), 15);
  assert.equal(lateRateOf({ role: 'reception' }), 0);
  assert.equal(lateRateOf({ role: 'reception', lateFine: 20 }), 20);
});

test('client coupons: live until used or expired, labels, shown on My visits', async () => {
  const { couponLive, couponLabel, accountView } = await import('../src/core.js');
  assert.equal(couponLive({ kind: 'amount', value: 100 }, '2026-11-21'), true);
  assert.equal(couponLive({ kind: 'amount', value: 100, used: true }, '2026-11-21'), false);
  assert.equal(couponLive({ kind: 'amount', value: 100, expires: '2026-11-20' }, '2026-11-21'), false);
  assert.equal(couponLabel({ kind: 'percent', value: 20 }), '20% off');
  assert.equal(couponLabel({ kind: 'service', svcId: 'h2' }, [{ id: 'h2', name: 'Hair Spa' }]), 'Free Hair Spa');
  assert.equal(couponLabel({ kind: 'amount', value: 1000 }), '₱1,000 off');
  const v = accountView({ phone: '09170000100', customers: [{ id: 'c1', name: 'Marco', coupons: [{ id: 'k1', kind: 'amount', value: 100, note: 'Sorry for the wait' }, { id: 'k2', kind: 'amount', value: 50, used: true }] }], appts: [], sales: [], info: { services: [], shop: {} }, today: '2026-11-21' });
  assert.deepEqual(v.coupons, [{ id: 'k1', label: '₱100 off', note: 'Sorry for the wait', expires: '' }]);
});

test('owner two-step: where the code went is shown masked', async () => {
  const { maskEmail, maskPhone } = await import('../src/core.js');
  assert.equal(maskEmail('alex.reyes@gmail.com'), 'al••••••@gmail.com');
  assert.equal(maskEmail('al@x.com'), 'al•@x.com');
  assert.equal(maskEmail('nope'), '');
  assert.equal(maskPhone('09171234567'), '0917 ••• 4567');
  assert.equal(maskPhone(''), '');
});

test('split bill on the receipt: each part with its method', async () => {
  const { payLabel, receiptView } = await import('../src/core.js');
  assert.equal(payLabel({ method: 'GCash' }), 'GCash');
  assert.equal(payLabel({ method: 'Split', split: [{ m: 'Cash', amt: 200 }, { m: 'GCash', amt: 1150.5 }] }), 'Cash ₱200 + GCash ₱1,150.5');
  const r = receiptView('s1', { date: '2026-11-23', time: '10:00', total: 399, method: 'Split', split: [{ m: 'Cash', amt: 100 }, { m: 'GCash', amt: 299 }], lines: [] }, { shop: {} });
  assert.equal(r.method, 'Cash ₱100 + GCash ₱299');
  assert.equal(r.paidAtShop, 399);
});

test('system evaluation: answers are checked before saving', async () => {
  const { cleanEvaluation } = await import('../src/core.js');
  const answers = Object.fromEntries(['fs1', 'fs2', 'fs3', 'pe1', 'pe2', 'pe3', 'us1', 'us2', 'us3', 're1'].map(k => [k, 4]));
  assert.equal(cleanEvaluation({ group: 'client', answers, consent: true }).ok, true);
  assert.equal(cleanEvaluation({ group: 'hacker', answers, consent: true }).ok, false);
  assert.equal(cleanEvaluation({ group: 'client', answers }).ok, false); // no consent
  assert.equal(cleanEvaluation({ group: 'client', answers: { fs1: 5 }, consent: true }).ok, false); // too few
  const r = cleanEvaluation({ group: 'it', answers: { ...answers, se1: 5, fs1: 9, bad_key: 5, 'x1': '3' }, name: 'A'.repeat(99), comment: 'ok\u0007', consent: true });
  assert.equal(r.rec.answers.fs1, undefined); assert.equal(r.rec.answers.bad_key, undefined); assert.equal(r.rec.answers.x1, undefined);
  assert.equal(r.rec.name.length, 60); assert.equal(r.rec.comment, 'ok');
});

test('staff shifts: bookings only inside each person’s shift; juniors stop 2 hours before the end', async () => {
  const { validateRequest, eligibleBarbers, shiftOf, hoursFor, shiftStartOf } = await import('../src/core.js');
  const info = { policy: { onlineBooking: true, leadMinutes: 0, step: 60 }, hours: [0, 1, 2, 3, 4, 5, 6].map(d => ({ d, open: '09:00', close: '20:00' })),
    specialHours: [{ date: '2027-12-24', open: '09:00', close: '15:00' }, { date: '2027-12-25', closed: true }],
    services: [{ id: 'h9', name: 'Regular Haircut', price: 249, mins: 60, group: 'him', kind: 'base', tier: 'regular' }, { id: 'h1', name: 'Deluxe Haircut', price: 399, mins: 60, group: 'him', kind: 'base', tier: 'deluxe' }],
    barbers: [{ id: 'ed', name: 'Joe Ed', role: 'barber', tiers: ['regular'], shifts: { 1: ['09:00', '18:00'], 3: null } }, { id: 'angelo', name: 'Angelo', role: 'barber', tiers: ['deluxe'], shifts: { 1: ['10:00', '19:00'] } }] };
  const base = { name: 'A', phone: '09171234567', email: 'a@b.co', consent: true };
  const at = (svc, b, date, time) => validateRequest(info, { ...base, serviceIds: [svc], barberId: b, date, time }, Date.parse('2027-12-01T00:00:00+08:00'));
  assert.equal(at('h9', 'ed', '2027-12-06', '16:00').ok, true);  // Monday 9–6: last booking 4 PM
  assert.equal(at('h9', 'ed', '2027-12-06', '17:00').ok, false); // the last hour is for walk-ins
  assert.equal(at('h9', 'ed', '2027-12-06', '09:00').ok, true);
  assert.equal(at('h1', 'angelo', '2027-12-06', '18:00').ok, true); // senior: until the shift ends
  assert.equal(at('h1', 'angelo', '2027-12-06', '09:00').ok, false); // before his shift
  assert.equal(at('h9', 'ed', '2027-12-08', '10:00').ok, false); // Wednesday: day off
  assert.equal(eligibleBarbers(info, info.services.slice(0, 1), '2027-12-08').length, 0);
  assert.equal(hoursFor(info, '2027-12-24').close, '15:00'); assert.equal(hoursFor(info, '2027-12-25').closed, true);
  assert.equal(at('h9', 'ed', '2027-12-25', '10:00').ok, false);
  assert.deepEqual(shiftOf(info.barbers[0], '2027-12-06'), { start: '09:00', end: '18:00' });
  assert.equal(shiftStartOf(info.barbers[1], {}, '2027-12-06'), '10:00'); // late from 10:01 on a 10–7 day
});

test('loyalty: visit 6 gets 20% off, visit 12 is a free Regular Haircut', async () => {
  const { loyaltyPlan, loyaltyReward, loyaltyFor } = await import('../src/core.js');
  const info = { shop: { loyaltyEvery: 12, loyaltyMidAt: 6, loyaltyMidPct: 20, loyaltyFreeService: 'h9' }, services: [{ id: 'h9', name: 'Regular Haircut' }] };
  const L = loyaltyPlan(info.shop, info.services);
  assert.equal(loyaltyReward(L, 5), null); assert.equal(loyaltyReward(L, 6).value, 20); assert.equal(loyaltyReward(L, 12).kind, 'free');
  assert.equal(loyaltyReward(L, 18).kind, 'percent'); assert.equal(loyaltyReward(L, 24).label, 'free Regular Haircut');
  assert.equal(loyaltyFor(info, 11).nextFree, true); assert.equal(loyaltyFor(info, 4).nextFree, false);
  assert.equal(loyaltyPlan({ loyaltyEvery: 0 }), null);
});

test('Google reviews: only what the website shows, with Google’s attribution', async () => {
  const { googleReviewsView } = await import('../src/core.js');
  const v = googleReviewsView({ rating: 4.9, userRatingCount: 52, googleMapsUri: 'https://maps.google.com/?cid=1', reviews: [
    { rating: 5, text: { text: 'Great cut', languageCode: 'en' }, originalText: { text: 'Great cut', languageCode: 'en' }, relativePublishTimeDescription: '2 weeks ago', authorAttribution: { displayName: 'Juan Dela Cruz', uri: 'https://maps.google.com/contrib/1', photoUri: 'https://lh3.googleusercontent.com/a' }, googleMapsUri: 'https://maps.google.com/r/1' },
    { rating: 4, text: { text: 'Very good', languageCode: 'en' }, originalText: { text: 'Napakahusay', languageCode: 'tl' }, authorAttribution: {} } ] });
  assert.equal(v.ok, true); assert.equal(v.rating, 4.9); assert.equal(v.count, 52); assert.equal(v.reviews.length, 2);
  assert.equal(v.reviews[0].author, 'Juan Dela Cruz'); assert.equal(v.reviews[0].photo, 'https://lh3.googleusercontent.com/a'); assert.equal(v.reviews[0].translated, false);
  assert.equal(v.reviews[1].translated, true); assert.equal(v.reviews[1].original, 'Napakahusay'); assert.equal(v.reviews[1].author, 'Google user');
  assert.deepEqual(googleReviewsView({}).reviews, []);
});

test('roleOf: no role means owner, an unknown role gets the least access', () => {
  assert.equal(roleOf({}), 'owner');
  assert.equal(roleOf({ role: 'desk' }), 'desk');
  assert.equal(roleOf({ role: 'staff' }), 'staff');
  assert.equal(roleOf({ role: 'toString' }), 'staff');
  assert.equal(roleOf({ role: 'Owner' }), 'staff');
  assert.equal(roleOf({ role: null }), 'staff');
});

test('purchase order: email lists the items and total; the text stays short', async () => {
  const { poEmail, poSms, payslipEmail, shiftOf } = await import('../src/core.js');
  const info = { shop: { name: 'REAL Barbers', address: 'Antipolo', phone: '0917 000 0000' } };
  const po = { no: 'PO-0003', date: '2026-12-08', expected: '2026-12-10', items: [{ name: 'Razor blades', qty: 3, cost: 450, unit: 'boxes' }, { name: 'Skip me', qty: 0 }] };
  const m = poEmail(po, { contact: 'Joy' }, info);
  assert.match(m.subject, /PO-0003/); assert.match(m.html, /Razor blades/); assert.match(m.html, /1,350\.00/); assert.doesNotMatch(m.html, /Skip me/);
  assert.ok(poSms(po, {}, info).length <= 450); assert.match(poSms(po, {}, info), /Razor blades x3/);
  const p = payslipEmail({ name: 'Vince', from: '2026-11-16', to: '2026-11-30', base: 1000, comm: 5000, svc: 10000, rate: 50, tips: 0, gross: 6000, fines: 0, adv: [], gov: { sss: 150, ph: 125, hdmf: 100, ee: 375 }, net: 5625, paidOn: '2026-12-01' }, info);
  assert.match(p.html, /SSS/); assert.match(p.html, /5,625\.00/);
  assert.equal(shiftOf({ shifts: { 1: ['09:00', '18:00'] }, dates: { '2026-12-14': null } }, '2026-12-14'), null);
});

test('password reset email: branded, names the address, escapes, links to the shop page', async () => {
  const { resetEmail } = await import('../src/core.js');
  const link = 'https://realbarbers-4b11f.web.app/r3al-hq-7m2k/reset.html?code=abc_123';
  const r = resetEmail({ name: 'Alex Cabang', email: 'r3albarbers@gmail.com', link, site: 'https://realbarbers-4b11f.web.app', info: { shop: { name: 'REAL Barbers', wordmark: 'R3AL BARBERS', address: 'Antipolo' } } });
  assert.match(r.subject, /REAL Barbers: set a new password/);
  assert.match(r.html, /Hi Alex,/); assert.match(r.html, /r3albarbers@gmail\.com/); assert.ok(r.html.includes(link));
  assert.match(r.html, /1 hour/); assert.match(r.html, /logo-192\.png/); assert.match(r.text, /reset\.html\?code=abc_123/);
  const x = resetEmail({ name: '<b>x</b>', email: 'a@b.co', link, info: {} });
  assert.ok(!x.html.includes('<b>x</b>'));
});

test('texts start with the registered sender name', async () => {
  const { withSender } = await import('../src/providers.js');
  assert.equal(withSender('R3ALBarbers', 'REAL Barbers: Hi Marco, your booking is confirmed.'), 'R3ALBarbers: Hi Marco, your booking is confirmed.');
  assert.equal(withSender('R3ALBarbers', 'CORRECTED receipt 123'), 'R3ALBarbers: CORRECTED receipt 123');
  assert.equal(withSender('R3ALBarbers', 'R3ALBarbers: already'), 'R3ALBarbers: already');
  assert.equal(withSender('', 'REAL Barbers: Hi'), 'REAL Barbers: Hi');
  assert.equal(withSender('R3ALBarbers', 'Code: 123456 is yours'), 'R3ALBarbers: Code: 123456 is yours');
});

