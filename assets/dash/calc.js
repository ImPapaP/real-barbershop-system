// Dashboard · Money math with no screen or database code, so it can be tested on its own (tests/unit).
// Checkout totals, split bills, payment methods and payroll cutoffs.
import { pad, sum } from '../shared.js';

export const round2 = n => Math.round(n * 100) / 100;
export const num = v => { const n = parseFloat(String(v).replace(/,/g, '')); return isFinite(n) ? n : 0; };

// ---------- checkout ----------
export function posTotals(p) {
  const svc = sum(p.lines.filter(l => l.kind === 'service'), l => l.price * l.qty), prod = sum(p.lines.filter(l => l.kind === 'product'), l => l.price * l.qty);
  const disc = Math.min(num(p.discount), svc + prod), tip = Math.max(0, num(p.tip));
  const total = round2(svc + prod - disc + tip), deposit = Math.min(p.deposit || 0, total);
  return { svc, prod, sub: svc + prod, disc, tip, total, deposit, collect: round2(total - deposit) };
}

// A split bill: the cash part is typed in, the rest goes to the other method. Both parts must be more than zero.
export function splitOf(p, T, fmt = n => `₱${n}`) {
  const total = round2(T.collect), cash = round2(num(p.splitCash)), rest = round2(total - cash);
  if (!(total > 0)) return { ok: false, cash: 0, rest: 0, why: 'Nothing to collect, so there is nothing to split.' };
  if (!(cash > 0)) return { ok: false, cash: 0, rest: total, why: 'Type how much of the bill is paid in cash.' };
  if (rest <= 0) return { ok: false, cash, rest: 0, why: `The cash part must be less than ${fmt(total)}. For all cash, choose Cash.` };
  return { ok: true, cash, rest };
}

// How a sale was paid at the shop. A split bill (part cash, part GCash...) keeps its parts in sale.split: [{ m, amt }]
// and counts in each method, so the cash drawer and Close the day only count the cash part.
export const atShopOf = s => (s.total || 0) - (s.depositCredit || 0);
export const paidParts = s => s.split && s.split.length ? s.split.map(x => [x.m, Number(x.amt) || 0]) : [[s.method || 'Cash', atShopOf(s)]];
export const paidIn = (s, m) => paidParts(s).reduce((t, x) => t + (x[0] === m ? x[1] : 0), 0);
export const usedMethod = (s, m) => paidParts(s).some(x => x[0] === m);

// ---------- payroll cutoffs: 1st–15th and 16th–end of month, written 2026-11-1 / 2026-11-2 ----------
export const cutoffOf = d => `${d.slice(0, 7)}-${+d.slice(8, 10) <= 15 ? 1 : 2}`;
export function cutoffRange(c) { const ym = c.slice(0, 7), half = c.slice(8); const [y, m] = ym.split('-').map(Number), last = new Date(y, m, 0).getDate(); return half === '1' ? [`${ym}-01`, `${ym}-15`] : [`${ym}-16`, `${ym}-${pad(last)}`]; }
export function cutoffShift(c, n) { let [y, m] = c.slice(0, 7).split('-').map(Number), h = +c.slice(8); let k = (y * 12 + m - 1) * 2 + (h - 1) + n; return `${Math.floor(k / 24)}-${pad(Math.floor(k / 2) % 12 + 1)}-${k % 2 + 1}`; }
export const cutoffIdx = c => { const [y, m] = c.slice(0, 7).split('-').map(Number); return (y * 12 + m - 1) * 2 + (+c.slice(8) - 1); };
// what's left to pay on a payslip
export const slipNet = ({ base = 0, comm = 0, dep = 0, tips = 0, hol = 0, ot = 0, fines = 0, adv = [], gov = 0, tax = 0, extra = 0, less = 0 }) => { const gross = round2(base + comm + dep + tips + hol + ot + extra); return { gross, net: round2(gross - fines - round2(sum(adv, x => x.amount || 0)) - (gov || 0) - (tax || 0) - less) }; };

