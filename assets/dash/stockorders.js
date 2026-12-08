// Dashboard · Suppliers and purchase orders (Inventory → Orders, Suppliers).
//  suppliers/{id} { name, contact, phone, email, messenger, viber, address, terms, leadDays, notes }
//  inventory item: supplierId, orderQty (how many to order at a time), sku
//  orders/{id} { no: 'PO-0007', supplierId, date, expected, note, items: [{ itemId, name, unit, sku, qty, cost, got }],
//               status: draft → sent → confirmed → shipping → received (or cancelled), sentAt, sentVia,
//               paid: { status: 'unpaid' | 'paid', method, date }, history: [{ at, s, by }] }
// When an item runs low the owner is asked whether to order it from its supplier (a pop-up on the owner's screen,
// and "Order now" on Overview and Inventory). Receiving an order adds the stock and (once paid) records the expense.
import { esc } from '../shared.js';
import { call } from '../fb.js';
import { ACT, FORM, METHODS, S } from './state.js';
import { armed, chip, cur, del, field, fmtDate, info, money, newId, num, opt, patch, put, render, round2, shortDate, today, toast, addDays } from './core.js';
import { closeModal, modalErr, openModal } from './modals.js';
import { isBoss, logAct, meName } from './access.js';
import { alertCard } from './alerts.js';

export const PO = {
  draft: { label: 'Draft', kind: 'mute', icon: '✎' }, sent: { label: 'Sent', kind: 'info', icon: '↗' }, confirmed: { label: 'Confirmed', kind: 'info', icon: '✓' },
  shipping: { label: 'On the way', kind: 'warn', icon: '⇢' }, received: { label: 'Received', kind: 'good', icon: '✓' }, cancelled: { label: 'Cancelled', kind: 'mute', icon: '–' }
};
const OPEN = ['draft', 'sent', 'confirmed', 'shipping'];
const TERMS = [['', 'Not set'], ['cod', 'Cash on delivery'], ['7', '7 days'], ['15', '15 days'], ['30', '30 days'], ['prepaid', 'Pay before delivery']];
export const termsLabel = t => (TERMS.find(x => x[0] === String(t || '')) || [, t || 'Not set'])[1];
export const supById = id => (S.suppliers || []).find(s => s.id === id);
export const poTotal = o => round2((o.items || []).reduce((t, l) => t + (Number(l.qty) || 0) * (Number(l.cost) || 0), 0));
export const poGotTotal = o => round2((o.items || []).reduce((t, l) => t + (Number(l.got ?? l.qty) || 0) * (Number(l.cost) || 0), 0));
const isLow = i => (i.stock || 0) <= (i.reorder || 0);
// items already on an order that hasn't arrived
export const onOrder = itemId => (S.orders || []).filter(o => OPEN.includes(o.status)).some(o => (o.items || []).some(l => l.itemId === itemId));
export const orderQtyOf = i => Math.max(1, Number(i.orderQty) || Math.max(1, (Number(i.reorder) || 1) * 3 - Math.max(0, Number(i.stock) || 0)));
// low items, grouped by supplier, that aren't on an open order yet
export function lowToOrder() {
  const groups = new Map();
  for (const i of S.inventory) if (isLow(i) && !onOrder(i.id)) { const k = i.supplierId && supById(i.supplierId) ? i.supplierId : ''; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(i); }
  return [...groups.entries()].map(([supplierId, items]) => ({ sup: supById(supplierId) || null, supplierId, items })).sort((a, b) => (a.sup ? 0 : 1) - (b.sup ? 0 : 1));
}
// "Order now?" on Overview (Needs attention) and the Inventory page
export function orderPrompts(compact) {
  const g = lowToOrder(); if (!g.length || !isBoss()) return '';
  return g.map(({ sup, supplierId, items }) => compact
    ? `<li><span class="grow"><b>${items.length} low item${items.length > 1 ? 's' : ''}${sup ? ` from ${esc(sup.name)}` : ''}</b><span class="sub" style="display:block">${esc(items.slice(0, 3).map(i => `${i.name} (${i.stock} left)`).join(', '))}${items.length > 3 ? ` +${items.length - 3} more` : ''}</span></span>${sup ? `<button class="btn btn-sm btn-primary" data-act="poNew" data-sup="${esc(supplierId)}">Order now</button>` : `<button class="btn btn-sm" data-act="stockView" data-v="suppliers">Add supplier</button>`}</li>`
    : `<div class="banner order-banner"><span><b>${items.length} item${items.length > 1 ? 's are' : ' is'} low${sup ? ` at ${esc(sup.name)}` : ' and have no supplier yet'}.</b> ${esc(items.slice(0, 4).map(i => `${i.name} (${i.stock} left)`).join(', '))}${items.length > 4 ? ` +${items.length - 4} more` : ''}. ${sup ? 'Order now?' : 'Set their supplier in Edit to order them in one tap.'}</span>${sup ? `<button class="btn btn-sm btn-primary" data-act="poNew" data-sup="${esc(supplierId)}">Order from ${esc(sup.name)}</button>` : ''}</div>`).join('');
}

