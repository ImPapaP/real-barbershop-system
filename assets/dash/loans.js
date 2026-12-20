// Dashboard · Staff loans (utang): bigger money a staff member borrows from the shop and pays back a little at a time.
// loans/{id} { staffId, amount, date (given), start (first day it's taken back), perDay, days: [0–6 weekdays, Sun = 0],
//   note, at, by, pays: [{ d (date), amt, kind: 'pay' (taken from a payout) | 'skip' (payout with nothing taken) | 'cash', pid?, note?, at, by }] }
// On each weekday the owner ticked (Sun–Sat), perDay comes off when the owner taps Pay for that person. If several of those
// days passed since the last payout (weekly pay), they add up. A payout covers the days up to its date, so a skipped
// day is not caught up later. It never takes more than what's left. Cash handed back comes off the balance any time.
// Only the owner (boss) can see or change loans; each staff member can read their own (Staff app → My pay).
import { DAYS, esc, sum } from '../shared.js';
import { ACT, FORM, S } from './state.js';
import { $, activeStaff, addDays, armed, chip, cur, del, field, fmtDate, money, newId, num, parseYmd, patch, put, round2, staffById, staffName, toast, today } from './core.js';
import { closeModal, mFoot, modalErr, openModal } from './modals.js';
import { logAct, meName } from './access.js';

const opt = (v, label, sel) => `<option value="${esc(v)}" ${sel ? 'selected' : ''}>${esc(label)}</option>`;
export const loanBack = l => round2(sum(l.pays || [], p => p.amt || 0));
export const loanLeft = l => round2(Math.max(0, (l.amount || 0) - loanBack(l)));
export const loansOf = id => (S.loans || []).filter(l => l.staffId === id);
export const openLoans = id => loansOf(id).filter(l => loanLeft(l) > 0);
export const daysText = days => { const d = [...(days || [])].sort(); return d.length === 7 ? 'every day' : d.length ? d.map(i => DAYS[i]).join(', ') : 'no days set'; };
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
  const left = loanLeft(l); if (left <= 0) return { amt: 0, n: 0 };
  const last = (l.pays || []).filter(p => p.kind !== 'cash').map(p => p.d).sort().pop();
  const from = last && addDays(last, 1) > (l.start || l.date) ? addDays(last, 1) : (l.start || l.date);
  const n = tickedDays(l.days, from, on);
  return { amt: round2(Math.min(left, (Number(l.perDay) || 0) * n)), n };
}
// about when it's fully paid back, if every ticked day is taken
export function loanEnd(l) {
  const per = Number(l.perDay) || 0, left = loanLeft(l); if (!per || !(l.days || []).length || left <= 0) return '';
  let need = Math.ceil(left / per), d = today() > (l.start || l.date) ? today() : (l.start || l.date);
  for (let i = 0; i < 1500; i++, d = addDays(d, 1)) if (l.days.includes(parseYmd(d).getDay()) && --need <= 0) return d;
  return '';
}

