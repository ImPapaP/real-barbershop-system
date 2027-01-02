// Dashboard · Fix a sale (wrong service, barber, price, payment method...) instead of voiding it and ringing it up again.
// The owner (or a receptionist with "Fix sales without asking") saves it straight away. Anyone else either has the
// owner type the PIN on the spot, or sends it to the owner (saleEdits/{id}, status 'requested'), who approves it later.
// The fixed sale keeps its time and receipt number; commission, fees, VAT, the cash drawer and stock follow the change,
// and sale.edits keeps who changed what and who approved it.
import { productBonusOf } from './extras.js';
import { commissionFor, esc } from '../shared.js';
import { ACT, FORM, METHODS, S } from './state.js';
import { activeServices, field, fmtDate, money, newId, num, opt, patch, payLabel, put, round2, serviceStaff, staffById, staffName, svcById, toast, ago, chip } from './core.js';
import { closeModal, modalErr, openModal, receiptModal } from './modals.js';
import { can, isBoss, logAct, meName, pinModal } from './access.js';
import { extrasOf } from './ops.js';
import { posTotals } from './calc.js';
import { moveStock, supplyCostOf } from './supplies.js';
import { guardLock } from './payroll.js';
import { call } from '../fb.js';

const mayFix = () => isBoss() || can('editSale');
export function editSaleModal(s) {
  if (guardLock(s.date, 'its sales')) return;
  S.se = { id: s.id, lines: (s.lines || []).map(l => ({ ...l })) };
  const split = s.split && s.split.length;
  openModal('Fix this sale', `<form class="stack" data-form="saleEdit" data-id="${esc(s.id)}">
    <p class="muted small">${fmtDate(s.date)} · ${esc(s.time || '')}${s.orNo ? ' · receipt ' + esc(s.orNo) : ''} · now ${money(s.total, 1)} by ${esc(payLabel(s))}. The time and receipt number stay the same.</p>
    <div class="fgrid">${field('Client', `<input id="se-name" name="name" value="${esc(s.name || '')}">`, 'se-name')}${field('Barber', `<select id="se-barber" name="barberId">${opt('', 'No barber', !s.barberId)}${serviceStaff().map(b => opt(b.id, b.name, b.id === s.barberId)).join('')}${s.barberId && !serviceStaff().some(b => b.id === s.barberId) ? opt(s.barberId, staffName(s.barberId), true) : ''}</select>`, 'se-barber')}</div>
    <div id="se-lines">${linesHTML()}</div>
    <div class="row"><label class="sr" for="se-add">Add a service or product</label><select id="se-add" style="flex:1;min-width:0">${opt('', '+ Add a service or product…', true)}<optgroup label="Services">${activeServices().map(v => opt('s:' + v.id, `${v.name} · ${money(v.price)}`)).join('')}</optgroup><optgroup label="Products">${S.inventory.filter(i => i.cat === 'Retail').map(i => opt('p:' + i.id, `${i.name} · ${money(i.price || 0)}`)).join('')}</optgroup></select><button type="button" class="btn btn-sm" data-act="seAdd">Add</button></div>
    <div class="fgrid">${field('Discount (₱)', `<input id="se-disc" name="discount" inputmode="decimal" value="${esc(s.discount || '')}" placeholder="0">`, 'se-disc')}${field('Tip (₱)', `<input id="se-tip" name="tip" inputmode="decimal" value="${esc(s.tip || '')}" placeholder="0">`, 'se-tip')}</div>
    ${field('Paid by', `<select id="se-method" name="method">${split ? opt('keep', `Keep the split: ${payLabel(s)}`, true) : ''}${METHODS.map(m => opt(m, m, !split && m === (s.method || 'Cash'))).join('')}</select>`, 'se-method')}
    ${field('What was wrong (for the record)', '<input id="se-why" name="why" required maxlength="140" placeholder="e.g. Rang up Regular Haircut, it was Signature">', 'se-why')}
    <p class="hint">${mayFix() ? 'The fix is saved right away and noted in the activity log.' : 'Only the owner can change a finished sale. Have the owner type the PIN now, or send it to the owner to approve.'}</p>
    <p class="err" id="m-err" hidden></p>
    <div class="modal-f"><button type="button" class="btn btn-ghost" data-act="closeModal">Cancel</button>${mayFix() ? '<button class="btn btn-primary" type="submit" name="go" value="save">Save the fix</button>' : '<button class="btn" type="submit" name="go" value="ask">Send to the owner</button><button class="btn btn-primary" type="submit" name="go" value="pin">Owner approves now (PIN)</button>'}</div></form>`, true);
}
function linesHTML() {
  const L = S.se.lines; if (!L.length) return '<p class="muted small">No items. Add at least one.</p>';
  return `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Item</th><th class="r">Qty</th><th class="r">Price</th><th></th></tr></thead><tbody>${L.map((l, i) => `<tr><td>${esc(l.name)}</td>
    <td class="r">${l.kind === 'product' ? `<label class="sr" for="se-q${i}">Quantity of ${esc(l.name)}</label><input id="se-q${i}" class="num-in" data-se="qty" data-i="${i}" type="number" min="1" value="${esc(l.qty)}">` : '1'}</td>
    <td class="r"><label class="sr" for="se-p${i}">Price of ${esc(l.name)}</label><input id="se-p${i}" class="num-in" data-se="price" data-i="${i}" inputmode="decimal" value="${esc(l.price)}"></td>
    <td><button type="button" class="icon-btn" data-act="seDel" data-i="${i}" aria-label="Remove ${esc(l.name)}">✕</button></td></tr>`).join('')}</tbody></table></div>`;
}
document.addEventListener('input', e => { const el = e.target; if (!el.dataset || !el.dataset.se || !S.se) return; const l = S.se.lines[+el.dataset.i]; if (!l) return; l[el.dataset.se] = el.dataset.se === 'qty' ? Math.max(1, parseInt(el.value, 10) || 1) : round2(num(el.value)); });