// ---------- the owner's pop-up when an item runs low ----------
let lastStock = null;
export function watchLow() {
  if (!S.loaded.inventory) return;
  const now = new Map(S.inventory.map(i => [i.id, i.stock || 0]));
  if (lastStock && isBoss()) for (const i of S.inventory) {
    const before = lastStock.get(i.id); if (before == null || before <= (i.reorder || 0) || !isLow(i) || onOrder(i.id)) continue; // only the moment it crosses the line
    const sup = supById(i.supplierId);
    alertCard({ kind: 'stock', icon: '!', title: `${i.name} is ${i.stock <= 0 ? 'out of stock' : 'running low'}`, detail: `${esc(i.stock)} ${esc(i.unit || 'left')} · reorder at ${esc(i.reorder)}${sup ? ` · supplier ${esc(sup.name)}` : ''}`,
      buttons: sup ? `<button type="button" class="btn btn-sm btn-primary" data-act="poNew" data-sup="${esc(sup.id)}" data-item="${esc(i.id)}">Order from ${esc(sup.name)}</button>` : `<a class="btn btn-sm" href="#stock">Open inventory</a>` });
  }
  lastStock = now;
}

// ---------- Inventory page: views ----------
export function stockTabs() {
  const v = S.stockView || 'items', open = (S.orders || []).filter(o => OPEN.includes(o.status)).length;
  return `<div class="seg" role="group" aria-label="Inventory">${[['items', 'Items'], ['orders', `Orders${open ? ` (${open})` : ''}`], ['suppliers', `Suppliers (${(S.suppliers || []).length})`]].map(([k, l]) => `<button type="button" data-act="stockView" data-v="${k}" aria-pressed="${v === k}">${l}</button>`).join('')}</div>`;
}
export function suppliersView() {
  const list = [...(S.suppliers || [])].sort((a, b) => a.name.localeCompare(b.name));
  return `<section class="panel"><div class="panel-h"><h2>Suppliers</h2><button class="btn btn-sm btn-primary" data-act="supNew">+ Supplier</button></div>
    ${list.length ? `<div class="sup-grid">${list.map(s => { const items = S.inventory.filter(i => i.supplierId === s.id), low = items.filter(isLow).length, open = (S.orders || []).filter(o => o.supplierId === s.id && OPEN.includes(o.status)).length;
      return `<article class="sup-card"><div class="row" style="justify-content:space-between;align-items:flex-start"><div><h3>${esc(s.name)}</h3>${s.contact ? `<p class="muted small">${esc(s.contact)}</p>` : ''}</div>${low ? chip({ kind: 'warn', icon: '!', label: `${low} low` }) : ''}</div>
        <dl class="sup-dl">${s.phone ? `<dt>Mobile</dt><dd><span class="sel">${esc(s.phone)}</span></dd>` : ''}${s.email ? `<dt>Email</dt><dd><span class="sel">${esc(s.email)}</span></dd>` : ''}${s.messenger ? `<dt>Messenger</dt><dd><a href="${esc(msgUrl(s.messenger))}" target="_blank" rel="noopener">${esc(s.messenger.replace(/^https?:\/\/(www\.)?/, ''))}</a></dd>` : ''}${s.address ? `<dt>Address</dt><dd>${esc(s.address)}</dd>` : ''}<dt>Terms</dt><dd>${esc(termsLabel(s.terms))}${s.leadDays ? ` · delivers in about ${esc(s.leadDays)} day${+s.leadDays === 1 ? '' : 's'}` : ''}</dd></dl>
        <p class="muted small">${items.length} item${items.length === 1 ? '' : 's'}${open ? ` · ${open} open order${open > 1 ? 's' : ''}` : ''}${s.notes ? ` · ${esc(s.notes)}` : ''}</p>
        <div class="row"><button class="btn btn-sm btn-primary" data-act="poNew" data-sup="${esc(s.id)}">New order</button><button class="btn btn-sm btn-ghost" data-act="supEdit" data-id="${esc(s.id)}">Edit</button></div></article>`; }).join('')}</div>`
      : '<p class="empty">No suppliers yet. Add the distributors you buy pomade, blades and other supplies from: their contact person, number, email and address. Then link each item to its supplier and order in one tap when stock is low.</p>'}</section>`;
}
export function ordersView() {
  const list = [...(S.orders || [])].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const open = list.filter(o => OPEN.includes(o.status)), done = list.filter(o => !OPEN.includes(o.status)).slice(0, 30);
  const unpaid = list.filter(o => o.status === 'received' && (o.paid || {}).status !== 'paid');
  const tbl = rows => `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Order</th><th>Supplier</th><th>Items</th><th class="r">Amount</th><th>Status</th><th>Payment</th><th></th></tr></thead><tbody>
    ${rows.map(o => `<tr><td class="nowrap"><b>${esc(o.no)}</b><div class="muted small">${shortDate(o.date)}${o.expected && OPEN.includes(o.status) ? ` · needed ${shortDate(o.expected)}` : ''}</div></td><td>${esc((supById(o.supplierId) || {}).name || 'No supplier')}</td>
      <td class="small">${esc((o.items || []).map(l => `${l.name} ×${l.qty}`).join(', '))}</td><td class="r"><b>${money(o.status === 'received' ? poGotTotal(o) : poTotal(o), 1)}</b></td><td>${chip(PO[o.status] || PO.draft)}${o.sentVia && o.status === 'sent' ? `<div class="muted small">by ${esc(o.sentVia === 'sms' ? 'text' : o.sentVia)}</div>` : ''}</td>
      <td>${o.status === 'cancelled' ? '' : (o.paid || {}).status === 'paid' ? chip({ kind: 'good', icon: '₱', label: `Paid${o.paid.method ? ' · ' + o.paid.method : ''}` }) : chip({ kind: o.status === 'received' ? 'warn' : 'mute', icon: '₱', label: 'Not paid' })}</td>
      <td><div class="acts"><button class="btn btn-sm${OPEN.includes(o.status) ? ' btn-primary' : ' btn-ghost'}" data-act="poOpen" data-id="${esc(o.id)}">${o.status === 'draft' ? 'Finish & send' : OPEN.includes(o.status) ? 'Update' : 'View'}</button></div></td></tr>`).join('')}</tbody></table></div>`;
  return `${orderPrompts()}
  <section class="panel"><div class="panel-h"><h2>Open orders</h2><button class="btn btn-sm btn-primary" data-act="poNew">+ New order</button></div>
    ${open.length ? tbl(open) : '<p class="empty">No open orders. When an item is low, tap “Order now” and the order is filled in for you.</p>'}</section>
  ${unpaid.length ? `<section class="panel"><div class="panel-h"><h2>Received, not paid yet</h2><span class="muted small">${money(unpaid.reduce((t, o) => t + poGotTotal(o), 0), 1)} owed to suppliers</span></div>${tbl(unpaid)}</section>` : ''}
  ${done.length ? `<section class="panel"><div class="panel-h"><h2>Past orders</h2></div>${tbl(done)}</section>` : ''}`;
}
const msgUrl = m => /^https?:/i.test(m) ? m : `https://m.me/${String(m).replace(/^@/, '')}`;