// ---------- Payroll page panel ----------
export function loansPanel() {
  const list = [...(S.loans || [])].sort((a, b) => (loanLeft(b) > 0) - (loanLeft(a) > 0) || b.date.localeCompare(a.date));
  const owed = round2(sum(list, loanLeft)), people = new Set(list.filter(l => loanLeft(l) > 0).map(l => l.staffId)).size;
  return `<section class="panel" id="loans"><div class="panel-h"><div><h2>Loans</h2><p class="muted small">${owed > 0 ? `${money(owed)} still owed by ${people} ${people === 1 ? 'person' : 'people'}` : 'Bigger amounts paid back a little at a time from their daily pay'}</p></div><button class="btn btn-sm btn-primary" data-act="newLoan">+ Loan</button></div>
    ${list.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Name</th><th>Given</th><th class="r">Loan</th><th>Paying back</th><th class="r">Still owed</th><th></th></tr></thead><tbody>${list.map(l => {
      const back = loanBack(l), left = loanLeft(l), end = loanEnd(l), due = loanDue(l);
      return `<tr><td><b>${esc(staffName(l.staffId))}</b>${l.note ? `<div class="muted small">${esc(l.note)}</div>` : ''}</td><td class="nowrap">${fmtDate(l.date)}</td><td class="r">${money(l.amount)}</td>
        <td class="small">${money(l.perDay || 0)} on ${esc(daysText(l.days))}<div class="meter-line"><i style="width:${Math.min(100, back / (l.amount || 1) * 100).toFixed(0)}%"></i></div><div class="muted">${money(back)} paid${left > 0 && end ? ` · done about ${fmtDate(end)}` : ''}${left > 0 && due.amt ? ` · ${money(due.amt)} comes off the next Pay` : ''}</div></td>
        <td class="r">${left > 0 ? `<b>${money(left)}</b>` : chip({ kind: 'good', icon: '✓', label: 'Paid' })}</td>
        <td><div class="acts">${left > 0 ? `<button class="btn btn-sm" data-act="loanCash" data-id="${esc(l.id)}">Cash payment</button><button class="btn btn-sm btn-ghost" data-act="editLoan" data-id="${esc(l.id)}">Edit</button>` : ''}<button class="btn btn-sm btn-ghost" data-act="loanLedger" data-id="${esc(l.id)}">History</button>${(l.pays || []).length ? '' : `<button class="btn btn-sm btn-ghost" data-act="delLoan" data-id="${esc(l.id)}">Delete</button>`}</div></td></tr>`; }).join('')}</tbody></table></div>`
      : '<p class="empty">No loans. Add one when a staff member borrows a bigger amount; pick the days it comes off their pay and how much each day.</p>'}
  </section>`;
}
const dayPicker = (days = [1, 2, 3, 4, 5, 6]) => `<fieldset class="loan-days"><legend>Take it on these days</legend><div class="seg">${DAYS.map((d, i) => `<label><input type="checkbox" name="day" value="${i}" ${days.includes(i) ? 'checked' : ''}> ${d}</label>`).join('')}</div>
  <p class="hint">On these days, the amount comes off when you tap <b>Pay</b> for them. Paying once a week? The days in between add up.</p></fieldset>`;
export function loanModal(l) {
  openModal(l ? `Edit ${staffName(l.staffId)}’s loan` : 'Loan', `<form class="stack" data-form="loan" ${l ? `data-id="${esc(l.id)}"` : ''}>
    ${l ? `<p class="muted">${money(l.amount)} given ${fmtDate(l.date)} · <b>${money(loanLeft(l))}</b> still owed</p>`
      : `<div class="fgrid">${field('Staff member', `<select id="m-lnstaff" name="staffId" required>${activeStaff().map(b => opt(b.id, b.name)).join('')}</select>`, 'm-lnstaff')}${field(`Loan amount (${cur()})`, '<input id="m-lnamt" name="amount" inputmode="decimal" required placeholder="e.g. 5000">', 'm-lnamt')}</div>
      <div class="fgrid">${field('Date given', `<input id="m-lndate" name="date" type="date" value="${today()}" max="${today()}">`, 'm-lndate')}${field('Start taking it back on', `<input id="m-lnstart" name="start" type="date" value="${addDays(today(), 1)}" min="${today()}">`, 'm-lnstart')}</div>`}
    ${field(`Amount each day (${cur()})`, `<input id="m-lnper" name="perDay" inputmode="decimal" required value="${l ? esc(l.perDay) : ''}" placeholder="e.g. 100">`, 'm-lnper')}
    ${dayPicker(l ? l.days : undefined)}
    ${field('Note', `<input id="m-lnnote" name="note" maxlength="100" value="${l ? esc(l.note || '') : ''}" placeholder="e.g. Hospital bill, cash from the owner">`, 'm-lnnote')}
    <p class="muted small" id="m-lnend" aria-live="polite"></p>
    <p class="err" id="m-err" hidden></p>${mFoot(l ? 'Save changes' : 'Save loan')}</form>`);
  loanPreview();
}
// "Paid back in about 50 days · around Mar 4" while typing
export function loanPreview() {
  const f = document.querySelector('form[data-form="loan"]'), out = $('#m-lnend'); if (!f || !out) return;
  const old = f.dataset.id ? (S.loans || []).find(x => x.id === f.dataset.id) : null;
  const amt = old ? loanLeft(old) : num(f.amount && f.amount.value), per = num(f.perDay.value), days = [...f.querySelectorAll('input[name=day]:checked')].map(x => +x.value);
  if (!(amt > 0) || !(per > 0) || !days.length) { out.textContent = days.length ? '' : 'Pick at least one day.'; return; }
  const end = loanEnd({ amount: amt, perDay: per, days, start: old ? today() : (f.start ? f.start.value : today()), date: today(), pays: [] });
  out.textContent = `Paid back in ${Math.ceil(amt / per)} payment${Math.ceil(amt / per) === 1 ? '' : 's'}${end ? `, around ${fmtDate(end)}` : ''}, if every ${daysText(days)} is taken.`;
}
document.addEventListener('input', e => { if (e.target.closest && e.target.closest('form[data-form="loan"]')) loanPreview(); });
document.addEventListener('change', e => { if (e.target.closest && e.target.closest('form[data-form="loan"]')) loanPreview(); });

function cashModal(l) {
  openModal(`Cash payment · ${staffName(l.staffId)}`, `<form class="stack" data-form="loanCash" data-id="${esc(l.id)}">
    <p class="muted">Still owed: <b>${money(loanLeft(l))}</b></p>
    <div class="fgrid">${field(`Amount (${cur()})`, `<input id="m-lcamt" name="amount" inputmode="decimal" required placeholder="e.g. 1000">`, 'm-lcamt')}${field('Date', `<input id="m-lcdate" name="date" type="date" value="${today()}" max="${today()}">`, 'm-lcdate')}</div>
    ${field('Note', '<input id="m-lcnote" name="note" maxlength="100" placeholder="e.g. From his 13th month">', 'm-lcnote')}
    <p class="hint">Money they handed back outside of their pay. It doesn’t change their daily pay.</p>
    <p class="err" id="m-err" hidden></p>${mFoot('Record payment')}</form>`);
}
export function ledgerHTML(l) {
  let bal = l.amount;
  const rows = [...(l.pays || [])].sort((a, b) => a.d.localeCompare(b.d) || (a.at || 0) - (b.at || 0)).map(p => { bal = round2(bal - (p.amt || 0));
    return `<tr><td class="nowrap">${fmtDate(p.d)}</td><td>${p.kind === 'cash' ? 'Cash payment' : p.kind === 'skip' ? 'Payout, nothing taken' : 'Taken from pay'}${p.note ? `<div class="muted small">${esc(p.note)}</div>` : ''}</td><td class="r">${p.amt ? '−' + money(p.amt) : '—'}</td><td class="r"><b>${money(bal)}</b></td></tr>`; });
  return `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Date</th><th>What</th><th class="r">Amount</th><th class="r">Balance</th></tr></thead><tbody>
    <tr><td class="nowrap">${fmtDate(l.date)}</td><td>Loan given${l.note ? `<div class="muted small">${esc(l.note)}</div>` : ''}</td><td class="r">${money(l.amount)}</td><td class="r"><b>${money(l.amount)}</b></td></tr>${rows.join('')}</tbody></table></div>`;
}

// ---------- the Pay window: loan lines ----------
// Inputs named loan_<id>, filled with what's due today. The payout amount is "Owed now" minus these.
export function payLoanFields(b, on = today()) {
  const ls = openLoans(b.id); if (!ls.length) return '';
  return `<div class="pay-loans"><p class="eyebrow">Loan payment</p>${ls.map(l => { const d = loanDue(l, on), wd = DAYS[parseYmd(on).getDay()];
    return field(`${money(loanLeft(l))} left of ${money(l.amount)}${l.note ? ` · ${esc(l.note)}` : ''}`, `<input id="m-ln-${esc(l.id)}" name="loan_${esc(l.id)}" inputmode="decimal" value="${d.amt || 0}" data-loan="${esc(l.id)}">`, `m-ln-${esc(l.id)}`)
      + `<p class="hint">${d.n ? `${money(l.perDay)} × ${d.n} day${d.n === 1 ? '' : 's'} (${esc(daysText(l.days))})` : `${wd} isn’t a loan day for this one`}. Change it or put 0 to skip; skipped days aren’t added later.</p>`; }).join('')}</div>`;
}
export const payLoanTotal = f => round2(sum([...f.querySelectorAll('input[data-loan]')], i => Math.max(0, num(i.value))));
// keep "Amount" = owed − loan payments while the owner edits the loan lines (unless they typed their own amount)
document.addEventListener('input', e => {
  const f = e.target.closest && e.target.closest('form[data-form="payout"]'); if (!f) return;
  if (e.target.id === 'm-pamt') { f.dataset.typed = '1'; return; }
  if (e.target.dataset.loan && !f.dataset.typed && f.dataset.owed) { const a = $('#m-pamt'); if (a) a.value = Math.max(0, round2(num(f.dataset.owed) - payLoanTotal(f))) || ''; }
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
  if (msgs.length) logAct('money', `Took ${msgs.join(' + ')} off ${staffName(staffId)}'s loan`);
  return msgs.length;
}
// check the loan lines before saving the payout
export function checkLoanFields(f) {
  for (const i of f.querySelectorAll('input[data-loan]')) { const v = String(i.value).trim(); if (v && !(num(v) >= 0)) return 'Check the loan payment amount.'; }
  return '';
}

