// Dashboard · Staff debts and what comes off a payout
// Debts (loans/{id}): a loan, products taken on credit, cash short, uniform or tools, or anything else, paid back a little
// at a time. type: 'loan' | 'products' | 'short' | 'uniform' | 'other'. Everything on it can be changed later, and single
// history lines can be removed. Government contributions can also be collected when the owner pays (staff.govCollect =
// 'payout' on staff.govDays), instead of on payslips. A cap (policy.maxDeduct, % of what's owed) keeps the deductions in check.
// loans/{id} { staffId, amount, date (given), start (first day it's taken back), perDay, days: [0–6 weekdays, Sun = 0],
//   note, at, by, pays: [{ d (date), amt, kind: 'pay' (taken from a payout) | 'skip' (payout with nothing taken) | 'cash', pid?, note?, at, by }] }
// On each weekday the owner ticked (Sun–Sat), perDay comes off when the owner taps Pay for that person. If several of those
// days passed since the last payout (weekly pay), they add up. A payout covers the days up to its date, so a skipped
// day is not caught up later. It never takes more than what's left. Cash handed back comes off the balance any time.
// Only the owner (boss) can see or change loans; each staff member can read their own (Staff app → My pay).
import { DAYS, esc, sum } from '../shared.js';
import { dayPick, pctField, pickedDays } from './controls.js';
import { govFor } from './calc.js';
import { ACT, FORM, S } from './state.js';
import { $, activeStaff, addDays, armed, chip, cur, del, field, fmtDate, info, money, newId, num, parseYmd, patch, payFor, put, round2, staffById, staffName, toast, today } from './core.js';
import { saveInfo } from './forms.js';
import { closeModal, mFoot, modalErr, openModal } from './modals.js';
import { logAct, meName } from './access.js';

export const DEBT_TYPES = { loan: 'Loan', products: 'Products taken', short: 'Cash short', uniform: 'Uniform or tools', other: 'Other' };
export const debtType = l => DEBT_TYPES[l.type] || 'Loan';
const opt = (v, label, sel) => `<option value="${esc(v)}" ${sel ? 'selected' : ''}>${esc(label)}</option>`;
export const loanBack = l => round2(sum(l.pays || [], p => p.amt || 0));
export const loanLeft = l => round2(Math.max(0, (l.amount || 0) - loanBack(l)));
export const loansOf = id => (S.loans || []).filter(l => l.staffId === id);
export const openLoans = id => loansOf(id).filter(l => loanLeft(l) > 0);
// "Mon, Wed, Fri" (Monday first)
export const daysText = days => { const d = [...(days || [])].map(Number).sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)); return d.length === 7 ? 'every day' : d.length ? d.map(i => DAYS[i]).join(', ') : 'no days set'; };
// what a loan's repayments took out of payouts (so "Owed now" isn't counted twice)
export const loanFromPay = id => round2(sum(loansOf(id), l => sum((l.pays || []).filter(p => p.kind === 'pay'), p => p.amt || 0)));
export const loanBalance = id => round2(sum(loansOf(id), loanLeft));

// how many ticked weekdays fall from `from` to `to` (both included)
function tickedDays(days, from, to) {
  if (!days || !days.length || from > to) return 0;
  let n = 0; for (let d = from, i = 0; d <= to && i < 400; d = addDays(d, 1), i++) if (days.includes(parseYmd(d).getDay())) n++;
  return n;
}
// what to take back on a payout made on `on`: perDay × ticked days since the last payout (or since the start)
export function loanDue(l, on = today()) {
  const left = loanLeft(l); if (left <= 0 || l.paused) return { amt: 0, n: 0 };
  const last = (l.pays || []).filter(p => p.kind !== 'cash').map(p => p.d).sort().pop();
  const from = last && addDays(last, 1) > (l.start || l.date) ? addDays(last, 1) : (l.start || l.date);
  const n = tickedDays(l.days, from, on);
  return { amt: round2(Math.min(left, (Number(l.perDay) || 0) * n)), n };
}
// about when it's fully paid back, if every ticked day is taken
export function loanEnd(l) {
  const per = Number(l.perDay) || 0, left = loanLeft(l); if (l.paused || !per || !(l.days || []).length || left <= 0) return '';
  let need = Math.ceil(left / per), d = today() > (l.start || l.date) ? today() : (l.start || l.date);
  for (let i = 0; i < 1500; i++, d = addDays(d, 1)) if (l.days.includes(parseYmd(d).getDay()) && --need <= 0) return d;
  return '';
}

