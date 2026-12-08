// Dashboard · Cash drawer shifts: open the drawer with a starting count, close it with a count at each shift change
// (handover). Kept on the day's closing record: closings/{date}.shifts = [{ id, openAt, float, by, byName, closeAt,
// counted, note, closedByName }]. Expected cash = starting cash + cash sales rung up during the shift − cash
// expenses recorded during the shift. The day's own count (Close the day) stays as before.
import { drawerOutSum } from './payout.js';
import { esc, fmtTime, sum } from '../shared.js';
import { ACT, FORM, S } from './state.js';
import { chip, field, money, newId, num, put, round2, today, toast } from './core.js';
import { closeModal, modalErr, openModal } from './modals.js';
import { logAct, meName } from './access.js';
import { paidIn } from './calc.js';

const hm = ms => new Date(ms + 8 * 3600e3).toISOString().slice(11, 16);
export const shiftsOn = d => ((S.closings.find(x => x.id === d) || {}).shifts || []).slice().sort((a, b) => a.openAt - b.openAt);
export const openShiftOn = d => shiftsOn(d).find(s => !s.closeAt);
export function shiftCash(s) {
  const to = s.closeAt || Date.now(), inWin = t => t >= s.openAt && t <= to;
  const cashIn = round2(sum(S.sales.filter(x => inWin(x.at || 0)), x => paidIn(x, 'Cash')));
  const d = new Date(s.openAt + 8 * 3600e3).toISOString().slice(0, 10);
  const cashOut = round2(sum(S.expenses.filter(e => e.method === 'Cash' && inWin(e.createdAt || 0)), e => e.amount || 0) + drawerOutSum(d, s.openAt, to)); // cash expenses + staff pay taken from the drawer
  const expected = round2((s.float || 0) + cashIn - cashOut);
  return { cashIn, cashOut, expected, diff: s.counted == null ? null : round2(s.counted - expected) };
}
// the strip at the top of Checkout: which shift is open
export function shiftBar() {
  const s = openShiftOn(today());
  if (!s) return `<div class="banner shift-bar"><span><b>No cash shift open.</b> Count the drawer when your shift starts, so each shift’s cash can be checked at handover.</span><button class="btn btn-sm btn-primary" data-act="drawerOpen">Open shift</button></div>`;
  const C = shiftCash(s);
  return `<div class="banner shift-bar on"><span><b>Shift open</b> since ${fmtTime(hm(s.openAt))} · ${esc(s.byName || '')} · started with ${money(s.float || 0)} · should be ${money(C.expected)} now</span><button class="btn btn-sm" data-act="drawerClose" data-id="${esc(s.id)}">Close shift</button></div>`;
}
// Day check → Cash drawer: every shift of the day
export function shiftsPanel(d) {
  const list = shiftsOn(d), open = list.find(s => !s.closeAt);
  return `<div class="shifts"><div class="row" style="justify-content:space-between"><h4 class="dc-h" style="margin:0">Shifts</h4>${d === today() ? (open ? `<button type="button" class="btn btn-sm" data-act="drawerClose" data-id="${esc(open.id)}">Close the open shift</button>` : '<button type="button" class="btn btn-sm" data-act="drawerOpen">Open a shift</button>') : ''}</div>
    ${list.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Shift</th><th>Who</th><th class="r">Starting cash</th><th class="r">+ Cash sales</th><th class="r">− Cash expenses</th><th class="r">Should be</th><th class="r">Counted</th><th></th></tr></thead><tbody>
      ${list.map(s => { const C = shiftCash(s); return `<tr><td class="nowrap">${fmtTime(hm(s.openAt))} – ${s.closeAt ? fmtTime(hm(s.closeAt)) : '<b>open</b>'}</td><td>${esc(s.byName || '')}${s.closedByName && s.closedByName !== s.byName ? `<div class="muted small">closed by ${esc(s.closedByName)}</div>` : ''}</td><td class="r">${money(s.float || 0)}</td><td class="r">${money(C.cashIn)}</td><td class="r">${money(C.cashOut)}</td><td class="r"><b>${money(C.expected)}</b></td>
        <td class="r">${s.counted == null ? '—' : money(s.counted)}</td><td>${C.diff == null ? '' : C.diff === 0 ? chip({ kind: 'good', icon: '✓', label: 'Matches' }) : chip({ kind: 'bad', icon: '!', label: `${C.diff > 0 ? 'Extra' : 'Short'} ${money(Math.abs(C.diff))}` })}${s.note ? `<div class="muted small">${esc(s.note)}</div>` : ''}</td></tr>`; }).join('')}
    </tbody></table></div>` : `<p class="muted small">${d === today() ? 'No shifts yet. Open one when the first person starts at the counter; close it with a count at each handover.' : 'No shifts were recorded this day.'}</p>`}</div>`;
}
function openModalShift() {
  const last = shiftsOn(today()).filter(s => s.closeAt).pop(), dayFloat = (S.closings.find(x => x.id === today()) || {}).float;
  openModal('Open a cash shift', `<form class="stack" data-form="drawerOpen"><p class="muted">Count the cash in the drawer before you start.</p>
    ${field('Cash in the drawer now (₱)', `<input id="dw-float" name="float" inputmode="decimal" required value="${esc(last ? last.counted ?? '' : dayFloat ?? '')}" placeholder="e.g. 1000">`, 'dw-float')}
    ${last ? `<p class="hint">The last shift closed with ${money(last.counted || 0)} counted by ${esc(last.closedByName || last.byName || '')}.</p>` : ''}
    <p class="err" id="m-err" hidden></p><div class="modal-f"><button type="button" class="btn btn-ghost" data-act="closeModal">Cancel</button><button class="btn btn-primary" type="submit">Open shift</button></div></form>`);
}
function closeModalShift(s) {
  const C = shiftCash(s);
  openModal('Close the cash shift', `<form class="stack" data-form="drawerClose" data-id="${esc(s.id)}">
    <div class="totals" style="font-size:14px"><div><span>Started with</span><b>${money(s.float || 0)}</b></div><div><span>+ Cash sales this shift</span><b>${money(C.cashIn)}</b></div><div><span>− Cash expenses this shift</span><b>${money(C.cashOut)}</b></div><div class="tot"><span>Should be in the drawer</span><b>${money(C.expected)}</b></div></div>
    ${field('Cash counted now (₱)', '<input id="dw-count" name="counted" inputmode="decimal" required placeholder="Count the drawer">', 'dw-count')}
    ${field('Note (optional)', '<input id="dw-note" name="note" maxlength="120" placeholder="e.g. ₱500 taken out for the bank">', 'dw-note')}
    <p class="hint">The next person opens their shift with what you count.</p>
    <p class="err" id="m-err" hidden></p><div class="modal-f"><button type="button" class="btn btn-ghost" data-act="closeModal">Cancel</button><button class="btn btn-primary" type="submit">Close shift</button></div></form>`);
}
async function saveShifts(d, shifts) { const c = S.closings.find(x => x.id === d) || {}; const { id, ...rest } = c; return put('closings', d, { ...rest, shifts }); }
Object.assign(ACT, {
  drawerOpen() { if (openShiftOn(today())) { toast('A shift is already open. Close it first.'); return; } openModalShift(); },
  drawerClose(el) { const s = shiftsOn(today()).find(x => x.id === el.dataset.id) || openShiftOn(today()); if (s) closeModalShift(s); },
});
Object.assign(FORM, {
  async drawerOpen(f) {
    const v = String(new FormData(f).get('float') || '').trim(); if (v === '' || num(v) < 0) return modalErr(f, 'Type how much cash is in the drawer.');
    const d = today(), s = { id: newId(), openAt: Date.now(), float: round2(num(v)), by: (S.user && S.user.uid) || '', byName: meName() };
    if (await saveShifts(d, [...shiftsOn(d), s])) { logAct('close', `Opened a cash shift with ${money(s.float)} in the drawer`); closeModal(); toast('Shift open'); }
  },
  async drawerClose(f) {
    const fd = new FormData(f), v = String(fd.get('counted') || '').trim(); if (v === '' || num(v) < 0) return modalErr(f, 'Type the cash you counted.');
    const d = today(), list = shiftsOn(d), k = list.findIndex(x => x.id === f.dataset.id); if (k < 0) return;
    const s = { ...list[k], closeAt: Date.now(), counted: round2(num(v)), note: String(fd.get('note') || '').trim(), closedByName: meName() }, C = shiftCash(s); list[k] = s;
    if (await saveShifts(d, list)) { logAct('close', `Closed a cash shift: counted ${money(s.counted)}, expected ${money(C.expected)}${C.diff ? ` (${C.diff > 0 ? 'extra' : 'short'} ${money(Math.abs(C.diff))})` : ' (matches)'}`); closeModal(); toast(C.diff === 0 ? 'Shift closed. The drawer matches.' : `Shift closed. ${C.diff > 0 ? 'Extra' : 'Short'} ${money(Math.abs(C.diff))}.`); }
  },
});
