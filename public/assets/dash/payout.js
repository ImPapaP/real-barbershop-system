// Dashboard · How staff are paid: cash or online (GCash, Maya, bank transfer), with a reference number for online
// payments. Cash taken from the shop's drawer is noted on that day's closing record (closings/{date}.drawerOut),
// so Close the day and the cash shift subtract it from what should be in the drawer. Only amounts are kept there
// (no names), because the receptionist can see the closing record.
import { esc } from '../shared.js';
import { S } from './state.js';
import { field, info, money, put, round2, today } from './core.js';

export const PAY_METHODS = ['Cash', 'GCash', 'Maya', 'Bank transfer'];
export const isOnline = m => m && m !== 'Cash';
const opt = (v, sel) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(v)}</option>`;
// the usual way a person is paid (Staff → Edit), default Cash
export const usualMethod = b => PAY_METHODS.includes(b && b.payBy) ? b.payBy : PAY_METHODS.includes((info().policy || {}).payBy) ? info().policy.payBy : 'Cash';
// label like "GCash · ref 1234" or "Cash from drawer"
export const methodLabel = p => !p || !p.method ? '' : p.method === 'Cash' ? (p.fromDrawer ? 'Cash from the drawer' : 'Cash') : `${p.method}${p.ref ? ' · ref ' + p.ref : ''}`;

// one person: method, reference (online) or "from the drawer" (cash), date paid
export function methodFields(b, id = 'pm') {
  const m = usualMethod(b);
  return `<fieldset class="field pay-how" data-pay-how><legend>How you’re paying</legend>
    <div class="seg" role="radiogroup" aria-label="Payment method">${PAY_METHODS.map(x => `<label class="seg-opt"><input type="radio" name="method" value="${esc(x)}" ${x === m ? 'checked' : ''}><span>${esc(x === 'Bank transfer' ? 'Bank' : x)}</span></label>`).join('')}</div>
    <div class="fgrid">
      <div class="ph-online">${field('Reference number (optional)', `<input id="${id}-ref" name="ref" maxlength="40" autocomplete="off" placeholder="From the GCash, Maya or bank receipt">`, id + '-ref')}</div>
      <label class="check ph-cash"><input type="checkbox" name="fromDrawer" value="1"> Taken from today’s cash drawer <span class="muted small">(tick only if it came out of the register; Close the day will then expect that much less)</span></label>
      ${field('Date paid', `<input type="date" id="${id}-date" name="paidOn" value="${today()}" max="${today()}">`, id + '-date')}
    </div>
    <p class="hint">Online: send the money in the GCash, Maya or bank app first, then record it here. The dashboard doesn’t send money by itself.</p></fieldset>`;
}
export function readMethod(fd) {
  const method = PAY_METHODS.includes(String(fd.get('method'))) ? String(fd.get('method')) : 'Cash';
  const d = String(fd.get('paidOn') || today());
  return { method, ref: isOnline(method) ? String(fd.get('ref') || '').trim().slice(0, 40) : '', fromDrawer: method === 'Cash' && fd.has('fromDrawer') && d === today(), paidOn: d <= today() ? d : today() };
}
// several people at once (Mark all paid): one row each, starting from each person's usual way
export function methodRows(list) {
  return `<div class="tbl-wrap"><table class="tbl pay-rows"><thead><tr><th>Name</th><th class="r">Net pay</th><th>Paid by</th><th>Reference / drawer</th></tr></thead><tbody>
    ${list.map(({ b, net }, i) => { const m = usualMethod(b); return `<tr data-pay-how><td><b>${esc(b.name)}</b><input type="hidden" name="id" value="${esc(b.id)}"></td><td class="r num">${money(net)}</td>
      <td><label class="sr" for="pr-m${i}">How ${esc(b.name)} is paid</label><select id="pr-m${i}" name="m_${esc(b.id)}">${PAY_METHODS.map(x => opt(x, m)).join('')}</select></td>
      <td><span class="ph-online"><label class="sr" for="pr-r${i}">Reference for ${esc(b.name)}</label><input id="pr-r${i}" name="r_${esc(b.id)}" maxlength="40" placeholder="Ref (optional)" class="num-in" style="width:150px"></span><label class="check small ph-cash"><input type="checkbox" name="d_${esc(b.id)}" value="1"> from the drawer</label></td></tr>`; }).join('')}
    </tbody></table></div>`;
}
export function readRow(fd, id) {
  const method = PAY_METHODS.includes(String(fd.get('m_' + id))) ? String(fd.get('m_' + id)) : 'Cash';
  return { method, ref: isOnline(method) ? String(fd.get('r_' + id) || '').trim().slice(0, 40) : '', fromDrawer: method === 'Cash' && fd.has('d_' + id), paidOn: today() };
}

// ---------- the cash drawer ----------
const closingOf = d => S.closings.find(x => x.id === d) || null;
export const drawerOutOn = d => ((closingOf(d) || {}).drawerOut || []);
export const drawerOutSum = (d, from = 0, to = Infinity) => round2(drawerOutOn(d).filter(x => (x.at || 0) >= from && (x.at || 0) <= to).reduce((a, x) => a + (x.amount || 0), 0));
export async function drawerAdd(d, id, amount, kind = 'pay') {
  const c = closingOf(d) || { date: d, float: 0, counted: null, note: '' }, list = (c.drawerOut || []).filter(x => x.id !== id);
  const { id: _, ...rest } = c;
  return put('closings', d, { ...rest, drawerOut: [...list, { id, amount: round2(amount), kind, at: Date.now() }] });
}
export async function drawerDel(d, id) {
  const c = closingOf(d); if (!c || !(c.drawerOut || []).some(x => x.id === id)) return true;
  const { id: _, ...rest } = c;
  return put('closings', d, { ...rest, drawerOut: c.drawerOut.filter(x => x.id !== id) });
}
// show the reference box for online, the drawer box for cash
document.addEventListener('change', e => { const box = e.target.closest && e.target.closest('[data-pay-how]'); if (box && (e.target.name === 'method' || /^m_/.test(e.target.name))) syncHow(box); });
export function syncHow(root = document) { root.querySelectorAll ? [root, ...root.querySelectorAll('[data-pay-how]')].filter(x => x.matches && x.matches('[data-pay-how]')).forEach(box => { const sel = box.querySelector('input[name=method]:checked, select[name^="m_"]'), on = isOnline(sel && sel.value); box.querySelectorAll('.ph-online').forEach(x => { x.hidden = !on; }); box.querySelectorAll('.ph-cash').forEach(x => { x.hidden = on; }); }) : 0; }