// ---------- Payroll page panel ----------
export function loansPanel() {
  const list = [...(S.loans || [])].sort((a, b) => (loanLeft(b) > 0) - (loanLeft(a) > 0) || b.date.localeCompare(a.date));
  const owed = round2(sum(list, loanLeft)), people = new Set(list.filter(l => loanLeft(l) > 0).map(l => l.staffId)).size, cap = capPct();
  return `<section class="panel" id="loans"><div class="panel-h"><div><h2>Loans and other debts</h2><p class="muted small">${owed > 0 ? `${money(owed)} still owed by ${people} ${people === 1 ? 'person' : 'people'}` : 'Loans, products taken, cash short, uniforms: paid back a little at a time from their pay'}</p></div><button class="btn btn-sm btn-primary" data-act="newLoan">+ Add debt</button></div>
    <form class="cap-form" data-form="capSet">${pctField('Most that can come off one payout (contributions + debts)', 'cap-pct', 'maxDeduct', cap, { max: 100, step: 5, hint: cap ? `Up to ${cap}% of what they’re owed. You can still change the amounts in the Pay window.` : 'No limit. Set a limit so nobody goes home with nothing.' })}<button class="btn btn-sm" type="submit">Save limit</button></form>
    ${list.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Name</th><th>Given</th><th class="r">Amount</th><th>Paying back</th><th class="r">Still owed</th><th></th></tr></thead><tbody>${list.map(l => {
      const back = loanBack(l), left = loanLeft(l), end = loanEnd(l), due = loanDue(l);
      return `<tr><td><b>${esc(staffName(l.staffId))}</b><div><span class="tag-mini">${esc(debtType(l))}</span>${l.note ? ` <span class="muted small">${esc(l.note)}</span>` : ''}</div></td><td class="nowrap">${fmtDate(l.date)}</td><td class="r">${money(l.amount)}</td>
        <td class="small">${money(l.perDay || 0)} on ${esc(daysText(l.days))}<div class="meter-line"><i style="width:${Math.min(100, back / (l.amount || 1) * 100).toFixed(0)}%"></i></div><div class="muted">${money(back)} paid${left > 0 && end ? ` · done about ${fmtDate(end)}` : ''}${left > 0 && due.amt ? ` · ${money(due.amt)} comes off the next Pay` : ''}${l.paused ? ' · <b>paused</b>' : ''}</div></td>
        <td class="r">${left > 0 ? `<b>${money(left)}</b>` : chip({ kind: 'good', icon: '✓', label: 'Paid' })}</td>
        <td><div class="acts">${left > 0 ? `<button class="btn btn-sm" data-act="loanCash" data-id="${esc(l.id)}">Cash payment</button>` : ''}<button class="btn btn-sm btn-ghost" data-act="editLoan" data-id="${esc(l.id)}">Edit</button><button class="btn btn-sm btn-ghost" data-act="loanLedger" data-id="${esc(l.id)}">History</button><button class="btn btn-sm btn-ghost" data-act="delLoan" data-id="${esc(l.id)}">Delete</button></div></td></tr>`; }).join('')}</tbody></table></div>`
      : '<p class="empty">Nothing owed. Add a loan, products taken on credit, cash short or a uniform; pick the days it comes off their pay and how much each time.</p>'}
  </section>`;
}
export const capPct = () => Math.max(0, Math.min(100, Number((info().policy || {}).maxDeduct) || 0));
export function loanModal(l) {
  const c = l || { days: [1, 2, 3, 4, 5, 6], type: 'loan', date: today(), start: addDays(today(), 1) };
  openModal(l ? `Edit ${staffName(l.staffId)}’s ${debtType(l).toLowerCase()}` : 'Add a debt', `<form class="stack" data-form="loan" ${l ? `data-id="${esc(l.id)}"` : ''}>
    ${l ? `<p class="muted">${money(loanBack(l))} paid back so far · <b>${money(loanLeft(l))}</b> still owed</p>` : ''}
    <div class="fgrid">${field('Staff member', `<select id="m-lnstaff" name="staffId" required>${activeStaff().map(b => opt(b.id, b.name, b.id === c.staffId)).join('')}</select>`, 'm-lnstaff')}${field('What for', `<select id="m-lntype" name="type">${Object.entries(DEBT_TYPES).map(([k, v]) => opt(k, v, (c.type || 'loan') === k)).join('')}</select>`, 'm-lntype')}</div>
    <div class="fgrid">${field(`Amount (${cur()})`, `<input id="m-lnamt" name="amount" inputmode="decimal" required value="${l ? esc(l.amount) : ''}" placeholder="e.g. 5000">`, 'm-lnamt')}${field(`Each time (${cur()})`, `<input id="m-lnper" name="perDay" inputmode="decimal" required value="${l ? esc(l.perDay) : ''}" placeholder="e.g. 100">`, 'm-lnper')}</div>
    <div class="chips-row" role="group" aria-label="Quick amounts each time">${[50, 100, 150, 200, 300, 500].map(v => `<button type="button" class="chip-btn" data-setval="m-lnper" data-v="${v}">${money(v)}</button>`).join('')}</div>
    <div class="fgrid">${field('Date given', `<input id="m-lndate" name="date" type="date" value="${esc(c.date)}" max="${today()}">`, 'm-lndate')}${field('Start taking it back on', `<input id="m-lnstart" name="start" type="date" value="${esc(c.start || c.date)}">`, 'm-lnstart')}</div>
    ${dayPick('day', c.days, { legend: 'Take it on these days', strip: true, hint: 'On these days it comes off when you tap <b>Pay</b>. Paid once a week? The days in between add up.' })}
    ${field('Note', `<input id="m-lnnote" name="note" maxlength="100" value="${esc(c.note || '')}" placeholder="e.g. Hospital bill, 2 pomades, short on Dec 12">`, 'm-lnnote')}
    <label class="check"><input type="checkbox" name="paused" ${c.paused ? 'checked' : ''}> Pause it for now (nothing comes off until you untick this)</label>
    <p class="muted small" id="m-lnend" aria-live="polite"></p>
    <p class="err" id="m-err" hidden></p>${mFoot(l ? 'Save changes' : 'Save')}</form>`);
  loanPreview();
}
// "Paid back in about 50 days · around Mar 4" while typing
export function loanPreview() {
  const f = document.querySelector('form[data-form="loan"]'), out = $('#m-lnend'); if (!f || !out) return;
  const old = f.dataset.id ? (S.loans || []).find(x => x.id === f.dataset.id) : null;
  const amt = round2(num(f.amount.value) - (old ? loanBack(old) : 0)), per = num(f.perDay.value), days = [...f.querySelectorAll('input[name=day]:checked')].map(x => +x.value);
  if (!(amt > 0) || !(per > 0) || !days.length) { out.textContent = days.length ? '' : 'Pick at least one day.'; return; }
  const end = loanEnd({ amount: amt, perDay: per, days, start: f.start.value || today(), date: today(), pays: [] });
  out.textContent = `Paid back in ${Math.ceil(amt / per)} payment${Math.ceil(amt / per) === 1 ? '' : 's'}${end ? `, around ${fmtDate(end)}` : ''}, if every ${daysText(days)} is taken.`;
}
document.addEventListener('input', e => { if (e.target.closest && e.target.closest('form[data-form="loan"]')) loanPreview(); });
document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-setval]'); if (!b) return; const i = document.getElementById(b.dataset.setval); if (i) { i.value = b.dataset.v; i.dispatchEvent(new Event('input', { bubbles: true })); } });
document.addEventListener('change', e => { if (e.target.closest && e.target.closest('form[data-form="loan"]')) loanPreview(); });

function cashModal(l) {
  openModal(`Cash payment · ${staffName(l.staffId)}`, `<form class="stack" data-form="loanCash" data-id="${esc(l.id)}">
    <p class="muted">Still owed: <b>${money(loanLeft(l))}</b></p>
    <div class="fgrid">${field(`Amount (${cur()})`, `<input id="m-lcamt" name="amount" inputmode="decimal" required placeholder="e.g. 1000">`, 'm-lcamt')}${field('Date', `<input id="m-lcdate" name="date" type="date" value="${today()}" max="${today()}">`, 'm-lcdate')}</div>
    ${field('Note', '<input id="m-lcnote" name="note" maxlength="100" placeholder="e.g. From his 13th month">', 'm-lcnote')}
    <p class="hint">Money they handed back outside of their pay. It doesn’t change their daily pay.</p>
    <p class="err" id="m-err" hidden></p>${mFoot('Record payment')}</form>`);
}
export function ledgerHTML(l, edit = false) {
  let bal = l.amount;
  const rows = (l.pays || []).map((p, i) => ({ p, i })).sort((a, b) => a.p.d.localeCompare(b.p.d) || (a.p.at || 0) - (b.p.at || 0)).map(({ p, i }) => { bal = round2(bal - (p.amt || 0));
    return `<tr><td class="nowrap">${fmtDate(p.d)}</td><td>${p.kind === 'cash' ? 'Cash payment' : p.kind === 'skip' ? 'Payout, nothing taken' : 'Taken from pay'}${p.note ? `<div class="muted small">${esc(p.note)}</div>` : ''}</td><td class="r">${p.amt ? '−' + money(p.amt) : '—'}</td><td class="r"><b>${money(bal)}</b></td>${edit ? `<td><button class="btn btn-sm btn-ghost" data-act="loanUnpay" data-id="${esc(l.id)}" data-i="${i}">Remove</button></td>` : ''}</tr>`; });
  return `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Date</th><th>What</th><th class="r">Amount</th><th class="r">Balance</th>${edit ? '<th></th>' : ''}</tr></thead><tbody>
    <tr><td class="nowrap">${fmtDate(l.date)}</td><td>${esc(debtType(l))}${l.note ? `<div class="muted small">${esc(l.note)}</div>` : ''}</td><td class="r">${money(l.amount)}</td><td class="r"><b>${money(l.amount)}</b></td>${edit ? '<td></td>' : ''}</tr>${rows.join('')}</tbody></table></div>`;
}

// ---------- government contributions collected when paying (instead of on payslips) ----------
// staff.govCollect = 'payout', staff.govDays = weekdays. Each payout on or after those days takes
// (month's share × collection days so far ÷ collection days in the month) − what's already been collected this month.
// The month's share comes from the fixed amount in Staff → Edit, or last month's pay; on the last collection day of the
// month it uses this month's real pay so far, so the month ends right. Saved on the payout: payouts/{id}.gov.
export const govAtPay = b => !!(b && b.gov && b.govCollect === 'payout');
const ymOf = d => d.slice(0, 7);
const monthDays = ym => { const [y, m] = ym.split('-').map(Number), n = new Date(y, m, 0).getDate(); return Array.from({ length: n }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`); };
const earnedIn = (b, from, to) => { const P = payFor(b, [from, to]); return round2((P.base || 0) + (P.comm || 0) + (P.dep || 0)); };
export const govTaken = (id, ym) => round2(sum((S.payouts || []).filter(p => p.barberId === id && p.gov && p.gov.ym === ym), p => p.gov.ee || 0));
export function govDue(b, on = today()) {
  if (!govAtPay(b)) return null;
  const ym = ymOf(on), all = monthDays(ym), days = (b.govDays && b.govDays.length ? b.govDays : [6]).map(Number);
  const coll = all.filter(d => days.includes(parseYmd(d).getDay())), k = coll.filter(d => d <= on).length, n = coll.length || 1, last = k >= n;
  const prev = monthDays(ymOf(addDays(`${ym}-01`, -1))), basis = Number(b.govBasis) || 0;
  const pay = basis || (last ? earnedIn(b, `${ym}-01`, on) : earnedIn(b, prev[0], prev[prev.length - 1]) || round2(earnedIn(b, `${ym}-01`, on) / Math.max(1, all.filter(d => d <= on).length) * all.length));
  const G = govFor(pay), share = round2(G.ee * k / n), taken = govTaken(b.id, ym), amt = round2(share - taken);
  return { ym, amt, k, n, last, month: G.ee, pay, taken, G };
}
// ---------- the Pay window ----------
// Contributions first, then debts (oldest first), trimmed to the limit (policy.maxDeduct % of what's owed).
export function payDeductions(b, owed, on = today()) {
  const g = govDue(b, on), ls = openLoans(b.id).sort((x, y) => x.date.localeCompare(y.date)), cap = capPct(), room0 = cap ? round2(Math.max(0, owed) * cap / 100) : Infinity;
  let room = room0; const lines = [];
  if (g && g.amt !== 0) { const a = g.amt > 0 ? round2(Math.min(g.amt, room)) : g.amt; room = round2(room - Math.max(0, a)); lines.push({ kind: 'gov', want: g.amt, amt: a, g }); }
  for (const l of ls) { const d = loanDue(l, on), a = round2(Math.min(d.amt, Math.max(0, room))); room = round2(room - a); lines.push({ kind: 'loan', l, d, want: d.amt, amt: a }); }
  return { lines, cap, room0, total: round2(sum(lines, x => x.amt)) };
}
export function payLoanFields(b, owed, on = today()) {
  const D = payDeductions(b, owed, on); if (!D.lines.length) return '';
  const wd = DAYS[parseYmd(on).getDay()];
  return `<div class="pay-loans"><p class="eyebrow">Taken off this payout</p>${D.lines.map(x => {
    if (x.kind === 'gov') { const g = x.g;
      return field(`SSS, PhilHealth and Pag-IBIG · ${g.k} of ${g.n} this month`, `<input id="m-gov" name="govAmt" inputmode="decimal" value="${x.amt}" data-ded="gov" data-ym="${esc(g.ym)}">`, 'm-gov')
        + `<p class="hint">${money(g.month)} for the month${Number(b.govBasis) ? ' (fixed amount)' : g.last ? ' (this month’s real pay)' : ' (estimate from last month)'}, ${money(g.taken)} taken so far.${g.amt < 0 ? ' It was over: this gives some back.' : ''}${x.amt < x.want ? ` Limited from ${money(x.want)}.` : ''}</p>`; }
    const l = x.l, d = x.d;
    return field(`${esc(debtType(l))}: ${money(loanLeft(l))} left of ${money(l.amount)}${l.note ? ` · ${esc(l.note)}` : ''}`, `<input id="m-ln-${esc(l.id)}" name="loan_${esc(l.id)}" inputmode="decimal" value="${x.amt || 0}" data-loan="${esc(l.id)}" data-ded="loan">`, `m-ln-${esc(l.id)}`)
      + `<p class="hint">${d.n ? `${money(l.perDay)} × ${d.n} day${d.n === 1 ? '' : 's'} (${esc(daysText(l.days))})` : `${wd} isn’t one of its days`}${x.amt < x.want ? `, limited from ${money(x.want)}` : ''}. Change it or put 0 to skip; skipped days aren’t added later.</p>`; }).join('')}
    ${D.cap ? `<p class="muted small">Limit: up to ${D.cap}% of what’s owed (${money(D.room0)}). Change it in Payroll → Loans & debts.</p>` : ''}</div>`;
}
export const payLoanTotal = f => round2(sum([...f.querySelectorAll('input[data-ded]')], i => i.dataset.ded === 'gov' ? num(i.value) : Math.max(0, num(i.value))));
export const payGov = f => { const i = f.querySelector('input[data-ded=gov]'); return i ? { ym: i.dataset.ym, ee: round2(num(i.value)) } : null; };
// keep "Amount" = owed − loan payments while the owner edits the loan lines (unless they typed their own amount)
document.addEventListener('input', e => {
  const f = e.target.closest && e.target.closest('form[data-form="payout"]'); if (!f) return;
  if (e.target.id === 'm-pamt') { f.dataset.typed = '1'; return; }
  if (e.target.dataset.ded && !f.dataset.typed && f.dataset.owed) { const a = $('#m-pamt'); if (a) a.value = Math.max(0, round2(num(f.dataset.owed) - payLoanTotal(f))) || ''; }
});
// after a payout is saved: write each loan line (a 0 still marks the day as covered)
export async function saveLoanPays(f, staffId, on, pid) {
  const msgs = [];
  for (const i of f.querySelectorAll('input[data-loan]')) {
    const l = (S.loans || []).find(x => x.id === i.dataset.loan); if (!l) continue;
    const amt = round2(Math.min(loanLeft(l), Math.max(0, num(i.value))));
    const p = { d: on, amt, kind: amt > 0 ? 'pay' : 'skip', at: Date.now(), by: meName(), ...(pid ? { pid } : {}) };
    if (await patch('loans', l.id, { pays: [...(l.pays || []), p] })) { if (amt > 0) msgs.push(money(amt)); }
  }
  if (msgs.length) logAct('money', `Took ${msgs.join(' + ')} off ${staffName(staffId)}'s debts`);
  return msgs.length;
}
// check the loan lines before saving the payout
export function checkLoanFields(f) {
  for (const i of f.querySelectorAll('input[data-ded]')) { const v = String(i.value).trim(); if (v && !(i.dataset.ded === 'gov' ? Number.isFinite(num(v)) : num(v) >= 0)) return 'Check the amounts taken off.'; }
  return '';
}