// the sale as it will be after the fix (same maths as checkout)
export function fixedSale(s, form) {
  const lines = form.lines.map(l => ({ ...l, price: Number(l.price) || 0, qty: Number(l.qty) || 1 })), b = staffById(form.barberId);
  const p = { lines, discount: form.discount, tip: form.tip, deposit: s.depositCredit || 0, method: form.method === 'keep' ? 'Split' : form.method, vatExempt: !!(s.tax && s.tax.exempt) };
  const T = posTotals(p);
  if (form.method === 'keep') { const cashPart = Math.min(T.collect, Number(((s.split || []).find(x => x.m === 'Cash') || {}).amt) || 0); p.splitCash = String(cashPart); p.split2 = ((s.split || []).find(x => x.m !== 'Cash') || {}).m || 'GCash'; if (!(cashPart > 0) || cashPart >= T.collect) { p.method = cashPart >= T.collect ? 'Cash' : p.split2; } }
  const X = extrasOf(p, T), { commission: svcComm, fees: productFees } = commissionFor(b, lines, T.disc, svcById), productBonus = productBonusOf(lines, b && b.id), commission = svcComm + productBonus;
  return {
    name: String(form.name || '').trim() || 'Walk-in', barberId: form.barberId || '', lines, svcTotal: T.svc, prodTotal: T.prod, discount: T.disc, discountNote: T.disc ? (s.discountNote || 'Discount') : '', tip: T.tip, total: X.total,
    method: p.method, split: p.method === 'Split' ? X.parts.map(([m, amt]) => ({ m, amt })) : [], cash: p.method === 'Cash' ? X.collect : p.method === 'Split' ? X.parts[0][1] : 0,
    surcharge: X.surcharge || 0, fees: X.fees.byMethod, feeTotal: X.fees.total || 0, ...(X.tax ? { tax: X.tax } : {}), rate: Number(b && b.rate) || 0, commission, productFees, productBonus, supplyCost: supplyCostOf(lines),
  };
}
function readForm(f) { const fd = new FormData(f); return { name: fd.get('name'), barberId: String(fd.get('barberId') || ''), discount: String(fd.get('discount') || ''), tip: String(fd.get('tip') || ''), method: String(fd.get('method') || 'Cash'), why: String(fd.get('why') || '').trim(), lines: S.se.lines.map(l => ({ ...l })) }; }
const what = (s, n) => [s.barberId !== n.barberId ? `barber ${staffName(s.barberId)} → ${staffName(n.barberId)}` : '', JSON.stringify((s.lines || []).map(l => [l.name, l.qty, l.price])) !== JSON.stringify(n.lines.map(l => [l.name, l.qty, l.price])) ? `items ${(s.lines || []).map(l => l.name).join(', ')} → ${n.lines.map(l => l.name).join(', ')}` : '', (s.method || 'Cash') !== n.method ? `paid by ${s.method || 'Cash'} → ${n.method}` : '', round2(s.total) !== round2(n.total) ? `total ${money(s.total, 1)} → ${money(n.total, 1)}` : '', (s.name || '') !== n.name ? `client ${s.name || 'Walk-in'} → ${n.name}` : ''].filter(Boolean).join('; ');
// apply a fix (from the form, the PIN, or the owner's approval of a request)
export async function applyFix(saleId, form, approvedBy, requestId) {
  const s = S.sales.find(x => x.id === saleId); if (!s) { toast('That sale is gone (voided?).', 'bad'); return false; }
  if (guardLock(s.date, 'its sales')) return false;
  const n = fixedSale(s, form), change = what(s, n) || 'no change in totals';
  const rec = { ...n, edits: [...(s.edits || []), { at: Date.now(), by: form.byName || meName(), approvedBy: approvedBy || meName(), why: form.why || '', change, before: { total: s.total, method: s.method || 'Cash', barberId: s.barberId || '', lines: (s.lines || []).map(l => ({ name: l.name, qty: l.qty, price: l.price })) } }].slice(-10) };
  if (!await patch('sales', s.id, rec)) return false;
  await moveStock(n.lines, 1, `Fixed sale for ${n.name}`, s.stockMoved ? s.lines : (s.lines || []).filter(l => l.kind === 'product'));
  if (!s.stockMoved) await patch('sales', s.id, { stockMoved: true });
  if ((s.phone || s.email) && (round2(s.total) !== round2(n.total) || JSON.stringify((s.lines || []).map(l => [l.name, l.qty, l.price])) !== JSON.stringify(n.lines.map(l => [l.name, l.qty, l.price])))) { // the client gets the corrected receipt
    call('resendReceipt', { id: s.id }).then(r => { const to = [r && r.to && r.to.phone, r && r.to && r.to.email].filter(Boolean).join(' and '); if (to) toast(`${r.demo ? 'Demo: the corrected receipt would go to' : 'Corrected receipt sent to'} ${to}`); }).catch(() => {});
  }
  if (requestId) await patch('saleEdits', requestId, { status: 'approved', decidedBy: meName(), decidedAt: Date.now() });
  logAct('sale', `Fixed a sale for ${n.name} (${fmtDate(s.date)}${s.orNo ? ', ' + s.orNo : ''}): ${change}${form.why ? ` · why: ${form.why}` : ''}${approvedBy && approvedBy !== (form.byName || meName()) ? ` · approved by ${approvedBy}` : ''}`, { amount: n.total, ref: s.id });
  return true;
}
// Income & expenses / Overview: fixes waiting for the owner
export function saleEditsPanel() {
  const list = (S.saleEdits || []).filter(x => x.status === 'requested').sort((a, b) => a.at - b.at); if (!list.length) return '';
  return `<section class="panel req-panel"><div class="panel-h"><h2>Sale fixes to approve</h2><span class="muted small">${list.length} from the front desk</span></div><ul class="list">
    ${list.map(r => { const s = S.sales.find(x => x.id === r.saleId); return `<li><div class="grow"><b>${esc(r.byName || 'Front desk')}</b> wants to fix ${esc(s ? `${s.name || 'Walk-in'}’s sale (${fmtDate(s.date)})` : 'a sale')}<div class="sub">${esc(r.change || '')} · why: ${esc(r.why || '')} · asked ${ago(r.at)}</div></div>${isBoss() ? `<button class="btn btn-sm btn-primary" data-act="seApprove" data-id="${esc(r.id)}">Approve</button><button class="btn btn-sm btn-ghost" data-act="seDecline" data-id="${esc(r.id)}">Decline</button>` : chip({ kind: 'warn', icon: '◷', label: 'Waiting' })}</li>`; }).join('')}</ul></section>`;
}
export const editedNote = s => (s.edits || []).length ? `<div style="justify-content:center" class="muted small">Corrected ${fmtDate(new Date(s.edits[s.edits.length - 1].at + 8 * 3600e3).toISOString().slice(0, 10))}${s.edits[s.edits.length - 1].approvedBy ? ' · approved by ' + esc(s.edits[s.edits.length - 1].approvedBy) : ''}</div>` : '';