// ---------- supplier form ----------
export function supplierModal(s) {
  const c = s || {};
  openModal(s ? 'Edit supplier' : 'New supplier', `<form class="stack" data-form="supplier" data-id="${esc(c.id || '')}">
    <div class="fgrid">${field('Company or store name', `<input id="m-sname" name="name" value="${esc(c.name || '')}" required maxlength="80" placeholder="e.g. Barber Supply PH">`, 'm-sname')}${field('Contact person', `<input id="m-scontact" name="contact" value="${esc(c.contact || '')}" maxlength="60" placeholder="e.g. Ms. Joy">`, 'm-scontact')}</div>
    <div class="fgrid">${field('Mobile number', `<input id="m-sphone" name="phone" type="tel" inputmode="tel" value="${esc(c.phone || '')}" maxlength="30" placeholder="0917 123 4567">`, 'm-sphone')}${field('Email (orders are sent here)', `<input id="m-semail" name="email" type="email" value="${esc(c.email || '')}" maxlength="120" placeholder="orders@supplier.com">`, 'm-semail')}</div>
    <div class="fgrid">${field('Messenger or Facebook page (optional)', `<input id="m-smsg" name="messenger" value="${esc(c.messenger || '')}" maxlength="120" placeholder="facebook.com/barbersupplyph">`, 'm-smsg')}${field('Viber number (optional)', `<input id="m-sviber" name="viber" type="tel" value="${esc(c.viber || '')}" maxlength="30">`, 'm-sviber')}</div>
    ${field('Address (warehouse or store)', `<textarea id="m-saddr" name="address" rows="2" maxlength="200" placeholder="Street, barangay, city">${esc(c.address || '')}</textarea>`, 'm-saddr')}
    <div class="fgrid">${field('Payment terms', `<select id="m-sterms" name="terms">${TERMS.map(([k, l]) => opt(k, l, String(c.terms || '') === k)).join('')}</select>`, 'm-sterms')}${field('Usually delivers in (days)', `<input id="m-slead" name="leadDays" type="number" min="0" max="60" value="${esc(c.leadDays ?? '')}" placeholder="e.g. 3">`, 'm-slead')}</div>
    ${field('Notes', `<input id="m-snotes" name="notes" value="${esc(c.notes || '')}" maxlength="160" placeholder="e.g. Minimum order ₱2,000, free delivery in Antipolo">`, 'm-snotes')}
    ${s ? `<details class="field"><summary>Items from this supplier</summary><p class="muted small">Link items in Inventory → Items → Edit → Supplier.</p><ul class="small">${S.inventory.filter(i => i.supplierId === c.id).map(i => `<li>${esc(i.name)} · ${esc(i.stock)} ${esc(i.unit || '')} in stock</li>`).join('') || '<li class="muted">None yet</li>'}</ul></details>` : ''}
    <p class="err" id="m-err" hidden></p>
    <div class="modal-f">${s ? `<button type="button" class="btn btn-danger" data-act="supDel" data-id="${esc(c.id)}" style="margin-right:auto">Delete</button>` : ''}<button type="button" class="btn btn-ghost" data-act="closeModal">Cancel</button><button class="btn btn-primary" type="submit">${s ? 'Save supplier' : 'Add supplier'}</button></div></form>`);
}