// ---------- payment fees ----------
// rates: { Card: { pct: 3.125, fixed: 13.39, client: false }, GCash: {...} }. client: true adds the fee to the client's bill.
export function feeFor(amount, rate) { if (!rate || !(amount > 0)) return 0; const f = amount * num(rate.pct) / 100 + num(rate.fixed); return f > 0 ? round2(f) : 0; }
// What the client pays on top (only methods set to "client pays"), worked out on the part paid that way.
export function surchargeOf(parts, rates) { return round2(parts.reduce((t, [m, amt]) => t + (rates && rates[m] && rates[m].client ? feeFor(amt, rates[m]) : 0), 0)); }
// What each payment method costs the shop on a sale: { byMethod: { Card: 25.9 }, total }
export function feesOf(parts, rates) {
  const byMethod = {}; let total = 0;
  for (const [m, amt] of parts) { const f = feeFor(amt, rates && rates[m]); if (f) { byMethod[m] = round2((byMethod[m] || 0) + f); total += f; } }
  return { byMethod, total: round2(total) };
}
// Online down payments through PayMongo (their published rates, before 12% VAT on the fee)
export const ONLINE_FEES = { gcash: { pct: 2.23 }, paymaya: { pct: 1.79 }, card: { pct: 3.125, fixed: 13.39 }, qrph: { pct: 1.34 }, grab_pay: { pct: 2.23 } };
// manual: paid by GCash screenshot straight to the shop's number (no PayMongo fee)
export const onlineFeeOf = (dep, manual, table = ONLINE_FEES) => { if (manual || !dep || !(dep.amount > 0)) return 0; const r = table[dep.method] || table.gcash; return round2(feeFor(dep.amount, r) * 1.12); };

// ---------- VAT (prices include 12% VAT) ----------
// A VAT-registered shop's receipt splits the sale (tips aside) into VATable sales and VAT. Sales to seniors and
// PWDs are VAT-exempt: the 20% discount comes off the price without VAT.
export const VAT_RATE = 0.12;
export function vatOf(amount, exempt) {
  const a = round2(Math.max(0, amount));
  if (exempt) return { vatable: 0, vat: 0, exempt: a };
  const vatable = round2(a / (1 + VAT_RATE)); return { vatable, vat: round2(a - vatable), exempt: 0 };
}
// Senior / PWD on a VAT-registered shop: the price without VAT, less 20%. Returns the discount amount.
export const seniorDiscount = (sub, vatShop) => round2(vatShop ? sub - sub / (1 + VAT_RATE) * 0.8 : sub * 0.2);

// ---------- government contributions (Philippines, 2025 onward) ----------
// SSS: 15% of the monthly salary credit (MSC) — employee 5%, employer 10% — MSC from ₱5,000 to ₱35,000 in ₱500 steps
//      (pay below ₱5,250 → ₱5,000 MSC), plus the employer's EC of ₱10 (MSC below ₱15,000) or ₱30.
// PhilHealth: 5% of monthly basic pay between ₱10,000 and ₱100,000, split equally.
// Pag-IBIG: employee 1% (pay ₱1,500 and below) or 2%, employer 2%, of pay up to ₱10,000 (₱200 each at most).
export const GOV = { sss: { floor: 5000, cap: 35000, step: 500, ee: 0.05, er: 0.10, ecAt: 15000, ecLow: 10, ecHigh: 30 }, ph: { rate: 0.05, floor: 10000, cap: 100000 }, hdmf: { cap: 10000, lowAt: 1500, eeLow: 0.01, ee: 0.02, er: 0.02 } };
export function sssMsc(pay, g = GOV.sss) { if (!(pay > 0)) return 0; return Math.min(g.cap, Math.max(g.floor, Math.floor((pay + g.step / 2) / g.step) * g.step)); }
export function govFor(pay, g = GOV) {
  const p = Math.max(0, Number(pay) || 0);
  if (!p) return { pay: 0, msc: 0, sss: { ee: 0, er: 0, ec: 0 }, ph: { ee: 0, er: 0 }, hdmf: { ee: 0, er: 0 }, ee: 0, er: 0 };
  const msc = sssMsc(p, g.sss), sss = { ee: round2(msc * g.sss.ee), er: round2(msc * g.sss.er), ec: msc < g.sss.ecAt ? g.sss.ecLow : g.sss.ecHigh };
  const phT = round2(Math.min(g.ph.cap, Math.max(g.ph.floor, p)) * g.ph.rate), ph = { ee: round2(phT / 2), er: round2(phT - round2(phT / 2)) };
  const hb = Math.min(g.hdmf.cap, p), hdmf = { ee: round2(hb * (p <= g.hdmf.lowAt ? g.hdmf.eeLow : g.hdmf.ee)), er: round2(hb * g.hdmf.er) };
  return { pay: p, msc, sss, ph, hdmf, ee: round2(sss.ee + ph.ee + hdmf.ee), er: round2(sss.er + sss.ec + ph.er + hdmf.er) };
}
// What one payslip deducts. timing 'split': half each cutoff (the 16th–end slip trues up to the real month);
// 'end': all of it on the 16th–end slip. half: 1 or 2. month: the month's pay (for half 1 with no fixed basis, this cutoff × 2).
// before: what the 1st–15th slip already took ({ sss, ph, hdmf } employee and employer amounts).
export function govSlip({ timing = 'split', half, monthPay, before = null }) {
  const G = govFor(monthPay), part = x => ({ sss: x.sss, ph: x.ph, hdmf: x.hdmf, erSss: x.erSss, erPh: x.erPh, erHdmf: x.erHdmf });
  const full = { sss: G.sss.ee, ph: G.ph.ee, hdmf: G.hdmf.ee, erSss: round2(G.sss.er + G.sss.ec), erPh: G.ph.er, erHdmf: G.hdmf.er };
  let out;
  if (timing === 'end') out = half === 1 ? { sss: 0, ph: 0, hdmf: 0, erSss: 0, erPh: 0, erHdmf: 0 } : full;
  else if (half === 1) out = Object.fromEntries(Object.entries(full).map(([k, v]) => [k, round2(v / 2)]));
  else { const b = before || {}; out = Object.fromEntries(Object.entries(full).map(([k, v]) => [k, round2(Math.max(0, v - (b[k] || 0)))])); }
  out = part(out);
  return { ...out, ee: round2(out.sss + out.ph + out.hdmf), er: round2(out.erSss + out.erPh + out.erHdmf), msc: G.msc, monthPay: round2(monthPay || 0) };
}