Object.assign(ACT, {
  editSale(el) { const s = S.sales.find(x => x.id === el.dataset.id); if (s) editSaleModal(s); },
  seAdd() {
    const sel = document.getElementById('se-add'), v = sel && sel.value; if (!v) return;
    const [k, id] = v.split(':'), src = k === 's' ? svcById(id) : S.inventory.find(i => i.id === id); if (!src) return;
    const ex = S.se.lines.find(l => l.ref === id && l.kind === (k === 's' ? 'service' : 'product'));
    if (ex && k === 's') { toast(`${src.name} is already on the sale`); return; } if (ex) ex.qty++; else S.se.lines.push({ kind: k === 's' ? 'service' : 'product', ref: id, name: src.name, price: Number(src.price) || 0, qty: 1 });
    document.getElementById('se-lines').innerHTML = linesHTML(); sel.value = '';
  },
  seDel(el) { S.se.lines.splice(+el.dataset.i, 1); document.getElementById('se-lines').innerHTML = linesHTML(); },
  async seApprove(el) { const r = (S.saleEdits || []).find(x => x.id === el.dataset.id); if (!r) return; if (await applyFix(r.saleId, r.form, meName(), r.id)) toast('Approved. The sale is fixed.'); },
  async seDecline(el) { const r = (S.saleEdits || []).find(x => x.id === el.dataset.id); if (r && await patch('saleEdits', r.id, { status: 'declined', decidedBy: meName(), decidedAt: Date.now() })) { logAct('sale', `Declined ${r.byName || 'the front desk'}’s fix to a sale: ${r.change || ''}`); toast('Declined'); } },
});
Object.assign(FORM, {
  async saleEdit(f, e) {
    const s = S.sales.find(x => x.id === f.dataset.id); if (!s) return;
    const form = readForm(f), go = (e && e.submitter && e.submitter.value) || 'save';
    if (!form.lines.length) return modalErr(f, 'Leave at least one item, or void the sale instead.');
    if (!form.why) return modalErr(f, 'Say what was wrong.');
    if (form.lines.some(l => l.kind === 'service') && !form.barberId) return modalErr(f, 'Choose the barber who did the service.');
    const n = fixedSale(s, form); if (!what(s, n)) return modalErr(f, 'Nothing changed.');
    form.byName = meName();
    const done = async ok => { if (ok) { closeModal(); toast('Sale fixed'); setTimeout(() => { const x = S.sales.find(y => y.id === s.id); if (x) receiptModal(x); }, 120); } };
    if (go === 'save' && mayFix()) return done(await applyFix(s.id, form, meName()));
    if (go === 'pin') { S.afterPin = async () => done(await applyFix(s.id, form, 'Owner (PIN)')); pinModal('approve a fix to a sale'); return; }
    if (await put('saleEdits', newId(), { saleId: s.id, form, change: what(s, n), why: form.why, by: (S.user && S.user.uid) || '', byName: meName(), at: Date.now(), status: 'requested' })) {
      logAct('sale', `Asked the owner to fix a sale for ${s.name || 'a walk-in'}: ${what(s, n)}`); closeModal(); toast('Sent to the owner to approve');
    }
  },
});