// ---------- order form ----------
const nextNo = () => { const n = Math.max(0, ...(S.orders || []).map(o => parseInt(String(o.no || '').replace(/\D/g, ''), 10) || 0)) + 1; return `PO-${String(n).padStart(4, '0')}`; };
export function poModal(o, opts = {}) {
  const isNew = !o, sid = o ? o.supplierId : (opts.sup || ''), sup = supById(sid);
  let items = o ? o.items : null;
  if (!items) { // a new order: the supplier's low items (or the one that ran low), with the usual order quantity
    const pick = S.inventory.filter(i => (opts.item ? i.id === opts.item : true) && i.supplierId === sid && (opts.item || isLow(i)) && !onOrder(i.id));
    items = pick.map(i => ({ itemId: i.id, name: i.name, unit: i.unit || '', sku: i.sku || '', qty: orderQtyOf(i), cost: Number(i.cost) || 0 }));
  }
  const others = S.inventory.filter(i => !items.some(l => l.itemId === i.id)).sort((a, b) => (a.supplierId === sid ? 0 : 1) - (b.supplierId === sid ? 0 : 1) || a.name.localeCompare(b.name));
  S.poDraft = { id: o ? o.id : '', items: items.map(x => ({ ...x })) };
  openModal(isNew ? 'New order' : `Order ${o.no}`, `<form class="stack" data-form="po" data-id="${esc(o ? o.id : '')}">
    <div class="fgrid">${field('Supplier', `<select id="m-posup" name="supplierId" required>${opt('', 'Choose a supplier', !sid)}${(S.suppliers || []).map(s => opt(s.id, s.name, s.id === sid)).join('')}</select>`, 'm-posup')}${field('Needed by (optional)', `<input id="m-poexp" name="expected" type="date" value="${esc((o && o.expected) || (sup && sup.leadDays ? addDays(today(), +sup.leadDays) : ''))}" min="${today()}">`, 'm-poexp')}</div>
    ${!(S.suppliers || []).length ? '<p class="hint">Add a supplier first: Inventory → Suppliers → + Supplier.</p>' : ''}
    <div class="po-lines" id="po-lines">${poLinesHTML()}</div>
    <div class="row"><label class="sr" for="m-poadd">Add an item</label><select id="m-poadd" style="flex:1;min-width:0">${opt('', '+ Add an item…', true)}${others.map(i => opt(i.id, `${i.name} · ${i.stock} ${i.unit || ''} in stock${i.supplierId && i.supplierId !== sid ? ' · ' + ((supById(i.supplierId) || {}).name || '') : ''}`)).join('')}</select><button type="button" class="btn btn-sm" data-act="poAddLine">Add</button></div>
    ${field('Note to the supplier (optional)', `<input id="m-ponote" name="note" value="${esc((o && o.note) || '')}" maxlength="200" placeholder="e.g. Please include the receipt. Deliver before 6 PM.">`, 'm-ponote')}
    <p class="err" id="m-err" hidden></p>
    <div class="modal-f">${o && o.status === 'draft' ? `<button type="button" class="btn btn-danger" data-act="poDel" data-id="${esc(o.id)}" style="margin-right:auto">Delete draft</button>` : ''}<button type="button" class="btn btn-ghost" data-act="closeModal">Cancel</button><button class="btn" type="submit" name="next" value="draft">Save draft</button><button class="btn btn-primary" type="submit" name="next" value="send">Save and send</button></div></form>`, true);
}
function poLinesHTML() {
  const L = S.poDraft.items;
  if (!L.length) return '<p class="muted small">No items yet. Add what you need below.</p>';
  return `<div class="tbl-wrap"><table class="tbl po-tbl"><thead><tr><th>Item</th><th class="r">Qty</th><th class="r">Cost each</th><th class="r">Amount</th><th></th></tr></thead><tbody>
    ${L.map((l, i) => { const it = S.inventory.find(x => x.id === l.itemId); return `<tr><td><b>${esc(l.name)}</b>${it ? `<div class="muted small">${esc(it.stock)} ${esc(it.unit || '')} in stock · reorder at ${esc(it.reorder)}</div>` : ''}</td>
      <td class="r"><label class="sr" for="po-q${i}">Quantity of ${esc(l.name)}</label><input id="po-q${i}" class="num-in" data-po="qty" data-i="${i}" type="number" min="1" value="${esc(l.qty)}"></td>
      <td class="r"><label class="sr" for="po-c${i}">Cost each of ${esc(l.name)}</label><input id="po-c${i}" class="num-in" data-po="cost" data-i="${i}" inputmode="decimal" value="${esc(l.cost || '')}" placeholder="0"></td>
      <td class="r" id="po-a${i}">${money((+l.qty || 0) * (+l.cost || 0), 1)}</td><td><button type="button" class="icon-btn" data-act="poDelLine" data-i="${i}" aria-label="Remove ${esc(l.name)}">✕</button></td></tr>`; }).join('')}
    </tbody><tfoot><tr><td colspan="3" class="r"><b>Total</b></td><td class="r"><b id="po-total">${money(L.reduce((t, l) => t + (+l.qty || 0) * (+l.cost || 0), 0), 1)}</b></td><td></td></tr></tfoot></table></div>`;
}
document.addEventListener('input', e => {
  const el = e.target; if (!el.dataset || !el.dataset.po || !S.poDraft) return;
  const l = S.poDraft.items[+el.dataset.i]; if (!l) return;
  l[el.dataset.po] = el.dataset.po === 'qty' ? Math.max(0, parseInt(el.value, 10) || 0) : round2(num(el.value));
  const a = document.getElementById('po-a' + el.dataset.i); if (a) a.textContent = money((+l.qty || 0) * (+l.cost || 0), 1);
  const t = document.getElementById('po-total'); if (t) t.textContent = money(S.poDraft.items.reduce((s, x) => s + (+x.qty || 0) * (+x.cost || 0), 0), 1);
});

