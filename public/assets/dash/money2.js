// Dashboard · Money extras (owner):
//  - Monthly bills (rent, electricity, water, internet, Firebase, Semaphore, the domain…): set each bill once with its
//    usual amount and due day; it shows as due a few days before, turns red when late, and "Pay" records the expense
//    (last time's amount filled in). bills/{id} { name, cat, amount, varies, day, every: 'month'|'year', month, method, active }
//    Payments are ordinary expenses with billId + billFor ('2026-12' or '2026' for yearly bills).
//  - Budgets per expense category for the month (info.policy.budgets), with a warning when a category goes over.
//  - Text credits left on Semaphore (server: smsBalance), with a warning when they run low.
//  - Payout file for paying staff online: a CSV of unpaid payslips for people paid by GCash, Maya or bank, using the
//    account each person has in Staff → Edit (owner-only). The owner uploads it to PayMongo or the bank herself.
import { esc, sum } from '../shared.js';
import { ACT, EXP_CATS, FORM, METHODS, S } from './state.js';
import { armed, chip, del, field, fmtDate, info, money, newId, num, opt, parseYmd, pol, put, render, round2, today, toast } from './core.js';
import { closeModal, modalErr, openModal } from './modals.js';
import { logAct } from './access.js';
import { saveInfo } from './forms.js';
import { call, db } from '../fb.js';
import { saveBlob } from './money.js';
import { payslip } from './payroll.js';
import { staffAll } from './core.js';

