// Dashboard · "Are you sure?" dialog for crucial actions (deleting, voiding, sending texts or emails, locking payroll…).
// Any action calls armed(el): the first time it opens this dialog and returns false; "Yes" runs the same action again
// with armed(el) returning true. Each action has its own wording below; anything else gets a plain "Are you sure?".
// Built into the page (no browser pop-up), keyboard friendly: Esc or "Cancel" closes, focus starts on Cancel for
// actions that can't be undone.
import { esc } from '../shared.js';
import { ACT, S } from './state.js';

const nm = (list, id, k = 'name') => { const x = (list || []).find(y => y.id === id); return x ? x[k] || '' : ''; };
const staffN = id => nm(S.staff, id);
const q = s => s ? `“${s}”` : 'this';
// [title, message, button, danger]
export const CONFIRM = {
  voidSale: el => ['Void this sale?', 'The sale is cancelled, its money comes off today’s totals, and any stock it used goes back. It stays in the records as voided.', 'Void sale', true],
  delExpense: el => ['Delete this expense?', `${q(nm(S.expenses, el.dataset.id, 'cat'))} ${(() => { const e = (S.expenses || []).find(x => x.id === el.dataset.id); return e ? '· ₱' + Number(e.amount || 0).toLocaleString('en-PH') : ''; })()} will be removed from income and expenses. This can’t be undone.`, 'Delete', true],
  delPayout: el => ['Delete this payout?', 'It comes off the person’s payout history, and what the shop owes them goes back up. This can’t be undone.', 'Delete', true],
  delClient: el => ['Delete this client?', `${q(nm(S.customers, el.dataset.id))} and their notes are removed. Past sales stay in the records. This can’t be undone.`, 'Delete client', true],
  delAppt: el => ['Delete this booking?', 'The booking disappears from the schedule. To keep a record, cancel it instead. This can’t be undone.', 'Delete booking', true],
  delWait: el => ['Remove from the walk-in queue?', 'They’ll be taken off the waiting list.', 'Remove', true],
  delItem: el => ['Delete this product?', `${q(nm(S.inventory, el.dataset.id))} and its stock count are removed. This can’t be undone.`, 'Delete product', true],
  delService: el => ['Delete this service?', 'It disappears from the price list and online booking. Past sales keep their name and price.', 'Delete service', true],
  delPromo: () => ['Delete this promo?', 'It comes off the website right away.', 'Delete', true],
  delHappen: () => ['Delete this event?', 'It comes off the website right away.', 'Delete', true],
  tixPick: () => ['Start this ticket instead?', 'The ticket you’re working on will be cleared. To keep it, tap “Hold” first, then pick this one.', 'Start this ticket', false],
  smDel: () => ['Remove this Setmore link?', 'New Setmore bookings for this barber stop coming in. Bookings already pulled stay on the schedule.', 'Remove link', true],
  delFaq: () => ['Delete this question?', 'It comes off the website’s FAQ.', 'Delete', true],
  delReview: () => ['Delete this review?', 'It comes off the website.', 'Delete', true],
  galDel: () => ['Delete this photo?', 'It comes off the website gallery.', 'Delete photo', true],
  removeHero: () => ['Remove the homepage photo?', 'The homepage goes back to the standard background.', 'Remove', true],
  delCoupon: () => ['Delete this promo code?', 'Clients can’t use it any more.', 'Delete code', true],
  posHeldDel: () => ['Throw away this held sale?', 'The parked ticket is deleted. Nothing was paid on it.', 'Throw away', true],
  rejectProof: () => ['Reject this GCash screenshot?', 'The booking stays unconfirmed and the client is told the payment couldn’t be matched.', 'Reject', true],
  approveProof: () => ['Confirm this booking?', 'Only approve after you’ve found this payment in the shop’s GCash history. The client gets a confirmation.', 'Approve', false],
  markRefunded: () => ['Mark the down payment refunded?', 'Only do this after the money has been sent back to the client.', 'Mark refunded', false],
  delLeave: el => ['Remove this leave?', 'Their days off go back to work days, and payroll is worked out again.', 'Remove leave', true],
  delTime: () => ['Delete this time record?', 'Their time in and out for that day, any late deduction and overtime are removed. This can’t be undone.', 'Delete', true],
  delLoan: () => ['Delete this loan?', 'Only loans with nothing paid back yet can be deleted.', 'Delete', true],
  delAdvance: () => ['Delete this cash advance?', 'It won’t be taken back from their payslips any more.', 'Delete', true],
  unpaySlip: el => ['Undo this payment?', `${q(staffN(el.dataset.id))}’s payslip goes back to “not paid” and its payout is removed.`, 'Undo payment', true],
  unpay13: el => ['Undo the 13th month payment?', `${q(staffN(el.dataset.id))}’s 13th month goes back to “not paid”.`, 'Undo payment', true],
  payLock: () => ['Lock this payroll?', 'Payslips, time records, sales, expenses and leave in this cutoff can’t be changed until the owner unlocks it.', 'Lock payroll', false],
  payUnlock: () => ['Unlock this payroll?', 'Records in this cutoff can be changed again, which can change payslips that are already paid.', 'Unlock', true],
  slipEmailAll: () => ['Email every payslip?', 'Each person with an email gets their payslip for this cutoff now.', 'Send emails', false],
  textDay: () => ['Text the day’s summary to the owner?', 'It’s sent by SMS to the owner’s mobile number and uses one text credit.', 'Send text', false],
  poSend: () => ['Send this order to the supplier?', 'The supplier gets the order by email and/or text right away.', 'Send order', false],
  poDel: () => ['Delete this order?', 'The purchase order is removed. Stock already received stays.', 'Delete order', true],
  poCancel: () => ['Cancel this order?', 'It’s marked cancelled. Tell the supplier if you already sent it.', 'Cancel order', true],
  supDel: () => ['Delete this supplier?', 'Their contact details are removed. Products keep their stock.', 'Delete supplier', true],
  removeLogin: el => ['Remove this sign-in?', `${q(staffN(el.dataset.id))} can’t sign in to the dashboard any more. Their pay and records stay.`, 'Remove sign-in', true],
  logout: () => ['Sign out?', S.elevUntil ? 'Owner pages lock again, and you’ll need your password to sign back in.' : 'You’ll need your password to sign back in on this device.', 'Sign out', false],
  twoFaForget: () => ['Sign out every remembered device?', 'Every phone and computer will ask for a code at the next owner sign-in.', 'Sign them out', false],
  shiftDel: () => ['Delete this schedule change?', 'Their usual schedule applies again for those days.', 'Delete', true],
  reqDel: () => ['Delete this request?', 'The expense request is removed.', 'Delete', true],
  evClearSamples: () => ['Clear the sample survey answers?', 'Only the sample answers are removed.', 'Clear', true],
  ajClear: () => ['Use the worked-out amounts?', 'Every amount you changed on this payslip, and the extra lines, are removed.', 'Use worked-out amounts', true],
  a13Clear: () => ['Use the worked-out 13th month?', 'The amount you set is removed.', 'Use worked-out amount', true],
  ratesReset: () => ['Go back to the DOLE rates?', 'Your own holiday and overtime rates are removed for payslips not yet paid.', 'Use DOLE rates', true],
};