// ---------- an order: send, track, receive, pay ----------
export function poView(o) {
  const sup = supById(o.supplierId) || {}, st = PO[o.status] || PO.draft, steps = ['sent', 'confirmed', 'shipping', 'received'], at = steps.indexOf(o.status);
  const text = poMessage(o, sup);
  openModal(`Order ${o.no}`, `<div class="stack po-view">
    <div class="row" style="justify-content:space-between"><div><b>${esc(sup.name || 'No supplier')}</b><div class="muted small">${fmtDate(o.date)}${o.expected ? ` · needed by ${fmtDate(o.expected)}` : ''} · ${esc(termsLabel(sup.terms))}</div></div>${chip(st)}</div>
    ${o.status !== 'cancelled' ? `<ol class="po-steps">${['Sent', 'Confirmed', 'On the way', 'Received'].map((l, i) => `<li class="${i <= at ? 'on' : ''}${o.status === 'draft' && i === 0 ? ' next' : ''}">${l}</li>`).join('')}</ol>` : ''}
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Item</th><th class="r">Ordered</th>${o.status === 'received' ? '<th class="r">Received</th>' : ''}<th class="r">Cost each</th><th class="r">Amount</th></tr></thead><tbody>
      ${(o.items || []).map(l => `<tr><td>${esc(l.name)}</td><td class="r">${esc(l.qty)} ${esc(l.unit || '')}</td>${o.status === 'received' ? `<td class="r">${esc(l.got ?? l.qty)}</td>` : ''}<td class="r">${money(l.cost || 0, 1)}</td><td class="r">${money((o.status === 'received' ? (l.got ?? l.qty) : l.qty) * (l.cost || 0), 1)}</td></tr>`).join('')}
    </tbody><tfoot><tr><td colspan="${o.status === 'received' ? 4 : 3}" class="r"><b>Total</b></td><td class="r"><b>${money(o.status === 'received' ? poGotTotal(o) : poTotal(o), 1)}</b></td></tr></tfoot></table></div>
    ${o.note ? `<p class="note">${esc(o.note)}</p>` : ''}
    ${OPEN.includes(o.status) ? `<div class="po-send"><p class="eyebrow">${o.status === 'draft' ? 'Send to the supplier' : 'Send again'}</p>
      <div class="row">${sup.email ? `<button type="button" class="btn btn-sm${o.status === 'draft' ? ' btn-primary' : ''}" data-act="poSend" data-via="email" data-id="${esc(o.id)}">Email to ${esc(sup.email)}</button>` : ''}${sup.phone ? `<button type="button" class="btn btn-sm" data-act="poSend" data-via="sms" data-id="${esc(o.id)}">Text to ${esc(sup.phone)}</button>` : ''}
      <button type="button" class="btn btn-sm" data-act="poCopy" data-id="${esc(o.id)}">Copy the order</button>${sup.messenger ? `<a class="btn btn-sm btn-ghost" href="${esc(msgUrl(sup.messenger))}" target="_blank" rel="noopener" data-act="poCopy" data-id="${esc(o.id)}" data-keep="1">Copy and open Messenger</a>` : ''}${sup.viber ? `<span class="muted small">Viber: <span class="sel">${esc(sup.viber)}</span></span>` : ''}</div>
      ${!sup.email && !sup.phone ? '<p class="muted small">Add the supplier’s email or mobile number to send the order from here, or copy it and send it on Messenger.</p>' : ''}
      <details><summary class="small">See the message</summary><pre class="po-text">${esc(text)}</pre></details></div>` : ''}
    ${o.history && o.history.length ? `<details><summary class="small">History</summary><ul class="small muted">${o.history.map(h => `<li>${new Date(h.at).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' })}: ${esc((PO[h.s] || {}).label || h.s)}${h.via ? ' by ' + esc(h.via === 'sms' ? 'text' : h.via) : ''}${h.by ? ' · ' + esc(h.by) : ''}</li>`).join('')}</ul></details>` : ''}
    <div class="modal-f">${OPEN.includes(o.status) ? `<button type="button" class="btn btn-danger" data-act="poCancel" data-id="${esc(o.id)}" style="margin-right:auto">Cancel order</button><button type="button" class="btn btn-ghost" data-act="poEdit" data-id="${esc(o.id)}">Edit items</button>` : ''}
      ${o.status === 'sent' ? `<button type="button" class="btn" data-act="poStatus" data-s="confirmed" data-id="${esc(o.id)}">Supplier confirmed</button>` : ''}${['sent', 'confirmed'].includes(o.status) ? `<button type="button" class="btn" data-act="poStatus" data-s="shipping" data-id="${esc(o.id)}">On the way</button>` : ''}
      ${['sent', 'confirmed', 'shipping'].includes(o.status) ? `<button type="button" class="btn btn-primary" data-act="poReceive" data-id="${esc(o.id)}">Receive items</button>` : ''}
      ${o.status === 'received' && (o.paid || {}).status !== 'paid' ? `<button type="button" class="btn btn-primary" data-act="poPay" data-id="${esc(o.id)}">Record payment</button>` : ''}
      ${!OPEN.includes(o.status) ? '<button type="button" class="btn btn-primary" data-act="closeModal">Done</button>' : ''}</div></div>`, true);
}
export function poMessage(o, sup) {
  const sh = info().shop || {};
  return [`Purchase order ${o.no} from ${sh.name || 'our shop'}`, sup.contact ? `Hi ${sup.contact},` : 'Hi,', 'Please deliver:', ...(o.items || []).filter(l => l.qty > 0).map(l => `- ${l.name}${l.sku ? ` (${l.sku})` : ''} x${l.qty}${l.unit ? ' ' + l.unit : ''}`),
    o.expected ? `Needed by ${fmtDate(o.expected)}.` : '', `Deliver to: ${sh.address || ''}`, o.note ? `Note: ${o.note}` : '', `Please confirm. ${sh.phone ? 'Call or text ' + sh.phone + '.' : ''}`].filter(Boolean).join('\n');
}
function receiveModal(o) {
  openModal(`Receive ${o.no}`, `<form class="stack" data-form="poReceive" data-id="${esc(o.id)}">
    <p class="muted">Count what arrived. The stock goes up by what you type here.</p>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Item</th><th class="r">Ordered</th><th class="r">Arrived</th><th class="r">Cost each</th></tr></thead><tbody>
      ${(o.items || []).map((l, i) => `<tr><td>${esc(l.name)}</td><td class="r">${esc(l.qty)}</td><td class="r"><label class="sr" for="rc-q${i}">Arrived: ${esc(l.name)}</label><input id="rc-q${i}" class="num-in" name="got_${i}" type="number" min="0" value="${esc(l.qty)}"></td><td class="r"><label class="sr" for="rc-c${i}">Cost each: ${esc(l.name)}</label><input id="rc-c${i}" class="num-in" name="cost_${i}" inputmode="decimal" value="${esc(l.cost || '')}"></td></tr>`).join('')}
    </tbody></table></div>
    <label class="check"><input type="checkbox" name="keepRest" checked> If something is short, keep the rest on order (a follow-up order is made for what didn’t arrive)</label>
    <fieldset class="field"><legend>Payment</legend><div class="row"><label class="check"><input type="radio" name="pay" value="now" ${termsLabel((supById(o.supplierId) || {}).terms) === 'Cash on delivery' ? 'checked' : ''}> Paid now</label><label class="check"><input type="radio" name="pay" value="later" ${termsLabel((supById(o.supplierId) || {}).terms) === 'Cash on delivery' ? '' : 'checked'}> Pay later</label></div>
      ${field('Paid by', `<select id="rc-meth" name="method">${METHODS.map(m => opt(m, m, m === 'Cash')).join('')}</select>`, 'rc-meth')}<p class="hint">Paid now records a “Stock purchase” expense today. Pay later keeps it under “Received, not paid yet” until you record the payment.</p></fieldset>
    <p class="err" id="m-err" hidden></p><div class="modal-f"><button type="button" class="btn btn-ghost" data-act="closeModal">Cancel</button><button class="btn btn-primary" type="submit">Add to stock</button></div></form>`, true);
}
function payModal(o) {
  openModal(`Pay ${o.no}`, `<form class="stack" data-form="poPay" data-id="${esc(o.id)}"><p>Pay <b>${esc((supById(o.supplierId) || {}).name || 'the supplier')}</b> <b>${money(poGotTotal(o), 1)}</b> for ${esc(o.no)}.</p>
    <div class="fgrid">${field('Date paid', `<input id="pp-date" name="date" type="date" value="${today()}" max="${today()}">`, 'pp-date')}${field('Paid by', `<select id="pp-meth" name="method">${METHODS.map(m => opt(m, m, m === 'Cash')).join('')}</select>`, 'pp-meth')}</div>
    <p class="hint">This records a ${money(poGotTotal(o), 1)} “Stock purchase” expense.</p><div class="modal-f"><button type="button" class="btn btn-ghost" data-act="closeModal">Cancel</button><button class="btn btn-primary" type="submit">Record payment</button></div></form>`);
}
const hist = (o, s, extra = {}) => [...(o.history || []), { at: Date.now(), s, by: meName(), ...extra }].slice(-30);
async function payExpense(o, method, date) {
  const amt = poGotTotal(o); if (!(amt > 0)) return true;
  return put('expenses', newId(), { date, cat: 'Stock purchase', kind: 'opex', desc: `${o.no} · ${(supById(o.supplierId) || {}).name || 'Supplier'}`, amount: amt, method, orderId: o.id, createdAt: Date.now() });
}

