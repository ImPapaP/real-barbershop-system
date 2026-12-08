// Dashboard · Stock a sale uses: retail products sold, and the supplies each service uses (Shop setup → service →
// "Supplies it uses"). Checkout takes them off Inventory; a void or a fix to a sale puts back or takes the difference.
// sale.supplyCost keeps what the supplies cost at the time, so Reports can show what each service really leaves.
import { esc, sum } from '../shared.js';
import { ACT, S } from './state.js';
import { money, patch, round2, svcById } from './core.js';
import { usesRows } from './modals.js';

const r3 = n => Math.round(n * 1000) / 1000;
// item id → how many this ticket uses
export function usageOf(lines) {
  const m = new Map(), add = (id, q) => { if (id && q) m.set(id, r3((m.get(id) || 0) + q)); };
  for (const l of lines || []) {
    if (l.kind === 'product') add(l.ref, Number(l.qty) || 0);
    else if (l.kind === 'service') { const sv = svcById(l.ref); for (const u of (sv && sv.uses) || []) add(u.id, (Number(u.qty) || 0) * (Number(l.qty) || 1)); }
  }
  return m;
}
export const supplyCostOf = lines => round2(sum((lines || []).filter(l => l.kind === 'service'), l => { const sv = svcById(l.ref); return sum((sv && sv.uses) || [], u => { const it = S.inventory.find(i => i.id === u.id); return (Number(u.qty) || 0) * (Number(l.qty) || 1) * ((it && it.cost) || 0); }); }));
// take (sign 1) or put back (sign -1) what a ticket uses; `before` lines turn it into the difference after a fix
export async function moveStock(lines, sign, note, before = null) {
  const now = usageOf(lines), was = before ? usageOf(before) : new Map(), ids = new Set([...now.keys(), ...was.keys()]);
  for (const id of ids) {
    const q = r3(((now.get(id) || 0) - (was.get(id) || 0)) * sign); if (!q) continue;
    const it = S.inventory.find(i => i.id === id); if (!it) continue;
    await patch('inventory', id, { stock: r3((it.stock || 0) - q), log: [...(it.log || []), { at: Date.now(), delta: -q, note }].slice(-20) });
  }
}
export const usedBy = itemId => (S.info && S.info.services || []).filter(s => (s.uses || []).some(u => u.id === itemId)).map(s => s.name);
// Reports: what each service leaves after its supplies (and the barber's commission)
export function serviceMarginPanel(sales) {
  const by = new Map();
  for (const s of sales) {
    const svcLines = (s.lines || []).filter(l => l.kind === 'service'), svcTotal = sum(svcLines, l => l.price * l.qty) || 1;
    for (const l of svcLines) {
      const x = by.get(l.name) || { n: 0, rev: 0, sup: 0, comm: 0 }; const share = (l.price * l.qty) / svcTotal;
      const sv = svcById(l.ref), sup = s.supplyCost != null ? s.supplyCost * share : sum((sv && sv.uses) || [], u => { const it = S.inventory.find(i => i.id === u.id); return (u.qty || 0) * ((it && it.cost) || 0); }) * l.qty;
      x.n += l.qty; x.rev += l.price * l.qty - (s.discount || 0) * share; x.sup += sup; x.comm += (s.commission || 0) * share; by.set(l.name, x);
    }
  }
  const rows = [...by.entries()].map(([name, x]) => ({ name, ...x, left: x.rev - x.sup - x.comm })).filter(x => x.n).sort((a, b) => b.rev - a.rev).slice(0, 15);
  if (!rows.length) return '';
  const anyUses = (S.info && S.info.services || []).some(s => (s.uses || []).length);
  return `<section class="panel"><div class="panel-h"><h2>What each service leaves</h2><span class="muted small">After supplies and commission</span></div>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Service</th><th class="r">Times</th><th class="r">Sales</th><th class="r">Supplies</th><th class="r">Commission</th><th class="r">Left for the shop</th><th class="r">Per service</th></tr></thead><tbody>
    ${rows.map(x => `<tr><td><b>${esc(x.name)}</b></td><td class="r">${x.n}</td><td class="r">${money(x.rev)}</td><td class="r">${x.sup ? '−' + money(x.sup) : '—'}</td><td class="r">−${money(x.comm)}</td><td class="r"><b>${money(x.left)}</b></td><td class="r">${money(x.left / x.n)}</td></tr>`).join('')}
    </tbody></table></div>${anyUses ? '' : '<p class="muted small" style="margin-top:10px">Set the supplies each service uses (Shop setup → Services → Edit → Supplies it uses) to see the real cost of color, treatments and blades here.</p>'}</section>`;
}
Object.assign(ACT, {
  usesAdd() { const box = document.getElementById('svc-uses'); if (!box) return; const cur = [...box.querySelectorAll('.use-row')].map(r => ({ id: r.querySelector('select').value, qty: r.querySelector('input').value })); box.innerHTML = usesRows([...cur, { id: '', qty: 1 }]); const sel = box.querySelectorAll('select'); if (sel.length) sel[sel.length - 1].focus(); },
  usesDel(el) { const row = el.closest('.use-row'); if (row) row.remove(); },
});