// ---------- monthly bills ----------
const lastDay = ym => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate();
const yDue = (b, y) => { const ym = `${y}-${String(b.month || 1).padStart(2, '0')}`; return `${ym}-${String(Math.min(b.day || 1, lastDay(ym))).padStart(2, '0')}`; };
// a yearly bill belongs to this year until 30 days after its due date, then to next year
const yearOf = (b, d) => { const y = +d.slice(0, 4); return (parseYmd(d) - parseYmd(yDue(b, y))) / 864e5 > 30 ? y + 1 : y; };
const periodOf = (b, d = today()) => b.every === 'year' ? String(yearOf(b, d)) : d.slice(0, 7);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function dueDate(b, d = today()) {
  if (b.every === 'year') return yDue(b, yearOf(b, d));
  const ym = d.slice(0, 7); return `${ym}-${String(Math.min(b.day || 1, lastDay(ym))).padStart(2, '0')}`;
}
export const paidFor = (b, per = periodOf(b)) => (S.expenses || []).filter(e => e.billId === b.id && e.billFor === per).sort((x, y) => y.date.localeCompare(x.date))[0] || null;
const lastPaid = b => (S.expenses || []).filter(e => e.billId === b.id).sort((x, y) => y.date.localeCompare(x.date))[0] || null;
export function billState(b) {
  const p = paidFor(b), due = dueDate(b), days = Math.round((parseYmd(due) - parseYmd(today())) / 864e5);
  if (p) return { p, due, days, kind: 'good', icon: '✓', label: `Paid ${fmtDate(p.date)}` };
  if (days < 0) return { due, days, kind: 'bad', icon: '!', label: `${-days} day${days === -1 ? '' : 's'} late` };
  if (days <= 5) return { due, days, kind: 'warn', icon: '◷', label: days === 0 ? 'Due today' : `Due in ${days} day${days === 1 ? '' : 's'}` };
  return { due, days, kind: 'mute', icon: '◷', label: `Due ${fmtDate(due)}` };
}
const activeBills = () => (S.bills || []).filter(b => b.active !== false).sort((a, b) => dueDate(a).localeCompare(dueDate(b)));
export const billsDue = () => activeBills().filter(b => { const s = billState(b); return !s.p && s.days <= 3; });
const STARTER_BILLS = [
  { name: 'Rent', cat: 'Rent', amount: 25000, varies: false, day: 5 }, { name: 'Electricity (Meralco)', cat: 'Electricity', amount: 6000, varies: true, day: 20 },
  { name: 'Water', cat: 'Water', amount: 800, varies: true, day: 15 }, { name: 'Internet', cat: 'Internet', amount: 1699, varies: false, day: 10 },
  { name: 'Firebase / Google Cloud', cat: 'Software & online services', amount: 300, varies: true, day: 3 }, { name: 'Semaphore text credits', cat: 'Software & online services', amount: 1000, varies: true, day: 1 },
  { name: 'Domain name', cat: 'Software & online services', amount: 900, varies: false, day: 1, every: 'year', month: 1 },
];
export function billsPanel() {
  const list = activeBills(), month = today().slice(0, 7);
  const thisMonth = list.filter(b => b.every !== 'year' || dueDate(b).slice(0, 7) === month);
  const paid = round2(sum(thisMonth, b => (paidFor(b) || {}).amount || 0)), left = round2(sum(thisMonth.filter(b => !paidFor(b)), b => num(b.amount)));
  return `<section class="panel"><div class="panel-h"><h2>Monthly bills</h2><div class="row"><span class="muted small">This month: ${money(paid)} paid · ${money(left)} still to pay</span><button class="btn btn-sm btn-primary" data-act="billNew">+ Bill</button></div></div>
    ${list.length ? `<div class="tbl-wrap"><table class="tbl"><caption class="sr">Monthly bills</caption><thead><tr><th>Bill</th><th>Due</th><th class="r">Usual</th><th>This ${'period'}</th><th></th></tr></thead><tbody>
      ${list.map(b => { const st = billState(b), lp = lastPaid(b); return `<tr><td><b>${esc(b.name)}</b><div class="muted small">${esc(b.cat)}${b.varies ? ' · amount changes' : ''}${b.every === 'year' ? ' · yearly' : ''}</div></td>
        <td class="small">${b.every === 'year' ? `Every ${b.day} ${MON[(b.month || 1) - 1]}` : `Day ${b.day} of the month`}</td><td class="r num">${money(b.amount)}${lp && b.varies ? `<div class="muted small">last ${money(lp.amount)}</div>` : ''}</td>
        <td>${chip(st)}${st.p ? `<div class="muted small">${money(st.p.amount)} · ${esc(st.p.method || '')}</div>` : ''}</td>
        <td><div class="acts">${st.p ? '' : `<button class="btn btn-sm btn-primary" data-act="billPay" data-id="${esc(b.id)}">Pay</button>`}<button class="btn btn-sm btn-ghost" data-act="billEdit" data-id="${esc(b.id)}">Edit</button></div></td></tr>`; }).join('')}</tbody></table></div>
      <p class="muted small">Paying a bill records it as an expense. Bills show on the Overview 3 days before they’re due.</p>`
      : `<div class="empty-cta"><p class="empty">No bills yet. Add the shop’s usual bills once, and each month they’re one tap to record.</p><button class="btn" data-act="billStarter">Add the usual bills (rent, electricity, water, internet, Firebase, Semaphore, domain)</button></div>`}</section>`;
}
function billModal(b) {
  const c = b || { cat: 'Rent', day: 5, every: 'month', method: 'Cash' };
  openModal(b ? `Edit ${b.name}` : 'New bill', `<form class="stack" data-form="billSave" data-id="${esc(c.id || '')}">
    <div class="fgrid">${field('Name', `<input id="bl-n" name="name" required maxlength="50" value="${esc(c.name || '')}" placeholder="e.g. Rent, Meralco">`, 'bl-n')}${field('Category', `<select id="bl-c" name="cat">${EXP_CATS.map(x => opt(x, x, x === c.cat)).join('')}</select>`, 'bl-c')}</div>
    <div class="fgrid">${field('Usual amount (₱)', `<input id="bl-a" name="amount" inputmode="decimal" value="${esc(c.amount ?? '')}" required>`, 'bl-a')}${field('Usually paid by', `<select id="bl-m" name="method">${METHODS.map(x => opt(x, x, x === c.method)).join('')}</select>`, 'bl-m')}</div>
    <div class="fgrid three">${field('How often', `<select id="bl-e" name="every"><option value="month" ${c.every !== 'year' ? 'selected' : ''}>Every month</option><option value="year" ${c.every === 'year' ? 'selected' : ''}>Every year</option></select>`, 'bl-e')}${field('Due on day', `<input id="bl-d" name="day" type="number" min="1" max="31" value="${esc(c.day || 1)}">`, 'bl-d')}${field('Month (yearly bills)', `<select id="bl-mo" name="month">${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].map((m, i) => opt(String(i + 1), m, (c.month || 1) === i + 1)).join('')}</select>`, 'bl-mo')}</div>
    <label class="check"><input type="checkbox" name="varies" ${c.varies ? 'checked' : ''}> The amount changes each time (asks for the real amount when you pay)</label>
    <p class="err" id="m-err" hidden></p>
    <div class="modal-f">${b ? '<button type="button" class="btn btn-danger" data-act="billDel" style="margin-right:auto">Delete bill</button>' : ''}<button type="button" class="btn btn-ghost" data-act="closeModal">Cancel</button><button class="btn btn-primary" type="submit">Save</button></div></form>`);
}
function billPayModal(b) {
  const lp = lastPaid(b), amt = b.varies && lp ? lp.amount : b.amount;
  openModal(`Pay ${b.name}`, `<form class="stack" data-form="billPaid" data-id="${esc(b.id)}"><p class="muted">${b.every === 'year' ? `For ${periodOf(b)}` : `For ${fmtDate(today().slice(0, 8) + '01').replace(/^\d+ /, '')}`} · due ${esc(fmtDate(dueDate(b)))}</p>
    <div class="fgrid">${field('Amount paid (₱)', `<input id="bp-a" name="amount" inputmode="decimal" value="${esc(amt)}" required>`, 'bp-a')}${field('Date paid', `<input type="date" id="bp-d" name="date" value="${today()}" max="${today()}">`, 'bp-d')}</div>
    <div class="fgrid">${field('Paid by', `<select id="bp-m" name="method">${METHODS.map(x => opt(x, x, x === (b.method || 'Cash'))).join('')}</select>`, 'bp-m')}${field('Note (optional)', `<input id="bp-n" name="note" maxlength="80" placeholder="e.g. account no., reference">`, 'bp-n')}</div>
    ${b.varies ? `<p class="hint">Filled in with last time’s amount (${lp ? money(lp.amount) : 'none yet'}). Change it to this bill’s real amount.</p>` : ''}
    <p class="err" id="m-err" hidden></p><div class="modal-f"><button type="button" class="btn btn-ghost" data-act="closeModal">Cancel</button><button class="btn btn-primary" type="submit">Record payment</button></div></form>`);
}