// ---------- withholding tax on pay (BIR, TRAIN law table from 2023) ----------
// Semi-monthly: taxable pay = pay − the employee's SSS, PhilHealth and Pag-IBIG.
export const WTAX_SEMI = [[0, 0, 0], [10417, 0, 0.15], [16667, 937.5, 0.20], [33333, 4270.70, 0.25], [83333, 16770.70, 0.30], [333333, 91770.70, 0.35]];
export function wtaxSemi(taxable) {
  const t = Math.max(0, Number(taxable) || 0); let row = WTAX_SEMI[0];
  for (const r of WTAX_SEMI) if (t >= r[0]) row = r;
  return round2(row[1] + (t - row[0]) * row[2]);
}
// ---------- holiday pay and overtime (DOLE) ----------
// Regular holiday: worked = 200% of the day's pay (so +100% on top), not worked = 100% if they'd normally work.
// Special non-working day: worked = 130% (+30%), not worked = no pay. Overtime past the shift: +25% an hour on a normal
// day; on a holiday the hour is the holiday rate +30% (regular 200% × 130%, special 130% × 130%).
// The owner can change these in Payroll → Holidays for pay → Pay rates (policy.payRates, in percent of a normal day).
export const PAY_RATES = { regWorked: 200, regOff: 100, spWorked: 130, spOff: 0, ot: 125, holOt: 130 };
export function rateTable(r = {}) {
  const R = { ...PAY_RATES, ...Object.fromEntries(Object.entries(r || {}).filter(([, v]) => Number.isFinite(+v) && v !== '')) }, p = k => (+R[k]) / 100;
  return { regular: { worked: p('regWorked') - 1, off: p('regOff'), ot: p('regWorked') * p('holOt') }, special: { worked: p('spWorked') - 1, off: p('spOff'), ot: p('spWorked') * p('holOt') }, normal: { ot: p('ot') } };
}
export const HOLIDAY_RATE = rateTable();
// h: a holiday type ('regular' | 'special') or a custom event { worked: %, off: % } set by the owner
export function holidayExtra(type, worked, daily, rates = HOLIDAY_RATE, h = null) {
  if (h && (h.workedPct != null || h.offPct != null)) { const pct = worked ? (h.workedPct ?? 100) - 100 : (h.offPct ?? 0); return round2(Math.max(0, pct) / 100 * (Number(daily) || 0)); }
  const r = rates[type]; return r ? round2(Math.max(0, worked ? r.worked : r.off) * (Number(daily) || 0)) : 0;
}
export const otPay = (mins, daily, type, rates = HOLIDAY_RATE, h = null) => { const hours = Math.floor(Math.max(0, mins) / 30) / 2, mult = h && h.workedPct != null ? (h.workedPct / 100) * (rates.regular.ot / (rates.regular.worked + 1)) : (rates[type] || rates.normal).ot; return { hours, pay: round2(hours * (Number(daily) || 0) / 8 * mult) }; };
// a monthly salary as a day's pay (6-day week: 313 working days a year)
export const dailyOfMonthly = m => round2((Number(m) || 0) * 12 / 313);
// ---------- 13th month pay: one twelfth of the basic pay earned in the year (due by December 24) ----------
export const thirteenth = basic => round2(Math.max(0, Number(basic) || 0) / 12);