Object.assign(ACT, {
  stockView(el) { S.stockView = el.dataset.v; closeModal(true); if (location.hash !== '#stock') location.hash = '#stock'; else render(); },
  supNew() { supplierModal(null); },
  supEdit(el) { const s = supById(el.dataset.id); if (s) supplierModal(s); },
  async supDel(el) { if (!armed(el)) return; const s = supById(el.dataset.id); if (await del('suppliers', el.dataset.id)) { for (const i of S.inventory.filter(x => x.supplierId === el.dataset.id)) await patch('inventory', i.id, { supplierId: '' }); logAct('stock', `Deleted supplier ${s ? s.name : ''}`); closeModal(); toast('Supplier deleted'); } },
  poNew(el) { if (!(S.suppliers || []).length) { toast('Add a supplier first.'); S.stockView = 'suppliers'; location.hash = '#stock'; render(); return; } const box = el && el.closest && el.closest('.alert'); if (box) box.remove(); poModal(null, { sup: el && el.dataset ? el.dataset.sup || '' : '', item: el && el.dataset ? el.dataset.item || '' : '' }); },
  poOpen(el) { const o = (S.orders || []).find(x => x.id === el.dataset.id); if (!o) return; o.status === 'draft' ? poModal(o) : poView(o); },
  poEdit(el) { const o = (S.orders || []).find(x => x.id === el.dataset.id); if (o) poModal(o); },
  poAddLine() { const sel = document.getElementById('m-poadd'), i = S.inventory.find(x => x.id === (sel && sel.value)); if (!i) return; S.poDraft.items.push({ itemId: i.id, name: i.name, unit: i.unit || '', sku: i.sku || '', qty: orderQtyOf(i), cost: Number(i.cost) || 0 }); document.getElementById('po-lines').innerHTML = poLinesHTML(); sel.querySelector(`option[value="${CSS.escape(i.id)}"]`).remove(); sel.value = ''; },
  poDelLine(el) { S.poDraft.items.splice(+el.dataset.i, 1); document.getElementById('po-lines').innerHTML = poLinesHTML(); },
  async poDel(el) { if (!armed(el)) return; if (await del('orders', el.dataset.id)) { closeModal(); toast('Draft deleted'); } },
  async poSend(el) { if (!armed(el)) return;
    const o = (S.orders || []).find(x => x.id === el.dataset.id); if (!o) return; el.disabled = true; const t = el.textContent; el.textContent = 'Sending…';
    try { const r = await call('sendPurchaseOrder', { id: o.id, via: el.dataset.via }); toast(r && r.demo ? `Demo: the order would be ${el.dataset.via === 'sms' ? 'texted' : 'emailed'} to ${r.to}` : `Order sent to ${r.to}`); const n = (S.orders || []).find(x => x.id === o.id); if (n) poView({ ...n, status: n.status === 'draft' ? 'sent' : n.status }); }
    catch (e) { toast(e.message || 'Couldn’t send. Copy the order instead.', 'bad'); el.disabled = false; el.textContent = t; }
  },
  async poCopy(el, e) {
    const o = (S.orders || []).find(x => x.id === el.dataset.id); if (!o) return;
    try { await navigator.clipboard.writeText(poMessage(o, supById(o.supplierId) || {})); toast('Order copied. Paste it in Messenger or Viber.'); } catch (_) { toast('Couldn’t copy. Open “See the message” and copy it from there.'); }
    if (o.status === 'draft') await patch('orders', o.id, { status: 'sent', sentAt: Date.now(), sentVia: 'copied', history: hist(o, 'sent', { via: 'message' }) });
    if (!el.dataset.keep) { const n = (S.orders || []).find(x => x.id === o.id); if (n) setTimeout(() => poView(n), 50); }
  },
  async poStatus(el) { const o = (S.orders || []).find(x => x.id === el.dataset.id); if (!o) return; const s = el.dataset.s; if (await patch('orders', o.id, { status: s, history: hist(o, s) })) { logAct('stock', `Order ${o.no}: ${PO[s].label.toLowerCase()}`); poView({ ...o, status: s, history: hist(o, s) }); } },
  poReceive(el) { const o = (S.orders || []).find(x => x.id === el.dataset.id); if (o) receiveModal(o); },
  poPay(el) { const o = (S.orders || []).find(x => x.id === el.dataset.id); if (o) payModal(o); },
  async poCancel(el) { if (!armed(el)) return; const o = (S.orders || []).find(x => x.id === el.dataset.id); if (o && await patch('orders', o.id, { status: 'cancelled', history: hist(o, 'cancelled') })) { logAct('stock', `Cancelled order ${o.no}`); closeModal(); toast(`${o.no} cancelled`); } },
});
Object.assign(FORM, {
  async supplier(f) {
    const fd = new FormData(f), g = k => String(fd.get(k) || '').trim(), name = g('name');
    if (!name) return modalErr(f, 'Type the supplier’s name.');
    const email = g('email'); if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return modalErr(f, 'Check the email address.');
    const data = { name, contact: g('contact'), phone: g('phone'), email, messenger: g('messenger'), viber: g('viber'), address: g('address'), terms: g('terms'), leadDays: Math.max(0, Math.min(60, parseInt(fd.get('leadDays'), 10) || 0)), notes: g('notes') };
    const ok = f.dataset.id ? await patch('suppliers', f.dataset.id, data) : await put('suppliers', newId(), { ...data, createdAt: Date.now() });
    if (ok) { logAct('stock', `${f.dataset.id ? 'Changed' : 'Added'} supplier ${name}`); closeModal(); toast(f.dataset.id ? 'Supplier saved' : `${name} added. Link items to it in Items → Edit.`); }
  },
  async po(f, e) {
    const fd = new FormData(f), supplierId = String(fd.get('supplierId') || ''), next = (e && e.submitter && e.submitter.value) || 'draft';
    if (!supplierId) return modalErr(f, 'Choose the supplier.');
    const items = S.poDraft.items.filter(l => l.qty > 0); if (!items.length) return modalErr(f, 'Add at least one item with a quantity.');
    const prev = f.dataset.id ? (S.orders || []).find(x => x.id === f.dataset.id) : null, id = prev ? prev.id : newId();
    const data = { supplierId, expected: String(fd.get('expected') || ''), note: String(fd.get('note') || '').trim(), items: items.map(l => ({ itemId: l.itemId, name: l.name, unit: l.unit || '', sku: l.sku || '', qty: l.qty, cost: round2(l.cost || 0) })) };
    const ok = prev ? await patch('orders', id, data) : await put('orders', id, { ...data, no: nextNo(), date: today(), status: 'draft', createdAt: Date.now(), paid: { status: 'unpaid' }, history: [{ at: Date.now(), s: 'draft', by: meName() }] });
    if (!ok) return;
    for (const l of items) { const it = S.inventory.find(x => x.id === l.itemId); if (it && (!it.supplierId || (l.cost && l.cost !== it.cost))) await patch('inventory', it.id, { ...(!it.supplierId ? { supplierId } : {}), ...(l.cost && l.cost !== it.cost ? { cost: l.cost } : {}) }); }
    if (!prev) logAct('stock', `Made order ${(S.orders.find(x => x.id === id) || {}).no || ''} for ${(supById(supplierId) || {}).name || ''}: ${items.map(l => `${l.name} ×${l.qty}`).join(', ')}`);
    setTimeout(() => { const o = (S.orders || []).find(x => x.id === id); if (!o) { closeModal(); return; } if (next === 'send') poView(o); else { closeModal(); toast(`${o.no} saved as a draft`); } }, 60);
  },
  async poReceive(f) {
    const o = (S.orders || []).find(x => x.id === f.dataset.id); if (!o) return; const fd = new FormData(f);
    const items = (o.items || []).map((l, i) => ({ ...l, got: Math.max(0, parseInt(fd.get('got_' + i), 10) || 0), cost: round2(num(fd.get('cost_' + i)) || l.cost || 0) }));
    if (!items.some(l => l.got > 0)) return modalErr(f, 'Type how many arrived.');
    for (const l of items.filter(x => x.got > 0)) { const it = S.inventory.find(x => x.id === l.itemId); if (!it) continue; await patch('inventory', it.id, { stock: (it.stock || 0) + l.got, ...(l.cost ? { cost: l.cost } : {}), log: [...(it.log || []), { at: Date.now(), delta: l.got, note: `Received ${o.no}` }].slice(-20) }); }
    const now = fd.get('pay') === 'now', method = String(fd.get('method') || 'Cash'), upd = { items, status: 'received', receivedAt: Date.now(), history: hist(o, 'received'), ...(now ? { paid: { status: 'paid', method, date: today() } } : {}) };
    if (!await patch('orders', o.id, upd)) return;
    if (now) await payExpense({ ...o, ...upd }, method, today());
    // short delivery: what didn't arrive stays on order as a follow-up (PO-0007-B), already confirmed by the supplier
    const rest = items.filter(l => l.got < l.qty).map(l => ({ itemId: l.itemId, name: l.name, unit: l.unit || '', sku: l.sku || '', qty: l.qty - l.got, cost: l.cost || 0 }));
    let restNo = '';
    if (rest.length && fd.has('keepRest')) {
      const base = String(o.no).replace(/-[A-Z]$/, ''), used = new Set((S.orders || []).map(x => x.no)); let k = 66; while (used.has(`${base}-${String.fromCharCode(k)}`)) k++; restNo = `${base}-${String.fromCharCode(k)}`;
      await put('orders', newId(), { no: restNo, supplierId: o.supplierId, date: today(), expected: o.expected && o.expected > today() ? o.expected : '', note: `What didn’t arrive with ${o.no}`, items: rest, status: 'confirmed', parentId: o.id, createdAt: Date.now(), paid: { status: 'unpaid' }, history: [{ at: Date.now(), s: 'confirmed', by: meName() }] });
    }
    logAct('stock', `Received order ${o.no}: ${items.filter(l => l.got).map(l => `${l.name} ×${l.got}`).join(', ')}${now ? ` · paid ${money(poGotTotal({ items }), 1)} ${method}` : ' · to pay later'}${restNo ? ` · ${rest.map(l => `${l.name} ×${l.qty}`).join(', ')} still to come (${restNo})` : ''}`);
    closeModal(); toast(restNo ? `${o.no} received. The rest is on ${restNo}.` : `${o.no} received. Stock updated.`);
  },
  async poPay(f) {
    const o = (S.orders || []).find(x => x.id === f.dataset.id); if (!o) return; const fd = new FormData(f), method = String(fd.get('method') || 'Cash'), date = String(fd.get('date') || today());
    if (await patch('orders', o.id, { paid: { status: 'paid', method, date }, history: hist(o, 'paid') }) && await payExpense(o, method, date)) { logAct('stock', `Paid ${money(poGotTotal(o), 1)} for order ${o.no} (${method})`); closeModal(); toast('Payment recorded'); }
  },
});
