// Dashboard · Help & training (#help, everyone): short step-by-step guides for each job in the shop, a search box, and a
// training checklist. Each person ticks off what they've learned (training/{uid}); the owner sees the whole team's progress.
import { esc } from '../shared.js';
import { db } from '../fb.js';
import { ACT, S, TAB_VIEWS } from './state.js';
import { activeStaff, av, chip, pageHead, put, render, schedule } from './core.js';
import { isBoss, logAct, myRole } from './access.js';

// who: o = owner, d = front desk, s = barbers and stylists
export const GUIDES = [
  { id: 'walkin', who: 'od', title: 'Add a walk-in and serve the queue', mins: 2, steps: ['Schedule → + Walk-in, or let the client scan the Walk-in QR on the counter.', 'They join the queue with a number. The website shows the wait to everyone.', 'When a chair is free, pick the barber and tap Start. The service timer starts.', 'When the cut is done, tap Checkout on their row.'], tip: 'Someone running late for a booking? “Give slot to walk-in” gives their chair to the next walk-in.' },
  { id: 'checkout', who: 'od', title: 'Ring up a sale', mins: 3, steps: ['Checkout → tap the services and products. For a “from” price, change the amount under the ticket.', 'Pick the barber who did the service.', 'Add a discount (Senior / PWD, student, loyalty, birthday) or a tip if any.', 'Choose how they pay: cash (type what they gave for the change), GCash, Maya, card, or Split bill.', 'Type their email if they want the receipt, then Complete sale.'], tip: 'Busy? Tap ⏸ Hold to park a ticket and serve someone else. Resume it from Held sales.' },
  { id: 'online', who: 'od', title: 'Online bookings and GCash screenshots', mins: 2, steps: ['New online bookings ring a chime and pop up on the front desk and owner screens.', 'GCash screenshots to check show at the top of Overview and Schedule.', 'Open your GCash app, find the payment with the same amount and reference number, then Approve. If it’s not there, Reject.', '“Text to confirm” lists clients who often miss bookings. Tap Text to send a reminder.'], tip: 'Turn on Notifications in the side menu to get these on your phone, even when the dashboard is closed.' },
  { id: 'drawer', who: 'od', title: 'Cash shifts and closing the day', mins: 3, steps: ['When your shift starts, Checkout → Open shift and count the drawer.', 'At handover, Close shift and count again. Any difference shows right away.', 'At closing, Schedule → Day check: every finished visit should be paid.', 'Count the drawer under Cash drawer, then Close the day to send the owner the summary.'], tip: 'Paid something from the drawer (water, supplies)? Ask for an expense so the count still matches.' },
  { id: 'clock', who: 'ods', title: 'Time in and out', mins: 1, steps: ['With your phone: scan the time clock QR on the front desk phone when you arrive and when you leave.', 'Without your phone: on the shop’s tablet, open Time clock kiosk, tap your name and type your 4-digit PIN.', 'Set or change your PIN in My day → Time clock PIN.'], tip: 'Late is counted from your shift start. If the owner approved an extra day or a swap, it’s counted from the new hours.' },
  { id: 'requests', who: 'ds', title: 'Ask for a schedule change or an expense', mins: 2, steps: ['My day → Change my schedule: an extra day, a day swap, or a colleague covering your shift.', 'My day → Ask for an expense: money you spent on the shop or took from the drawer.', 'The owner approves it. You see the answer in Requests.'], tip: 'Approved schedule changes update the booking calendar on the website, so clients can book you that day.' },
  { id: 'mypay', who: 's', title: 'Check your pay', mins: 2, steps: ['My pay shows your days in, commission, tips and late deductions for the period you pick.', 'Payslips lists each cutoff (1st–15th and 16th–end). Tap one to see the details.', 'SSS, PhilHealth and Pag-IBIG are on the payslip if the owner turned them on for you.'], tip: 'The owner can also email your payslip. Ask them to add your email.' },
  { id: 'payroll', who: 'o', title: 'Payroll, contributions and the payroll lock', mins: 4, steps: ['Payroll → pick the cutoff. Payslips are worked out from sales, days in, leave, late and cash advances.', 'Turn on SSS, PhilHealth and Pag-IBIG per person in Staff → Edit → Government contributions.', 'Mark paid (or Mark all paid). Payslips can be emailed automatically.', 'Contributions to remit shows each agency’s total for the month. Record the shop’s share as an expense when you pay.', 'When everyone’s paid, Lock payroll so nothing behind it changes.'], tip: 'Contribution rates follow the 2025 tables. Check each agency’s latest table before paying.' },
  { id: 'stock', who: 'o', title: 'Suppliers and ordering stock', mins: 3, steps: ['Inventory → Suppliers → + Supplier: name, contact person, mobile, email and address.', 'Edit each item: pick its supplier and how many to order at a time.', 'When something runs low you’re asked “Order now?”. Check the order, then Save and send (email, text, or copy to Messenger).', 'Mark it Confirmed and On the way, then Receive items when it arrives. Stock goes up by what you count.', 'Record the payment now or later. It’s added to expenses as a stock purchase.'], tip: 'Received, not paid yet shows what you still owe suppliers.' },
  { id: 'money', who: 'o', title: 'Expenses, fees and tax', mins: 3, steps: ['Income & expenses → + Expense. Equipment and renovation count as CapEx, outside the month’s profit.', 'Staff expense requests show at the top. Approve or decline them.', 'Set what card, GCash and Maya cost the shop in Shop setup → Payments & tax. Fees are counted automatically.', 'If the shop is VAT-registered, set it there too. Receipts then show the VAT.'], tip: 'Download Excel gives the accountant everything: sales, the sales book, expenses and a summary.' },
  { id: 'reports', who: 'o', title: 'Reading the reports', mins: 3, steps: ['Reports → pick a period.', 'No-show risk is learned from the shop’s own bookings. The accuracy panel shows how often it’s right.', 'The sales forecast is checked against simple guesses, so you know when to trust it.', 'Time in the chair shows who often runs over the set time.'], tip: 'Share the System evaluation link with staff and clients for the ISO 25010 survey.' },
  { id: 'setup', who: 'o', title: 'Settings, imports and notifications', mins: 3, steps: ['Shop setup: hours, services and prices, booking rules, promos, sign-ins, the owner PIN.', 'Import from Excel: download a template, fill in your services, products or clients, then upload it.', 'Notifications in the side menu: turn on for each phone or tablet that should get alerts.', 'Time clock kiosk: open it on the shop’s tablet and leave it on the counter.'], tip: 'Backups: Shop setup → Download a backup. The server also keeps a weekly copy.' },
];
const ROLE = () => myRole() === 'staff' ? 's' : myRole() === 'desk' ? 'd' : 'o';
export const guidesFor = r => GUIDES.filter(g => g.who.includes(r));
const doneOf = uid => ((S.training || []).find(t => t.id === uid) || {}).done || {};

