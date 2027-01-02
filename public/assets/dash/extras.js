// Dashboard · Checkout extras (Shop setup → Payments & tax → "Checkout extras"):
//  - Helper tasks: one-tap buttons on the checkout ticket, e.g. "Hair wash · Baby +₱20". The helper's amount is saved
//    on the sale (sale.assists = [{ staffId, label, amount }]) and counted as that person's commission in pay.
//  - Product bonus: when a ticket has a service AND products, the barber gets a fixed amount per product sold
//    (policy.productBonus, default ₱30), added to the sale's commission (sale.productBonus).
import { esc } from '../shared.js';
import { ACT, FORM, S } from './state.js';
import { info, money, num, pol, render, staffAll, staffById, toast } from './core.js';

export const productBonusAmt = () => { const v = pol().productBonus; return v == null ? 30 : Math.max(0, Number(v) || 0); };
// ₱ per product on a ticket that also has a service (and a barber), e.g. 2 pomades + a haircut → 2 × ₱30
export function productBonusOf(lines, barberId) {
  const amt = productBonusAmt(); if (!amt || !barberId) return 0;
  const ls = lines || []; if (!ls.some(l => l.kind === 'service')) return 0;
  return ls.filter(l => l.kind === 'product').reduce((t, l) => t + amt * (Number(l.qty) || 1), 0);
}
// helper tasks: saved list, or a first suggestion (Hair wash ₱20 for a staff member named Baby)
export function assistTasks() {
  if (Array.isArray(pol().assists)) return pol().assists.filter(t => t && t.label && t.staffId && Number(t.amount) > 0);
  const baby = staffAll().find(b => /^baby\b/i.test(b.name || '') && b.active !== false);
  return baby ? [{ id: 'wash', label: 'Hair wash', staffId: baby.id, amount: 20 }] : [];
}
export const assistTotalOf = sale => (sale.assists || []).reduce((t, a) => t + (Number(a.amount) || 0), 0);
export const assistFor = (sale, staffId) => (sale.assists || []).filter(a => a.staffId === staffId).reduce((t, a) => t + (Number(a.amount) || 0), 0);

// buttons on the ticket (tap to add / tap again to remove; the number shows how many times)
export function assistButtons(p) {
  const tasks = assistTasks(); if (!tasks.length) return '';
  const on = p.assists || [];
  return `<div class="assist-row" role="group" aria-label="Helper tasks">${tasks.map(t => { const n = on.filter(a => a.id === t.id).length, who = staffById(t.staffId);
    return `<button type="button" class="assist-btn${n ? ' on' : ''}" data-act="posAssist" data-id="${esc(t.id)}" aria-pressed="${!!n}">${esc(t.label)} · ${esc(who ? who.name : '?')} <b>+${money(t.amount)}</b>${n > 1 ? ` <span class="assist-n">×${n}</span>` : ''}</button>${n ? `<button type="button" class="assist-x" data-act="posAssistLess" data-id="${esc(t.id)}" aria-label="Remove one ${esc(t.label)}">−</button>` : ''}`; }).join('')}</div>`;
}
Object.assign(ACT, {
  posAssist(el) { const t = assistTasks().find(x => x.id === el.dataset.id); if (!t) return; S.pos.assists = [...(S.pos.assists || []), { id: t.id, label: t.label, staffId: t.staffId, amount: Number(t.amount) }]; render(); },
  posAssistLess(el) { const a = [...(S.pos.assists || [])], i = a.map(x => x.id).lastIndexOf(el.dataset.id); if (i >= 0) a.splice(i, 1); S.pos.assists = a; render(); },
  extraAdd() { S.extraRows = [...(S.extraRows || assistTasks()), { id: 't' + Date.now().toString(36), label: '', staffId: '', amount: '' }]; render(); },
  extraDel(el) { const r = [...(S.extraRows || assistTasks())]; r.splice(+el.dataset.i, 1); S.extraRows = r; render(); },
});

export function extrasPanel() {
  const rows = S.extraRows || assistTasks(), staff = staffAll().filter(b => b.active !== false);
  return `<section class="panel"><div class="panel-h"><h2>Checkout extras</h2></div>
    <form class="stack" data-form="checkoutExtras">
      <div class="field"><label for="ce-pb">Barber’s cut when a product is sold with a service (₱ per product)</label><input id="ce-pb" name="productBonus" type="number" min="0" step="1" value="${esc(productBonusAmt())}" style="max-width:140px"><p class="hint">Added to the barber’s commission on that sale. 0 = off.</p></div>
      <fieldset class="field"><legend>Helper tasks (buttons on the checkout ticket)</legend>
        ${rows.map((t, i) => `<div class="extra-row"><input name="label-${i}" value="${esc(t.label)}" placeholder="e.g. Hair wash" aria-label="Task"><select name="staff-${i}" aria-label="Who does it"><option value="">Who</option>${staff.map(b => `<option value="${esc(b.id)}"${b.id === t.staffId ? ' selected' : ''}>${esc(b.name)}</option>`).join('')}</select><input name="amount-${i}" type="number" min="0" step="1" value="${esc(t.amount)}" placeholder="₱" aria-label="Amount" style="max-width:100px"><input type="hidden" name="id-${i}" value="${esc(t.id)}"><button type="button" class="btn btn-sm btn-ghost" data-act="extraDel" data-i="${i}">Remove</button></div>`).join('') || '<p class="muted small" style="margin:0">None yet.</p>'}
        <button type="button" class="btn btn-sm" data-act="extraAdd" style="justify-self:start">+ Add a task</button>
        <p class="hint">Each tap on the checkout adds the amount to that person’s pay (as commission). The client isn’t charged for it.</p></fieldset>
      <div class="row"><button class="btn btn-primary btn-sm" type="submit">Save</button></div>
    </form></section>`;
}
Object.assign(FORM, {
  async checkoutExtras(f) {
    const fd = new FormData(f), rows = S.extraRows || assistTasks(), list = [];
    for (let i = 0; i < rows.length; i++) {
      const label = String(fd.get('label-' + i) || '').trim(), staffId = String(fd.get('staff-' + i) || ''), amount = num(fd.get('amount-' + i));
      if (!label && !staffId && !amount) continue;
      if (!label || !staffId || !(amount > 0)) return toast('Each helper task needs a name, a person and an amount.', 'bad');
      list.push({ id: String(fd.get('id-' + i) || 't' + i), label, staffId, amount });
    }
    const { saveInfo } = await import('./forms.js');
    if (await saveInfo({ policy: { ...pol(), productBonus: Math.max(0, num(fd.get('productBonus'))), assists: list } })) { S.extraRows = null; toast('Checkout extras saved'); }
  },
});