let box = null, pending = null;
function build() {
  box = document.createElement('div'); box.className = 'rb-confirm'; box.hidden = true;
  box.innerHTML = `<div class="rbc-card" role="alertdialog" aria-modal="true" aria-labelledby="rbc-t" aria-describedby="rbc-b"><h2 id="rbc-t"></h2><p id="rbc-b"></p><div class="rbc-f"><button type="button" class="btn btn-ghost" data-rbc="no">Cancel</button><button type="button" class="btn" data-rbc="yes"></button></div></div>`;
  box.addEventListener('click', e => { const b = e.target.closest('[data-rbc]'); if (b) answer(b.dataset.rbc === 'yes'); else if (e.target === box) answer(false); });
  box.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); answer(false); }
    if (e.key === 'Tab') { const f = [...box.querySelectorAll('button')], i = f.indexOf(document.activeElement); e.preventDefault(); f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus(); }
  });
  document.body.appendChild(box);
}
function answer(yes) {
  if (!pending) return; const { el, back } = pending; pending = null; box.hidden = true; document.documentElement.classList.remove('rbc-on');
  if (yes) { el.dataset.ok = '1'; const fn = ACT[el.dataset.act]; if (fn) fn(el); else el.click(); setTimeout(() => { delete el.dataset.ok; }, 0); }
  if (back && back.isConnected) back.focus({ preventScroll: true });
}
export function ask(el) {
  if (!box) build();
  const make = CONFIRM[el.dataset.act], [t, b, ok, danger] = make ? make(el) : ['Are you sure?', `${(el.textContent || '').trim() || 'This'} can’t be undone.`, (el.textContent || 'Yes').trim(), true];
  box.querySelector('#rbc-t').textContent = t; box.querySelector('#rbc-b').textContent = b;
  const y = box.querySelector('[data-rbc=yes]'); y.textContent = ok; y.className = 'btn ' + (danger ? 'btn-danger-solid' : 'btn-primary');
  pending = { el, back: document.activeElement }; box.hidden = false; document.documentElement.classList.add('rbc-on');
  (danger ? box.querySelector('[data-rbc=no]') : y).focus();
}
void esc;