Object.assign(ACT, {
  newLoan() { if (!activeStaff().length) return toast('Add staff first.', 'bad'); loanModal(); },
  editLoan(el) { const l = (S.loans || []).find(x => x.id === el.dataset.id); if (l) loanModal(l); },
  loanCash(el) { const l = (S.loans || []).find(x => x.id === el.dataset.id); if (l) cashModal(l); },
  loanLedger(el) { const l = (S.loans || []).find(x => x.id === el.dataset.id); if (l) openModal(`${staffName(l.staffId)} · ${debtType(l).toLowerCase()} history`, `${ledgerHTML(l, true)}<p class="hint">Remove a line if it was a mistake; the balance goes back up. Removing a line taken from pay doesn’t change the payout itself.</p><div class="modal-f"><button type="button" class="btn btn-primary" data-act="closeModal">Done</button></div>`); },
  async delLoan(el) { if (!armed(el)) return; const l = (S.loans || []).find(x => x.id === el.dataset.id); if (l && await del('loans', l.id)) { logAct('money', `Deleted ${staffName(l.staffId)}'s ${money(l.amount)} ${debtType(l).toLowerCase()}${(l.pays || []).length ? ` (${money(loanBack(l))} had been paid back)` : ''}`); toast('Deleted'); } },
  async loanUnpay(el) { if (!armed(el)) return; const l = (S.loans || []).find(x => x.id === el.dataset.id), i = +el.dataset.i; if (!l || !(l.pays || [])[i]) return; const p = l.pays[i], pays = l.pays.filter((_, k) => k !== i);
    if (await patch('loans', l.id, { pays })) { logAct('money', `Removed a ${money(p.amt || 0)} line (${fmtDate(p.d)}) from ${staffName(l.staffId)}'s ${debtType(l).toLowerCase()}`); toast('Line removed'); ACT.loanLedger({ dataset: { id: l.id } }); } }
});
Object.assign(FORM, {
  async loan(f) {
    const fd = new FormData(f), id = f.dataset.id, old = id ? (S.loans || []).find(x => x.id === id) : null;
    const perDay = round2(num(fd.get('perDay'))), days = pickedDays(fd, 'day'), note = String(fd.get('note') || '').trim(), type = DEBT_TYPES[fd.get('type')] ? String(fd.get('type')) : 'loan';
    const staffId = String(fd.get('staffId') || ''), amount = round2(num(fd.get('amount'))), paused = fd.has('paused');
    if (!staffById(staffId)) return modalErr(f, 'Pick the staff member.');
    if (!(amount > 0)) return modalErr(f, 'Enter the amount.');
    if (old && amount < loanBack(old)) return modalErr(f, `They’ve already paid back ${money(loanBack(old))}. The amount can’t be less than that.`);
    if (!(perDay > 0)) return modalErr(f, 'Enter how much comes off each time.');
    if (!days.length) return modalErr(f, 'Pick at least one day.');
    const date = String(fd.get('date') || today()), start0 = String(fd.get('start') || date), start = start0 < date ? date : start0;
    const rec = { staffId, type, amount, date, start, perDay: Math.min(perDay, amount), days, note, paused };
    if (old) {
      if (await patch('loans', id, rec)) { logAct('money', `Changed ${staffName(staffId)}'s ${DEBT_TYPES[type].toLowerCase()}: ${money(amount)}, ${money(perDay)} on ${daysText(days)}${paused ? ', paused' : ''}`); closeModal(); toast('Saved'); }
      return;
    }
    if (await put('loans', newId(), { ...rec, pays: [], at: Date.now(), by: meName() })) { logAct('money', `${DEBT_TYPES[type]} for ${staffName(staffId)}: ${money(amount)}, ${money(perDay)} back on ${daysText(days)}${note ? ` · ${note}` : ''}`); closeModal(); toast('Saved'); }
  },
  async capSet(f) { const v = Math.max(0, Math.min(100, Math.round(num(new FormData(f).get('maxDeduct'))))); if (await saveInfo({ policy: { ...(info().policy || {}), maxDeduct: v } })) toast(v ? `Limit saved: up to ${v}% of a payout` : 'No limit'); },
  async loanCash(f) {
    const fd = new FormData(f), l = (S.loans || []).find(x => x.id === f.dataset.id); if (!l) return;
    const amt = round2(num(fd.get('amount'))), left = loanLeft(l);
    if (!(amt > 0)) return modalErr(f, 'Enter the amount.');
    if (amt > left) return modalErr(f, `That’s more than what’s left (${money(left)}).`);
    const p = { d: String(fd.get('date') || today()), amt, kind: 'cash', note: String(fd.get('note') || '').trim(), at: Date.now(), by: meName() };
    if (await patch('loans', l.id, { pays: [...(l.pays || []), p] })) { logAct('money', `${staffName(l.staffId)} paid ${money(amt)} cash on their loan`); closeModal(); toast(amt >= left ? 'Loan fully paid' : `${money(round2(left - amt))} left`); }
  }
});