// ---------- budgets ----------
export function budgetPanel() {
  const B = pol().budgets || {}, from = today().slice(0, 8) + '01', exps = (S.expenses || []).filter(e => e.date >= from && e.date <= today());
  const cats = EXP_CATS.filter(c => B[c] > 0 || exps.some(e => e.cat === c));
  const rows = cats.map(c => { const spent = round2(sum(exps.filter(e => e.cat === c), e => e.amount || 0)), bud = num(B[c]); return { c, spent, bud, pct: bud ? spent / bud : 0 }; });
  return `<section class="panel"><div class="panel-h"><h2>Budget this month</h2><button class="btn btn-sm" data-act="budgetEdit">Set budgets</button></div>
    ${rows.length ? `<div class="tbl-wrap"><table class="tbl"><caption class="sr">Budget this month</caption><thead><tr><th>Category</th><th class="r">Spent</th><th class="r">Budget</th><th>Used</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td>${esc(r.c)}</td><td class="r num">${money(r.spent)}</td><td class="r num">${r.bud ? money(r.bud) : '<span class="muted">—</span>'}</td><td>${r.bud ? `<div class="bud"><span class="bud-bar"><i class="${r.pct > 1 ? 'over' : r.pct > 0.85 ? 'near' : ''}" style="width:${Math.min(100, Math.round(r.pct * 100))}%"></i></span>${r.pct > 1 ? chip({ kind: 'bad', icon: '!', label: `${money(r.spent - r.bud)} over` }) : `<span class="small muted">${Math.round(r.pct * 100)}%</span>`}</div>` : '<span class="muted small">No budget</span>'}</td></tr>`).join('')}</tbody></table></div>`
      : '<p class="empty">No expenses this month yet. Set budgets to get a warning when a category goes over.</p>'}</section>`;
}
export const overBudget = () => { const B = pol().budgets || {}, from = today().slice(0, 8) + '01'; return Object.entries(B).filter(([c, v]) => v > 0 && sum((S.expenses || []).filter(e => e.cat === c && e.date >= from), e => e.amount || 0) > v).map(([c]) => c); };
function budgetModal() {
  const B = pol().budgets || {};
  openModal('Monthly budgets', `<form class="stack" data-form="budgetSave"><p class="muted small">Leave a category empty for no budget. The Overview warns when a category goes over.</p>
    <div class="fgrid">${EXP_CATS.filter(c => !['Equipment & furniture', 'Renovation'].includes(c)).map((c, i) => field(c, `<input id="bg-${i}" name="b_${esc(c)}" inputmode="decimal" value="${esc(B[c] || '')}" placeholder="₱">`, 'bg-' + i)).join('')}</div>
    <div class="modal-f"><button type="button" class="btn btn-ghost" data-act="closeModal">Cancel</button><button class="btn btn-primary" type="submit">Save budgets</button></div></form>`, true);
}

// ---------- text credits (Semaphore) ----------
export function smsCredit() {
  if (S.smsBal === undefined) { S.smsBal = null; call('smsBalance', {}).then(r => { S.smsBal = r && typeof r.credits === 'number' ? r.credits : false; render(); }).catch(() => { S.smsBal = false; }); }
  return S.smsBal;
}
export const smsLow = () => { const c = smsCredit(); return typeof c === 'number' && c < (pol().smsLow ?? 200); };
export function smsPanel() {
  const c = smsCredit(), low = pol().smsLow ?? 200;
  return `<section class="panel"><div class="panel-h"><h2>Text credits</h2><button class="btn btn-sm btn-ghost" data-act="smsRefresh">Check again</button></div>
    ${c === null ? '<p class="muted"><span class="spinner"></span> Checking Semaphore…</p>' : c === false ? '<p class="muted">Couldn’t reach Semaphore. Check that the Semaphore key is set on the server.</p>'
      : `<p class="big-num ${c < low ? 'down' : ''}">${Number(c).toLocaleString('en-PH')} <span class="muted small">credits left</span></p><p class="muted small">One text of up to 160 characters uses one credit. ${c < low ? '<b>Running low:</b> top up at semaphore.co, then record it under Monthly bills.' : `You’ll get a warning on the Overview below ${low} credits.`}</p>`}
    <form class="row small" data-form="smsLowSave"><label for="sl-n">Warn below</label><input id="sl-n" name="n" type="number" min="0" max="100000" class="num-in" value="${esc(low)}"><span>credits</span><button class="btn btn-sm" type="submit">Save</button></form></section>`;
}

// ---------- payout file (Payroll → Payslips) ----------
export async function payoutFile(c, slips) {
  const want = slips.filter(([b, s]) => s.draft && s.net > 0 && ['GCash', 'Maya', 'Bank transfer'].includes(b.payBy));
  if (!want.length) { toast('Nobody unpaid here is set to be paid by GCash, Maya or bank (Staff → Edit → Usually paid by).', 'bad'); return; }
  const priv = {}; await Promise.all(want.map(([b]) => db.doc(`staffPrivate/${b.id}`).get().then(d => { if (d.exists) priv[b.id] = d.data(); }).catch(() => {})));
  const missing = want.filter(([b]) => !(priv[b.id] && priv[b.id].payout && priv[b.id].payout.number)).map(([b]) => b.name);
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['Recipient name', 'Send to', 'Bank', 'Account or mobile number', 'Amount', 'Reference', 'Staff']];
  want.filter(([b]) => !missing.includes(b.name)).forEach(([b, s]) => { const p = priv[b.id].payout; rows.push([p.name || b.name, p.type, p.type === 'Bank' ? p.bank : p.type, p.number, s.net.toFixed(2), `Pay ${c}`, b.name]); });
  if (rows.length > 1) { saveBlob(new Blob([rows.map(r => r.map(q).join(',')).join('\r\n')], { type: 'text/csv' }), `payout-file-${c}.csv`); logAct('money', `Downloaded the payout file for ${c}: ${rows.length - 1} people, ${money(sum(rows.slice(1), r => +r[4]))}`); }
  toast(missing.length ? `Downloaded for ${rows.length - 1}. Missing account details: ${missing.join(', ')} (Staff → Edit).` : `Payout file downloaded for ${rows.length - 1} people. Check it against your bank’s template before uploading.`, missing.length ? 'warn' : 'ok');
}

Object.assign(ACT, {
  billNew() { billModal(null); },
  billEdit(el) { const b = (S.bills || []).find(x => x.id === el.dataset.id); if (b) billModal(b); },
  billPay(el) { const b = (S.bills || []).find(x => x.id === el.dataset.id); if (b) billPayModal(b); },
  async billDel(el) { if (!armed(el)) return; const f = document.querySelector('form[data-form=billSave]'), b = f && (S.bills || []).find(x => x.id === f.dataset.id); if (b && await del('bills', b.id)) { logAct('money', `Deleted the bill “${b.name}” (past payments stay as expenses)`); closeModal(); toast('Bill deleted'); } },
  async billStarter() { let n = 0; for (const b of STARTER_BILLS) if (await put('bills', newId(), { ...b, every: b.every || 'month', month: b.month || 1, method: 'Cash', active: true, at: Date.now() })) n++; logAct('money', `Added ${n} usual bills`); toast(`${n} bills added. Change the amounts and due days to the shop’s real ones.`); },
  budgetEdit() { budgetModal(); },
  smsRefresh() { S.smsBal = undefined; render(); },
  payoutFile() { const c = S.cutoff; payoutFile(c, staffAll().filter(b => b.active !== false).map(b => [b, payslip(b, c)])); },
});
Object.assign(FORM, {
  async billSave(f) {
    const fd = new FormData(f), name = String(fd.get('name') || '').trim(), amount = num(fd.get('amount'));
    if (!name) return modalErr(f, 'Give the bill a name.'); if (!(amount > 0)) return modalErr(f, 'Enter the usual amount.');
    const rec = { name: name.slice(0, 50), cat: EXP_CATS.includes(String(fd.get('cat'))) ? String(fd.get('cat')) : 'Rent', amount: round2(amount), method: String(fd.get('method') || 'Cash'), every: fd.get('every') === 'year' ? 'year' : 'month', day: Math.max(1, Math.min(31, +fd.get('day') || 1)), month: Math.max(1, Math.min(12, +fd.get('month') || 1)), varies: fd.has('varies'), active: true, at: Date.now() };
    if (await put('bills', f.dataset.id || newId(), rec)) { logAct('money', `${f.dataset.id ? 'Changed' : 'Added'} the bill “${rec.name}” (${money(rec.amount)}, ${rec.every === 'year' ? 'yearly' : 'day ' + rec.day})`); closeModal(); toast('Bill saved'); }
  },
  async billPaid(f) {
    const b = (S.bills || []).find(x => x.id === f.dataset.id); if (!b) return;
    const fd = new FormData(f), amount = num(fd.get('amount')), date = String(fd.get('date') || today());
    if (!(amount > 0)) return modalErr(f, 'Enter the amount paid.');
    const note = String(fd.get('note') || '').trim();
    if (await put('expenses', newId(), { date, cat: b.cat, desc: `${b.name}${note ? ' · ' + note : ''}`, amount: round2(amount), method: String(fd.get('method') || 'Cash'), kind: '', billId: b.id, billFor: periodOf(b, date), createdAt: Date.now() })) {
      logAct('money', `Paid the ${b.name} bill: ${money(amount, 1)}`); closeModal(); toast(`${b.name}: recorded as an expense`);
    }
  },
  async budgetSave(f) {
    const fd = new FormData(f), B = {}; for (const [k, v] of fd.entries()) if (k.startsWith('b_') && num(v) > 0) B[k.slice(2)] = round2(num(v));
    if (await saveInfo({ policy: { ...(info().policy || {}), budgets: B } })) { logAct('money', `Set monthly budgets for ${Object.keys(B).length} categor${Object.keys(B).length === 1 ? 'y' : 'ies'}`); closeModal(); toast('Budgets saved'); }
  },
  async smsLowSave(f) { const n = Math.max(0, Math.round(num(new FormData(f).get('n')))); if (await saveInfo({ policy: { ...(info().policy || {}), smsLow: n } })) toast('Saved'); },
});
