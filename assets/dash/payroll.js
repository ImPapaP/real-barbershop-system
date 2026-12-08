// Dashboard · Payroll, payslips and cash advances.
import { MONTHS, esc, pad, sum } from '../shared.js';
import { S } from './state.js';
import { addDays, pol, payIndex, payStart, inR, $, activeStaff, av, chip, cur, daysIn, field, fmtDate, icon, info, kpi, leaveOn, money, opt, pageHead, payFor, payRule, payType, roleName, round2, services, shortDate, staffAll, staffName, toast, today } from './core.js';
import { saveBlob } from './money.js';
import { mFoot, openModal } from './modals.js';
import { myRole } from './access.js';
import { cutoffOf, cutoffRange, cutoffShift, cutoffIdx, slipNet, govSlip, wtaxSemi, holidayExtra, otPay, dailyOfMonthly } from './calc.js';
import { holidayOf, shiftOf, toMin } from '../shared.js';
export { cutoffOf, cutoffRange, cutoffShift, cutoffIdx };

// ================= PAYROLL, PAYSLIPS, CASH ADVANCES =================
// Cutoffs: the 1st–15th and the 16th–end of month. A payslip is worked out live from the pay rules until the
// owner marks it paid; then it's saved (payslips/{cutoff}_{staffId}) with a payout for the net amount.
// Cash advances (vale): advances/{id} { staffId, amount, date, parts, start (cutoff), note }. Each payslip from
// the start cutoff takes back amount ÷ parts (catching up if a cutoff was skipped) until it's all back.
export const cutoffLabel = c => { const [a, b] = cutoffRange(c); return `${MONTHS[+a.slice(5, 7) - 1]} ${+a.slice(8)}–${+b.slice(8)}, ${a.slice(0, 4)}`; };
export const slipFor = (c, id) => S.payslips.find(p => p.id === `${c}_${id}`);
// how much of each advance this cutoff takes back
export function advanceDue(staffId, c) {
  const paidSlips = S.payslips.filter(p => p.staffId === staffId && p.cutoff !== c);
  return S.advances.filter(a => a.staffId === staffId && cutoffIdx(a.start) <= cutoffIdx(c)).map(a => {
    const back = round2(sum(paidSlips, p => ((p.adv || []).find(x => x.id === a.id) || {}).amount || 0)), left = round2(a.amount - back);
    const parts = Math.max(1, +a.parts || 1), per = round2(a.amount / parts), dueSoFar = Math.min(a.amount, round2(per * (cutoffIdx(c) - cutoffIdx(a.start) + 1)));
    const amount = round2(Math.max(0, Math.min(left, dueSoFar - back)));
    return { id: a.id, amount, left, a };
  }).filter(x => x.amount > 0);
}
export function leaveCount(b, r) { const ds = daysIn(r); let paid = 0, unpaid = 0; ds.forEach(d => { const lv = leaveOn(b, d); if (lv) lv.paid ? paid++ : unpaid++; }); return { paid, unpaid }; }
// the payslip: a saved one, or worked out now
// SSS, PhilHealth and Pag-IBIG for one payslip (staff with "Deduct government contributions" on). The month's pay is
// the fixed amount set in Staff → Edit, or what they really earned (base + commission + kept down payments, no tips).
export function govOf(b, c, P) {
  if (!b.gov) return null;
  const half = +c.slice(8), basis = Number(b.govBasis) || 0, thisPay = round2((P.base || 0) + (P.comm || 0) + (P.dep || 0) + (P.hol || 0) + (P.ot || 0)), timing = pol().govTiming === 'end' ? 'end' : 'split';
  if (half === 1) return govSlip({ timing, half, monthPay: basis || round2(thisPay * 2) });
  const c1 = cutoffShift(c, -1), s1 = slipFor(c1, b.id) || payslip(b, c1);
  const firstPay = s1 ? round2((s1.base || 0) + (s1.comm || 0) + (s1.dep || 0) + (s1.holidayPay || 0) + (s1.otPay || 0)) : 0;
  return govSlip({ timing, half, monthPay: basis || round2(firstPay + thisPay), before: s1 && s1.gov });
}
export const govEE = s => (s.gov && s.gov.ee) || 0;
// Payroll lock: once a cutoff is locked, its payslips and the records behind them (sales, time clock, leave, expenses) can't change
export const lockOf = c => (S.paylocks || []).find(l => l.id === c);
export const lockedOn = d => !!d && (S.paylocks || []).some(l => { const r = cutoffRange(l.id); return d >= r[0] && d <= r[1]; });
export function guardLock(d, what = 'this') { if (!lockedOn(d)) return false; toast(`Payroll for ${cutoffLabel(cutoffOf(d))} is locked, so ${what} can’t change. The owner can unlock it in Payroll.`, 'bad'); return true; }
// A day's pay for holiday premiums and overtime: daily pay (or the daily minimum), or the monthly salary × 12 ÷ 313
export const dailyRateOf = b => payType(b) === 'monthly' ? dailyOfMonthly(b.monthlyPay) : Number(b.dailyPay) || 0;
// Holidays in a cutoff: worked → regular +100%, special +30%; a regular holiday they'd normally work but the shop
// gave off is still paid (daily and daily-minimum plans; a monthly salary already covers it).
export function holidaysFor(b, r) {
  const P = payIndex(), rate = dailyRateOf(b), out = [];
  for (const d of daysIn(r)) {
    const h = holidayOf(info(), d); if (!h || d < payStart(b)) continue;
    const worked = P.saleDays.has(`${d}_${b.id}`) || P.clock.has(`${d}_${b.id}`), lv = leaveOn(b, d);
    const usual = !!shiftOf({ ...b, dates: null }, d, info());
    let amt = 0;
    if (worked) amt = holidayExtra(h.type, true, rate);
    else if (h.type === 'regular' && usual && !(lv && !lv.paid) && payType(b) !== 'monthly') amt = holidayExtra('regular', false, rate);
    if (amt) out.push({ date: d, label: h.label, type: h.type, worked, amount: amt });
  }
  return out;
}
// Overtime: approved minutes past the end of the shift (Staff → Time in and out → Approve OT), in half hours
export function overtimeFor(b, r) {
  const rate = dailyRateOf(b); let hours = 0, pay = 0;
  for (const t of S.timeclock.filter(x => x.staffId === b.id && inR(x.date, r) && x.otOk && x.outHM)) {
    const sh = shiftOf(b, t.date, info()); if (!sh) continue;
    const h = holidayOf(info(), t.date), o = otPay(toMin(t.outHM) - toMin(sh.end), rate, h ? h.type : 'normal'); hours += o.hours; pay += o.pay;
  }
  return { hours, pay: round2(pay) };
}
export const otMinsOf = (b, t) => { const sh = b && t.outHM ? shiftOf(b, t.date, info()) : null; return sh ? Math.max(0, toMin(t.outHM) - toMin(sh.end)) : 0; };
// Withholding tax for one payslip (staff with "Withhold income tax" on). Minimum wage earners: only pay above the
// minimum (commission, kept down payments) is taxed.
export function taxOf(b, P, gov) {
  if (!b.wtax) return 0;
  const taxable = b.mwe ? (P.comm || 0) + (P.dep || 0) : (P.base || 0) + (P.comm || 0) + (P.dep || 0) + (P.hol || 0) + (P.ot || 0) - ((gov && gov.ee) || 0);
  return wtaxSemi(taxable);
}
export function payslip(b, c) {
  const saved = slipFor(c, b.id); if (saved) return saved;
  const r = cutoffRange(c), P = payFor(b, r), lv = leaveCount(b, r), adv = advanceDue(b.id, c);
  const hols = holidaysFor(b, r), OT = overtimeFor(b, r); P.hol = round2(sum(hols, x => x.amount)); P.ot = OT.pay;
  const gov = govOf(b, c, P), tax = taxOf(b, P, gov);
  const { gross, net } = slipNet({ base: P.base, comm: P.comm, dep: P.dep, tips: P.tips, hol: P.hol, ot: P.ot, fines: P.fines || 0, adv, gov: gov ? gov.ee : 0, tax });
  return { id: `${c}_${b.id}`, cutoff: c, staffId: b.id, name: b.name, title: b.title || roleName(b), payType: P.t, rule: payRule(b), from: r[0], to: r[1],
    days: P.days, daily: P.daily, base: P.base, topUps: P.topUps || 0, svc: round2(P.svc), rate: Number(b.rate) || 0, comm: P.comm, dep: P.dep, tips: round2(P.tips), clients: P.x.length,
    paidLeave: lv.paid, unpaidLeave: lv.unpaid, lates: P.lates || 0, fines: P.fines || 0, adv: adv.map(x => ({ id: x.id, amount: x.amount, note: x.a.note || '', left: round2(x.left - x.amount) })),
    holidayPay: P.hol, holidays: hols, otPay: P.ot, otHours: OT.hours, wtax: tax, ...(gov ? { gov } : {}), gross, net, draft: true };
}
export function vPayroll() {
  const c = S.cutoff || (S.cutoff = cutoffShift(cutoffOf(today()), -1)); // default: the last cutoff that has ended
  const list = staffAll().filter(b => b.active !== false || slipFor(c, b.id)).sort((a, b) => (a.chair || 99) - (b.chair || 99));
  const slips = list.map(b => [b, payslip(b, c)]), r = cutoffRange(c), ended = r[1] < today();
  const tot = k => round2(sum(slips, ([, s]) => s[k] || 0)), paidN = slips.filter(([, s]) => !s.draft).length;
  const xN = slips.filter(([, s]) => s.holidayPay || s.otPay).length, taxN = slips.filter(([, s]) => s.wtax).length;
  const govN = slips.filter(([, s]) => s.gov).length, govT = round2(sum(slips, ([, s]) => govEE(s))), govEr = round2(sum(slips, ([, s]) => (s.gov && s.gov.er) || 0)), locked = !!lockOf(c);
  const opts = Array.from({ length: 12 }, (_, i) => cutoffShift(cutoffOf(today()), -i));
  return `${pageHead(cutoffLabel(c), 'Payroll', `<div class="row"><button class="btn" data-act="cutPrev" aria-label="Earlier cutoff">‹</button><select id="pr-cut" data-change="cutPick" aria-label="Cutoff" style="width:auto">${opts.map(o => opt(o, cutoffLabel(o), o === c)).join('')}${opts.includes(c) ? '' : opt(c, cutoffLabel(c), true)}</select><button class="btn" data-act="cutNext" aria-label="Later cutoff" ${c >= cutoffOf(today()) ? 'disabled' : ''}>›</button></div>`)}
  ${ended ? '' : `<div class="banner">${icon('cal')} This cutoff isn’t over yet (ends ${fmtDate(r[1])}). The numbers keep changing until then.</div>`}
  ${lockOf(c) ? `<div class="banner lock-banner">${icon('lock')}<span><b>Locked</b> ${fmtDate(new Date(lockOf(c).at).toISOString().slice(0, 10))}${lockOf(c).by ? ' by ' + esc(lockOf(c).by) : ''}. Payslips, sales, time records, leave and expenses from ${esc(cutoffLabel(c))} can’t be changed.</span><button class="btn btn-sm" data-act="payUnlock">Unlock</button></div>`
    : ended && paidN === slips.length && slips.length ? `<div class="banner"><span><b>Everyone’s paid.</b> Lock this payroll so nobody changes the sales, time records or payslips behind it by mistake.</span><button class="btn btn-sm btn-primary" data-act="payLock">Lock payroll</button></div>` : ''}
  <div class="kpis"><div class="kpi"><span class="k">Gross pay</span><span class="v">${money(tot('gross'))}</span></div><div class="kpi"><span class="k">Late deductions</span><span class="v">−${money(tot('fines'))}</span></div>${govN ? `<div class="kpi"><span class="k">SSS, PhilHealth, Pag-IBIG</span><span class="v">−${money(govT)}</span><span class="d">+ shop’s share ${money(govEr)}</span></div>` : ''}<div class="kpi"><span class="k">Cash advances taken back</span><span class="v">−${money(round2(sum(slips, ([, s]) => sum(s.adv || [], x => x.amount))))}</span></div><div class="kpi"><span class="k">Net to pay</span><span class="v">${money(tot('net'))}</span><span class="d">${paidN} of ${slips.length} paid</span></div></div>
  <section class="panel"><div class="panel-h"><h2>Payslips</h2><div class="row">${paidN < slips.length && ended ? `<button class="btn btn-sm btn-primary" data-act="payAll">Mark all paid</button>` : ''}${paidN ? `<button class="btn btn-sm" data-act="slipEmailAll">Email paid payslips</button>` : ''}<button class="btn btn-sm" data-act="exportPayroll">Export Excel</button></div></div>
    <label class="row small slip-auto"><input type="checkbox" data-change="slipAuto" ${pol().emailSlips ? 'checked' : ''}> Email each payslip to the staff member when it’s marked paid</label>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Name</th><th class="r">Days</th><th class="r">Base pay</th><th class="r">Commission</th><th class="r">Tips</th>${xN ? '<th class="r">Holiday &amp; OT</th>' : ''}<th class="r">Leave</th><th class="r">Late</th><th class="r">Vale</th>${govN ? '<th class="r">Gov’t</th>' : ''}${taxN ? '<th class="r">Tax</th>' : ''}<th class="r">Net pay</th><th>Status</th><th></th></tr></thead><tbody>
    ${slips.map(([b, s]) => { const advT = round2(sum(s.adv || [], x => x.amount));
      return `<tr><td><div class="row" style="flex-wrap:nowrap">${av(b)}<div><b>${esc(b.name)}</b><div class="muted small">${esc(s.title || '')}</div></div></div></td><td class="r">${s.days}</td>
      <td class="r">${money(s.base)}${s.payType === 'quota' && s.topUps ? `<div class="muted small">top-up ${s.topUps} day${s.topUps > 1 ? 's' : ''}</div>` : ''}</td><td class="r">${money(s.comm)}${s.dep ? `<div class="muted small">+ ${money(s.dep)} kept DP</div>` : ''}</td><td class="r">${s.tips ? money(s.tips) : '—'}</td>${xN ? `<td class="r">${s.holidayPay || s.otPay ? money(round2((s.holidayPay || 0) + (s.otPay || 0))) : '—'}</td>` : ''}
      <td class="r small">${s.paidLeave ? `${s.paidLeave} paid` : ''}${s.paidLeave && s.unpaidLeave ? '<br>' : ''}${s.unpaidLeave ? `${s.unpaidLeave} unpaid` : ''}${!s.paidLeave && !s.unpaidLeave ? '—' : ''}</td>
      <td class="r">${s.fines ? `−${money(s.fines)}` : '—'}</td><td class="r">${advT ? `−${money(advT)}` : '—'}</td>${govN ? `<td class="r">${s.gov ? `−${money(s.gov.ee)}` : '—'}</td>` : ''}${taxN ? `<td class="r">${s.wtax ? `−${money(s.wtax)}` : '—'}</td>` : ''}<td class="r"><b>${money(s.net)}</b></td>
      <td>${s.draft ? chip({ kind: ended ? 'warn' : 'mute', icon: ended ? '!' : '…', label: ended ? 'Not paid' : 'Running' }) : chip({ kind: 'good', icon: '✓', label: `Paid ${shortDate(s.paidOn)}` })}</td>
      <td><div class="acts"><button class="btn btn-sm btn-ghost" data-act="viewSlip" data-id="${esc(b.id)}">Payslip</button>${s.draft ? (ended ? `<button class="btn btn-sm btn-primary" data-act="paySlip" data-id="${esc(b.id)}">Mark paid</button>` : '') : locked ? '' : `<button class="btn btn-sm btn-ghost" data-act="unpaySlip" data-id="${esc(b.id)}">Undo</button>`}</div></td></tr>`; }).join('')}
    </tbody></table></div>
    <p class="muted small" style="margin-top:10px">Net pay = base pay + commission + their half of kept down payments + tips − late deductions − cash advance taken back${govN ? ' − SSS, PhilHealth and Pag-IBIG' : ''}. Marking a payslip paid saves it (it won’t change after that), records the payout, and the staff member sees it in My pay.</p></section>
  ${govPanel(c)}
  ${holidaysPanel(c)}
  ${thirteenthPanel(c)}
  ${taxPanelPay(c)}
  ${advancesPanel()}`;
}
// Contributions to remit for the month of this cutoff: both payslips of the month (paid or not yet)
export function govPanel(c) {
  const ym = c.slice(0, 7), c1 = `${ym}-1`, c2 = `${ym}-2`, list = staffAll().filter(b => b.gov && (b.active !== false || slipFor(c1, b.id) || slipFor(c2, b.id)));
  if (!list.length) return `<section class="panel"><div class="panel-h"><h2>Government contributions</h2></div><p class="empty">No one has SSS, PhilHealth and Pag-IBIG deductions yet. Turn them on per person in Staff → Edit → Government contributions.</p></section>`;
  const rows = list.map(b => { const a = payslip(b, c1).gov || {}, z = payslip(b, c2).gov || {}, g = k => round2((a[k] || 0) + (z[k] || 0)); return { b, pay: z.monthPay || a.monthPay || 0, msc: z.msc || a.msc || 0, sss: g('sss'), erSss: g('erSss'), ph: g('ph'), erPh: g('erPh'), hdmf: g('hdmf'), erHdmf: g('erHdmf') }; });
  const T = k => round2(sum(rows, x => x[k])), total = round2(T('sss') + T('erSss') + T('ph') + T('erPh') + T('hdmf') + T('erHdmf')), er = round2(T('erSss') + T('erPh') + T('erHdmf'));
  const monthName = `${MONTHS[+ym.slice(5) - 1]} ${ym.slice(0, 4)}`, recorded = S.expenses.find(e => e.govMonth === ym);
  return `<section class="panel"><div class="panel-h"><h2>Contributions to remit · ${esc(monthName)}</h2><div class="row"><button class="btn btn-sm" data-act="govExport" data-m="${ym}">Export Excel</button>${recorded ? chip({ kind: 'good', icon: '✓', label: 'Shop’s share recorded' }) : `<button class="btn btn-sm btn-primary" data-act="govExpense" data-m="${ym}">Record the shop’s share as an expense</button>`}</div></div>
    <div class="tbl-wrap"><table class="tbl gov-tbl"><thead><tr><th>Name</th><th class="r">Monthly pay</th><th class="r">SSS MSC</th><th class="r">SSS employee</th><th class="r">SSS shop + EC</th><th class="r">PhilHealth employee</th><th class="r">PhilHealth shop</th><th class="r">Pag-IBIG employee</th><th class="r">Pag-IBIG shop</th></tr></thead><tbody>
    ${rows.map(x => `<tr><td><b>${esc(x.b.name)}</b>${x.b.govBasis ? '<div class="muted small">fixed amount</div>' : ''}</td><td class="r">${money(x.pay)}</td><td class="r">${money(x.msc)}</td><td class="r">${money(x.sss)}</td><td class="r">${money(x.erSss)}</td><td class="r">${money(x.ph)}</td><td class="r">${money(x.erPh)}</td><td class="r">${money(x.hdmf)}</td><td class="r">${money(x.erHdmf)}</td></tr>`).join('')}
    </tbody><tfoot><tr><td><b>Total</b></td><td></td><td></td><td class="r"><b>${money(T('sss'))}</b></td><td class="r"><b>${money(T('erSss'))}</b></td><td class="r"><b>${money(T('ph'))}</b></td><td class="r"><b>${money(T('erPh'))}</b></td><td class="r"><b>${money(T('hdmf'))}</b></td><td class="r"><b>${money(T('erHdmf'))}</b></td></tr></tfoot></table></div>
    <p class="muted small" style="margin-top:10px">To remit for ${esc(monthName)}: <b>${money(total)}</b> (SSS ${money(round2(T('sss') + T('erSss')))}, PhilHealth ${money(round2(T('ph') + T('erPh')))}, Pag-IBIG ${money(round2(T('hdmf') + T('erHdmf')))}). The employee part is already taken from their payslips; the shop’s part (${money(er)}) is the extra cost. 2025 rates: SSS 15% of the salary credit (₱5,000–₱35,000), PhilHealth 5% (₱10,000–₱100,000), Pag-IBIG 2% up to ₱10,000. Check each agency’s latest table before paying.</p>
    <label class="row small"><span>Deduct</span><select data-change="govTiming" aria-label="When contributions are deducted" style="width:auto"><option value="split" ${pol().govTiming !== 'end' ? 'selected' : ''}>half on each payslip</option><option value="end" ${pol().govTiming === 'end' ? 'selected' : ''}>all on the 16th–end payslip</option></select></label></section>`;
}
// Holidays in this cutoff and the next one, as they'll be paid (Philippine list; the owner can add or change a day)
export function holidaysPanel(c) {
  const [a] = cutoffRange(c), b = cutoffRange(cutoffShift(c, 1))[1], days = []; for (let d = a; d <= b; d = addDays(d, 1)) { const h = holidayOf(info(), d); if (h) days.push([d, h]); }
  const own = pol().holidays || {};
  return `<section class="panel"><div class="panel-h"><h2>Holidays for pay</h2><span class="muted small">${esc(cutoffLabel(c))} and the next cutoff</span></div>
    ${days.length ? `<ul class="list">${days.map(([d, h]) => `<li><div class="grow"><b>${esc(h.label)}</b> <span class="muted small">${fmtDate(d)}</span><div class="sub">${h.type === 'regular' ? 'Regular holiday: worked 200%, off still paid 100% (daily pay plans)' : 'Special non-working day: worked 130%, off no pay'}${own[d] ? ' · set by you' : ''}</div></div>${chip(h.type === 'regular' ? { kind: 'info', icon: '★', label: 'Regular' } : { kind: 'mute', icon: '☆', label: 'Special' })}</li>`).join('')}</ul>` : '<p class="empty">No holidays in these two cutoffs.</p>'}
    <form class="row hol-form" data-form="payHoliday"><label class="sr" for="ph-date">Date</label><input id="ph-date" name="date" type="date" required><label class="sr" for="ph-type">Type</label><select id="ph-type" name="type"><option value="regular">Regular holiday</option><option value="special">Special non-working day</option><option value="none">Not a holiday</option></select><label class="sr" for="ph-label">Name</label><input id="ph-label" name="label" maxlength="40" placeholder="e.g. Eid’l Fitr"><button class="btn btn-sm" type="submit">Save day</button></form>
    <p class="muted small" style="margin-top:8px">The Philippine holidays for late 2026 and 2027 are built in. Add proclaimed ones (like Eid’l Fitr and Eid’l Adha) or local holidays here. Overtime on a holiday is paid at the holiday rate +30%.</p></section>`;
}
// 13th month pay for the year: 1/12 of the basic pay earned (daily pay, daily-minimum top-ups or salary; commission only if the owner counts it)
export function thirteenthOf(b, y) {
  const r = [`${y}-01-01`, `${y}-12-31`], P = payFor(b, r), withComm = !!pol().comm13;
  const basic = round2((P.base || 0) + (withComm ? (P.comm || 0) : 0));
  return { basic, amount: round2(basic / 12), withComm };
}
export function thirteenthPanel(c) {
  const y = c.slice(0, 4), list = staffAll().filter(b => !b.no13 && (b.active !== false || S.payouts.some(p => p.bonus13 === `${y}_${b.id}`))).sort((a, b) => (a.chair || 99) - (b.chair || 99));
  if (!list.length) return '';
  const rows = list.map(b => { const t = thirteenthOf(b, y), paid = S.payouts.find(p => p.bonus13 === `${y}_${b.id}`); return { b, ...t, paid }; }), total = round2(sum(rows, x => x.paid ? x.paid.amount : x.amount));
  return `<section class="panel"><div class="panel-h"><h2>13th month pay · ${y}</h2><div class="row"><span class="muted small">Due on or before Dec 24 · ${money(total)} in all</span><button class="btn btn-sm" data-act="exp13" data-y="${y}">Export Excel</button></div></div>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Name</th><th class="r">Basic pay earned in ${y}</th><th class="r">13th month (÷ 12)</th><th>Status</th><th></th></tr></thead><tbody>
    ${rows.map(x => `<tr><td><b>${esc(x.b.name)}</b><div class="muted small">${esc(payRule(x.b))}</div></td><td class="r">${money(x.basic)}</td><td class="r"><b>${money(x.paid ? x.paid.amount : x.amount)}</b></td><td>${x.paid ? chip({ kind: 'good', icon: '✓', label: `Paid ${shortDate(x.paid.date)}` }) : chip({ kind: 'mute', icon: '◷', label: 'Not paid' })}</td>
      <td><div class="acts">${x.paid ? `<button class="btn btn-sm btn-ghost" data-act="unpay13" data-id="${esc(x.b.id)}" data-y="${y}">Undo</button>` : x.amount > 0 ? `<button class="btn btn-sm btn-primary" data-act="pay13" data-id="${esc(x.b.id)}" data-y="${y}">Mark paid</button>` : ''}</div></td></tr>`).join('')}
    </tbody></table></div>
    <label class="row small" style="margin-top:10px"><input type="checkbox" data-change="comm13" ${pol().comm13 ? 'checked' : ''}> Count commission as basic pay too</label>
    <p class="muted small">By law (P.D. 851) rank-and-file staff who worked at least a month get one twelfth of the basic pay they earned in the year. Overtime, holiday pay and tips don’t count. Whether commission counts depends on how it’s paid; ask your accountant. Up to ₱90,000 of 13th month and other bonuses a year is tax-free. Turn it off per person in Staff → Edit (the owner, or people paid purely by commission).</p></section>`;
}
// Withholding tax this year, per person, for the monthly remittance (BIR 1601-C) and the year-end certificate (2316)
export function taxPanelPay(c) {
  const y = c.slice(0, 4), list = staffAll().filter(b => b.wtax);
  if (!list.length) return `<section class="panel"><div class="panel-h"><h2>Withholding tax</h2></div><p class="empty">No one has income tax withheld. Turn it on per person in Staff → Edit for staff earning above the tax-free level (about ₱20,833 a month after contributions).</p></section>`;
  const cuts = Array.from({ length: 24 }, (_, i) => `${y}-${String(Math.floor(i / 2) + 1).padStart(2, '0')}-${i % 2 + 1}`).filter(x => cutoffRange(x)[0] <= today());
  const rows = list.map(b => { const sl = cuts.map(x => payslip(b, x)); return { b, taxable: round2(sum(sl, s => (s.base || 0) + (s.comm || 0) + (s.dep || 0) + (s.holidayPay || 0) + (s.otPay || 0) - govEE(s))), tax: round2(sum(sl, s => s.wtax || 0)), month: round2(sum(sl.filter(s => s.cutoff.slice(0, 7) === c.slice(0, 7)), s => s.wtax || 0)) }; });
  return `<section class="panel"><div class="panel-h"><h2>Withholding tax · ${y}</h2><button class="btn btn-sm" data-act="expTax" data-y="${y}">Export Excel (1601-C / 2316)</button></div>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Name</th><th class="r">Taxable pay so far</th><th class="r">Withheld so far</th><th class="r">This month (to remit)</th></tr></thead><tbody>
    ${rows.map(x => `<tr><td><b>${esc(x.b.name)}</b>${x.b.mwe ? '<div class="muted small">minimum wage earner</div>' : ''}</td><td class="r">${money(x.taxable)}</td><td class="r">${money(x.tax)}</td><td class="r"><b>${money(x.month)}</b></td></tr>`).join('')}
    </tbody></table></div><p class="muted small" style="margin-top:10px">Uses the BIR semi-monthly table (TRAIN law, from 2023) on pay minus SSS, PhilHealth and Pag-IBIG. Tips and the 13th month (up to ₱90,000) aren’t included. In December your accountant does the year-end adjustment and the 2316 certificates; this export gives them each person’s totals.</p></section>`;
}
export function advancesPanel() {
  const list = [...S.advances].sort((a, b) => b.date.localeCompare(a.date));
  const backOf = a => round2(sum(S.payslips.filter(p => p.staffId === a.staffId), p => ((p.adv || []).find(x => x.id === a.id) || {}).amount || 0));
  return `<section class="panel"><div class="panel-h"><h2>Cash advances (vale)</h2><button class="btn btn-sm btn-primary" data-act="newAdvance">+ Cash advance</button></div>
    ${list.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Date</th><th>Name</th><th class="r">Amount</th><th>Taken back</th><th class="r">Still owed</th><th>Note</th><th></th></tr></thead><tbody>${list.map(a => { const back = backOf(a), left = round2(a.amount - back), parts = Math.max(1, +a.parts || 1);
      return `<tr><td class="nowrap">${fmtDate(a.date)}</td><td><b>${esc(staffName(a.staffId))}</b></td><td class="r">${money(a.amount)}</td>
        <td class="small">${parts === 1 ? 'All on the next payslip' : `${money(round2(a.amount / parts))} × ${parts} payslips`}<div class="muted">from ${esc(cutoffLabel(a.start))}</div><div class="meter-line"><i style="width:${Math.min(100, back / a.amount * 100).toFixed(0)}%"></i></div></td>
        <td class="r">${left > 0 ? `<b>${money(left)}</b>` : chip({ kind: 'good', icon: '✓', label: 'Paid back' })}</td><td class="muted small">${esc(a.note || '')}</td>
        <td><div class="acts">${back ? '' : `<button class="btn btn-sm btn-ghost" data-act="delAdvance" data-id="${esc(a.id)}">Delete</button>`}</div></td></tr>`; }).join('')}</tbody></table></div>`
      : '<p class="empty">No cash advances. Record one when a staff member borrows against their pay; it comes off their next payslip(s) automatically.</p>'}</section>`;
}
export function advanceModal() {
  const c0 = cutoffOf(today());
  openModal('Cash advance (vale)', `<form class="stack" data-form="advance">
    <div class="fgrid">${field('Staff member', `<select id="m-avstaff" name="staffId" required>${activeStaff().map(b => opt(b.id, b.name)).join('')}</select>`, 'm-avstaff')}${field(`Amount (${cur()})`, '<input id="m-avamt" name="amount" inputmode="decimal" required placeholder="e.g. 1000">', 'm-avamt')}</div>
    <div class="fgrid">${field('Date given', `<input id="m-avdate" name="date" type="date" value="${today()}" max="${today()}">`, 'm-avdate')}${field('Take it back', `<select id="m-avparts" name="parts">${[[1, 'All on the next payslip'], [2, 'Over 2 payslips'], [3, 'Over 3 payslips'], [4, 'Over 4 payslips'], [6, 'Over 6 payslips']].map(([v, l]) => opt(v, l, v === 1)).join('')}</select>`, 'm-avparts')}</div>
    ${field('Starting with the payslip for', `<select id="m-avstart" name="start">${[0, 1, 2].map(n => cutoffShift(c0, n)).map((c, i) => opt(c, cutoffLabel(c) + (i === 0 ? ' (this cutoff)' : ''), i === 0)).join('')}</select>`, 'm-avstart')}
    ${field('Note', '<input id="m-avnote" name="note" maxlength="100" placeholder="e.g. Tuition, cash from the drawer">', 'm-avnote')}
    <p class="err" id="m-err" hidden></p>${mFoot('Save advance')}</form>`);
}
export function slipHTML(s) {
  const sh = info().shop, row = (l, v, cls = '') => `<div class="ps-row ${cls}"><span>${l}</span><b>${v}</b></div>`;
  const advT = round2(sum(s.adv || [], x => x.amount));
  const baseLabel = s.payType === 'monthly' ? `Salary (${s.days} day${s.days === 1 ? '' : 's'})` : s.payType === 'quota' ? `Daily minimum top-ups (${s.topUps || 0} day${s.topUps === 1 ? '' : 's'})` : `Daily pay (${s.days} × ${money(s.daily || 0)})`;
  return `<div class="payslip" id="payslip">
    <div class="ps-head"><div><b class="ps-shop">${esc(sh.name)}</b><div class="ps-sub">${esc(sh.address || '')}</div></div><div class="ps-tag">PAYSLIP</div></div>
    <div class="ps-meta"><div><span>Employee</span><b>${esc(s.name)}</b><small>${esc(s.title || '')}</small></div><div><span>Pay period</span><b>${esc(cutoffLabel(s.cutoff))}</b><small>${s.draft ? 'Not paid yet' : `Paid ${fmtDate(s.paidOn)}${s.method ? ' · ' + esc(s.method) : ''}`}</small></div></div>
    <p class="ps-rule">${esc(s.rule || '')}</p>
    <div class="ps-sec"><h4>Earnings</h4>${row(baseLabel, money(s.base))}${row(`Commission (${s.rate}% of ${money(s.svc)} services · ${s.clients} client${s.clients === 1 ? '' : 's'})`, money(s.comm))}${s.dep ? row('Share of kept down payments', money(s.dep)) : ''}${(s.holidays || []).map(h => row(`${esc(h.label)} (${h.type === 'regular' ? 'regular holiday' : 'special day'}, ${h.worked ? 'worked' : 'paid off'})`, money(h.amount))).join('')}${s.otPay ? row(`Overtime (${s.otHours} h)`, money(s.otPay)) : ''}${row('Tips', money(s.tips))}${row('Gross pay', money(s.gross), 'tot')}</div>
    <div class="ps-sec"><h4>Deductions</h4>${row(`Late (${s.lates || 0} time${s.lates === 1 ? '' : 's'})`, s.fines ? '−' + money(s.fines) : money(0))}${(s.adv || []).length ? s.adv.map(x => row(`Cash advance${x.note ? ' · ' + esc(x.note) : ''}${x.left > 0 ? ` (${money(x.left)} left)` : ' (paid off)'}`, '−' + money(x.amount))).join('') : row('Cash advance', money(0))}${s.gov ? row('SSS', '−' + money(s.gov.sss)) + row('PhilHealth', '−' + money(s.gov.ph)) + row('Pag-IBIG', '−' + money(s.gov.hdmf)) : ''}${s.wtax ? row('Withholding tax', '−' + money(s.wtax)) : ''}${row('Total deductions', '−' + money(round2((s.fines || 0) + advT + govEE(s) + (s.wtax || 0))), 'tot')}</div>
    ${s.gov && s.gov.er ? `<p class="ps-rule">The shop also pays its share: SSS ${money(s.gov.erSss)} (with EC), PhilHealth ${money(s.gov.erPh)}, Pag-IBIG ${money(s.gov.erHdmf)}.</p>` : ''}
    <div class="ps-sec ps-att"><h4>Attendance</h4>${row('Days in', s.days)}${row('Paid leave', `${s.paidLeave || 0} day${s.paidLeave === 1 ? '' : 's'}`)}${row('Unpaid leave', `${s.unpaidLeave || 0} day${s.unpaidLeave === 1 ? '' : 's'}`)}</div>
    <div class="ps-net"><span>NET PAY</span><b>${money(s.net)}</b></div>
    <p class="ps-foot">${s.draft ? 'Preview: this payslip can still change until it’s marked paid.' : `Ref ${esc(s.id)} · issued by ${esc(s.paidBy || '')}`}</p></div>`;
}
export function slipModal(b, c) {
  const s = payslip(b, c), mine = myRole() === 'staff';
  openModal(`Payslip · ${b.name}`, `<div class="stack">${slipHTML(s)}
    <div class="modal-f"><button type="button" class="btn btn-ghost" data-act="slipImg" data-id="${esc(b.id)}" data-c="${esc(c)}">Save as image</button><button type="button" class="btn btn-ghost" data-act="slipPrint" data-id="${esc(b.id)}" data-c="${esc(c)}">Print / PDF</button>${!mine && !s.draft ? `<button type="button" class="btn btn-ghost" data-act="slipEmail" data-id="${esc(b.id)}" data-c="${esc(c)}">Email it</button>` : ''}${!mine && s.draft && cutoffRange(c)[1] < today() ? `<button type="button" class="btn btn-primary" data-act="paySlip" data-id="${esc(b.id)}">Mark paid</button>` : ''}</div></div>`, true);
}
// Images of a payslip or a report: html-to-image (MIT, bundled in assets/vendor, loaded only when needed)
export let h2iP = null;
export const loadH2I = () => h2iP || (h2iP = new Promise((res, rej) => { const s = document.createElement('script'); s.src = new URL('../assets/vendor/html-to-image.js', location.href).href; s.onload = () => res(window.htmlToImage); s.onerror = () => { h2iP = null; rej(new Error('Couldn’t load the image tool.')); }; document.head.appendChild(s); }));
export async function nodeToPng(el, name) {
  const h2i = await loadH2I(), bg = getComputedStyle(document.body).backgroundColor || '#fff';
  const opts = { backgroundColor: bg, pixelRatio: 2, cacheBust: true };
  let blob; try { blob = await h2i.toBlob(el, opts); } catch (_) { blob = await h2i.toBlob(el, { ...opts, skipFonts: true }); }
  const file = new File([blob], name, { type: 'image/png' });
  if (navigator.canShare && innerWidth < 760 && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], title: name }); return; } catch (_) {} }
  saveBlob(blob, name);
}
export function printNode(el, title) {
  const w = window.open('', '_blank'); if (!w) { toast('Allow pop-ups to print.', 'bad'); return; }
  const css = [...document.querySelectorAll('link[rel=stylesheet]')].map(l => `<link rel="stylesheet" href="${l.href}">`).join('');
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title>${css}<style>body{background:#fff;padding:24px}.payslip{margin:0 auto;box-shadow:none}@page{size:A5;margin:10mm}</style></head><body>${el.outerHTML}<script>window.onload=()=>setTimeout(()=>window.print(),400)<\/script></body></html>`);
  w.document.close();
}