Object.assign(ACT, {
  newLoan() { if (!activeStaff().length) return toast('Add staff first.', 'bad'); loanModal(); },
  editLoan(el) { const l = (S.loans || []).find(x => x.id === el.dataset.id); if (l) loanModal(l); },
  loanCash(el) { const l = (S.loans || []).find(x => x.id === el.dataset.id); if (l) cashModal(l); },
  loanLedger(el) { const l = (S.loans || []).find(x => x.id === el.dataset.id); if (l) openModal(`${staffName(l.staffId)} · loan history`, `${ledgerHTML(l)}<div class="modal-f"><button type="button" class="btn btn-primary" data-act="closeModal">Done</button></div>`); },
  async delLoan(el) { if (!armed(el)) return; const l = (S.loans || []).find(x => x.id === el.dataset.id); if (l && await del('loans', l.id)) { logAct('money', `Deleted ${staffName(l.staffId)}'s ${money(l.amount)} loan`); toast('Loan deleted'); } }
});
Object.assign(FORM, {
  async loan(f) {
    const fd = new FormData(f), id = f.dataset.id, old = id ? (S.loans || []).find(x => x.id === id) : null;
    const perDay = round2(num(fd.get('perDay'))), days = fd.getAll('day').map(Number).filter(n => n >= 0 && n <= 6), note = String(fd.get('note') || '').trim();
    if (!(perDay > 0)) return modalErr(f, 'Enter how much comes off each day.');
    if (!days.length) return modalErr(f, 'Pick at least one day.');
    if (old) {
      if (await patch('loans', id, { perDay, days, note })) { logAct('money', `Changed ${staffName(old.staffId)}'s loan to ${money(perDay)} on ${daysText(days)}`); closeModal(); toast('Loan updated'); }
      return;
    }
    const staffId = String(fd.get('staffId') || ''), amount = round2(num(fd.get('amount')));
    if (!staffById(staffId)) return modalErr(f, 'Pick the staff member.');
    if (!(amount > 0)) return modalErr(f, 'Enter the loan amount.');
    if (perDay > amount) return modalErr(f, 'The amount each day is more than the loan.');
    const date = String(fd.get('date') || today()), start = String(fd.get('start') || addDays(today(), 1));
    const rec = { staffId, amount, date, start: start < date ? date : start, perDay, days, note, pays: [], at: Date.now(), by: meName() };
    if (await put('loans', newId(), rec)) { logAct('money', `Lent ${staffName(staffId)} ${money(amount)}, ${money(perDay)} back on ${daysText(days)}${note ? ` · ${note}` : ''}`); closeModal(); toast('Loan saved'); }
  },
  async loanCash(f) {
    const fd = new FormData(f), l = (S.loans || []).find(x => x.id === f.dataset.id); if (!l) return;
    const amt = round2(num(fd.get('amount'))), left = loanLeft(l);
    if (!(amt > 0)) return modalErr(f, 'Enter the amount.');
    if (amt > left) return modalErr(f, `That’s more than what’s left (${money(left)}).`);
    const p = { d: String(fd.get('date') || today()), amt, kind: 'cash', note: String(fd.get('note') || '').trim(), at: Date.now(), by: meName() };
    if (await patch('loans', l.id, { pays: [...(l.pays || []), p] })) { logAct('money', `${staffName(l.staffId)} paid ${money(amt)} cash on their loan`); closeModal(); toast(amt >= left ? 'Loan fully paid' : `${money(round2(left - amt))} left`); }
  }
});
