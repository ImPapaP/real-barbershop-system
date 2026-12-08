// Unit tests for payment fees, VAT, government contributions and the Excel/CSV import. Run: node --test tests/unit/*.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { feeFor, feesOf, surchargeOf, onlineFeeOf, vatOf, seniorDiscount, sssMsc, govFor, govSlip, slipNet } from '../../public/assets/dash/calc.js';
import { readCsv } from '../../public/assets/xlsx.js';
import { shiftOf, worksOn, shiftStartOf } from '../../public/assets/shared.js';

test('payment fees: percent plus fixed, only on the part paid that way', () => {
  assert.equal(feeFor(1000, { pct: 3.125, fixed: 13.39 }), 44.64);
  assert.equal(feeFor(0, { pct: 3 }), 0); assert.equal(feeFor(500, null), 0);
  const rates = { Card: { pct: 3, fixed: 0, client: true }, GCash: { pct: 2 } };
  assert.deepEqual(feesOf([['Cash', 300], ['GCash', 200]], rates), { byMethod: { GCash: 4 }, total: 4 });
  assert.equal(surchargeOf([['Card', 1000]], rates), 30); // client pays the card fee
  assert.equal(surchargeOf([['GCash', 1000]], rates), 0); // the shop pays the GCash fee
});
test('online down payments: PayMongo fee plus VAT on the fee; none for a GCash screenshot', () => {
  assert.equal(onlineFeeOf({ amount: 200, method: 'gcash' }), 5); // 2.23% of 200 = 4.46, + 12% VAT = 4.995
  assert.equal(onlineFeeOf({ amount: 200, method: 'gcash' }, true), 0);
});
test('VAT: prices include 12%; senior and PWD sales are exempt with 20% off the price without VAT', () => {
  assert.deepEqual(vatOf(112), { vatable: 100, vat: 12, exempt: 0 });
  assert.deepEqual(vatOf(112, true), { vatable: 0, vat: 0, exempt: 112 });
  assert.equal(seniorDiscount(112, true), 32); // 112 → 100 without VAT → 80 after 20%: 32 off
  assert.equal(seniorDiscount(112, false), 22.4); // non-VAT shop: plain 20%
});
test('SSS salary credit brackets (₱500 steps, ₱5,000 to ₱35,000)', () => {
  assert.deepEqual([4000, 5249.99, 5250, 13000, 34749, 34750, 90000].map(x => sssMsc(x)), [5000, 5000, 5500, 13000, 34500, 35000, 35000]);
  assert.equal(sssMsc(0), 0);
});
test('contributions at the floor and the ceiling match the published examples', () => {
  const lo = govFor(5000), hi = govFor(35000);
  assert.equal(lo.sss.ee, 250); assert.equal(lo.sss.er + lo.sss.ec, 510);
  assert.equal(hi.sss.ee, 1750); assert.equal(hi.sss.er + hi.sss.ec, 3530);
  assert.deepEqual(govFor(20000).ph, { ee: 500, er: 500 }); // PhilHealth 5% of 20,000, split equally
  assert.deepEqual(govFor(8000).ph, { ee: 250, er: 250 }); // the ₱10,000 floor
  assert.deepEqual(govFor(150000).ph, { ee: 2500, er: 2500 }); // the ₱100,000 ceiling
  assert.deepEqual([govFor(1500).hdmf, govFor(1501).hdmf, govFor(30000).hdmf], [{ ee: 15, er: 30 }, { ee: 30.02, er: 30.02 }, { ee: 200, er: 200 }]);
  assert.equal(govFor(0).ee, 0);
});

test('payslips: half of the month each cutoff, the second one trues up to the real month', () => {
  const a = govSlip({ half: 1, monthPay: 20000 }), b = govSlip({ half: 2, monthPay: 22000, before: a }), m = govFor(22000);
  assert.equal(a.sss, 500); assert.equal(round(a.sss + b.sss), m.sss.ee); assert.equal(round(a.ph + b.ph), m.ph.ee); assert.equal(round(a.hdmf + b.hdmf), m.hdmf.ee);
  assert.equal(round(a.er + b.er), m.er);
  const e1 = govSlip({ timing: 'end', half: 1, monthPay: 20000 }), e2 = govSlip({ timing: 'end', half: 2, monthPay: 20000 });
  assert.equal(e1.ee, 0); assert.equal(e2.ee, govFor(20000).ee);
  assert.equal(slipNet({ base: 1000, comm: 500, gov: 300 }).net, 1200);
});
const round = n => Math.round(n * 100) / 100;
test('CSV import: quotes, commas inside names and Windows line endings', () => {
  assert.deepEqual(readCsv('\uFEFFName,Mobile\r\n"Dela Cruz, Juan",0917\n"Say ""hi""",x'), [['Name', 'Mobile'], ['Dela Cruz, Juan', '0917'], ['Say "hi"', 'x']]);
});
test('one-day schedule changes: extra day, day off and the new start time', () => {
  const b = { shifts: { 1: ['09:00', '18:00'] }, dates: { '2026-12-14': null, '2026-12-16': ['12:00', '20:00'] }, off: ['2026-12-21'] };
  assert.equal(shiftOf(b, '2026-12-14'), null); // Monday made a day off
  assert.deepEqual(shiftOf(b, '2026-12-16'), { start: '12:00', end: '20:00' }); // Wednesday extra day
  assert.deepEqual(shiftOf(b, '2026-12-07'), { start: '09:00', end: '18:00' }); // a normal Monday
  assert.equal(worksOn(b, '2026-12-21'), false); // on leave
  assert.equal(shiftStartOf(b, {}, '2026-12-16'), '12:00');
});