let watching = false;
function watchTraining() {
  if (watching || !S.user) return; watching = true;
  const q = isBoss() ? db.collection('training') : db.doc('training/' + S.user.uid);
  q.onSnapshot(snap => { S.training = snap.docs ? snap.docs.map(d => ({ id: d.id, ...d.data() })) : snap.exists ? [{ id: snap.id, ...snap.data() }] : []; schedule(); }, () => { S.training = S.training || []; });
}
export function vHelp() {
  watchTraining();
  const r = ROLE(), mine = guidesFor(r), q = (S.helpQ || '').trim().toLowerCase(), done = doneOf(S.user && S.user.uid);
  const list = (q ? GUIDES.filter(g => (g.title + ' ' + g.steps.join(' ') + ' ' + g.tip).toLowerCase().includes(q)) : mine);
  const n = mine.filter(g => done[g.id]).length;
  return `${pageHead(`${n} of ${mine.length} learned`, 'Help & training', '')}
  <section class="panel help-top"><div class="toolbar"><input type="search" id="help-q" data-bind="helpQ" data-live value="${esc(S.helpQ || '')}" placeholder="Search the guides: checkout, payslip, supplier, PIN…" aria-label="Search the guides"></div>
    <div class="meter-line help-meter" aria-hidden="true"><i style="width:${mine.length ? Math.round(n / mine.length * 100) : 0}%"></i></div>
    <p class="muted small">${q ? `${list.length} guide${list.length === 1 ? '' : 's'} found` : `Your training: tick each guide once you’ve tried it at the shop.${isBoss() ? ' The team’s progress is at the bottom.' : ''}`}</p></section>
  <div class="help-grid">${list.map(g => `<article class="panel guide fold-panel${done[g.id] ? ' done' : ''}" id="g-${g.id}"><details${q || list.length === 1 ? ' open' : ''}><summary class="panel-h"><h2>${done[g.id] ? '<span class="g-done" aria-label="Learned">✓</span> ' : ''}${esc(g.title)}</h2><span class="muted small">${g.mins} min · ${g.steps.length} steps</span></summary>
    <ol class="guide-steps">${g.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol>${g.tip ? `<p class="hint"><b>Tip:</b> ${esc(g.tip)}</p>` : ''}
    ${g.who.includes(r) ? `<button type="button" class="btn btn-sm${done[g.id] ? '' : ' btn-primary'}" data-act="helpDone" data-id="${g.id}" aria-pressed="${!!done[g.id]}">${done[g.id] ? '✓ Learned' : 'I’ve learned this'}</button>` : `<span class="muted small">For ${g.who.includes('o') ? 'the owner' : g.who.includes('d') ? 'the front desk' : 'barbers'}</span>`}</details></article>`).join('') || '<p class="empty">No guide matches. Try another word.</p>'}</div>
  ${isBoss() && !q ? teamPanel() : ''}`;
}
function teamPanel() {
  const people = activeStaff().filter(b => b.login && b.login.uid);
  if (!people.length) return '';
  return `<section class="panel"><div class="panel-h"><h2>Team training</h2><span class="muted small">Only people with a dashboard sign-in</span></div><ul class="list">
    ${people.map(b => { const role = b.login.role === 'desk' ? 'd' : b.login.role === 'owner' ? 'o' : 's', g = guidesFor(role), d = doneOf(b.login.uid), n = g.filter(x => d[x.id]).length;
      return `<li>${av(b)}<div class="grow"><b>${esc(b.name)}</b><div class="sub">${n === g.length ? 'All done' : `Still to learn: ${esc(g.filter(x => !d[x.id]).map(x => x.title).join(', '))}`}</div></div>${chip(n === g.length ? { kind: 'good', icon: '✓', label: `${n} of ${g.length}` } : { kind: n ? 'info' : 'mute', icon: '◷', label: `${n} of ${g.length}` })}</li>`; }).join('')}</ul></section>`;
}
Object.assign(ACT, {
  async helpDone(el) {
    const uid = S.user && S.user.uid; if (!uid) return; const done = { ...doneOf(uid) }, id = el.dataset.id, g = GUIDES.find(x => x.id === id);
    if (done[id]) delete done[id]; else done[id] = Date.now();
    S.training = [...(S.training || []).filter(t => t.id !== uid), { id: uid, done }]; render();
    if (await put('training', uid, { done, at: Date.now() }) && done[id] && g) logAct('staff', `Finished the “${g.title}” guide`);
  },
});
Object.assign(TAB_VIEWS, { help: vHelp });
