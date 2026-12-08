// Dashboard · Import from Excel (Shop setup): services, products and clients from a filled-in template (.xlsx or .csv).
// Download a template, fill it in (or paste from an old list), upload it, check the preview, then import.
// Rows match what's already there by name (clients by mobile number first), so importing twice updates instead of duplicating.
import { esc, phoneKey } from '../shared.js';
import { buildXlsx, readCsv, readXlsx } from '../xlsx.js';
import { ACT, S } from './state.js';
import { info, money, newId, normPhone, num, patch, put, round2, services, toast } from './core.js';
import { closeModal, openModal } from './modals.js';
import { saveInfo } from './forms.js';
import { logAct } from './access.js';
import { saveBlob } from './money.js';

const KINDS = {
  services: { label: 'Services & prices', cols: ['Name', 'For (Him, Her, Nails or Braids)', 'Category', 'Minutes', 'Price', 'Description'],
    example: [['Kids Haircut', 'Him', 'Regular', 45, 180, 'For kids 12 and under'], ['Hair Rebond', 'Her', 'Hair treatments', 180, 2500, 'Price depends on length']] },
  products: { label: 'Products & supplies', cols: ['Name', 'Type (Retail or Supply)', 'Unit', 'In stock', 'Reorder at', 'Cost each', 'Selling price', 'Supplier'],
    example: [['Matte Clay 100g', 'Retail', 'jars', 10, 3, 180, 350, 'Barber Supply PH'], ['Alcohol 1L', 'Supply', 'bottles', 4, 2, 95, '', '']] },
  clients: { label: 'Clients', cols: ['Name', 'Mobile', 'Email', 'Birthday (MM-DD)', 'Notes'],
    example: [['Juan Dela Cruz', '0917 123 4567', 'juan@email.com', '03-15', 'Low fade, no. 2 on the sides'], ['Maria Santos', '0918 765 4321', '', '', '']] },
};
const GROUPS = { him: 'him', men: 'him', male: 'him', her: 'her', women: 'her', female: 'her', ladies: 'her', nails: 'nails', nail: 'nails', braids: 'braids', braid: 'braids' };

export function importPanel() {
  return `<section class="panel"><div class="panel-h"><h2>Import from Excel</h2></div>
    <p class="muted small">Moving from a notebook, another app or a spreadsheet? Download a template, fill it in, then upload it here. Existing items with the same name (clients with the same mobile number) are updated, not doubled.</p>
    <div class="imp-grid">${Object.entries(KINDS).map(([k, K]) => `<div class="imp-card"><b>${esc(K.label)}</b><div class="row"><button type="button" class="btn btn-sm btn-ghost" data-act="impTemplate" data-k="${k}">Download template</button><label class="btn btn-sm upload">Upload filled file<input type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" data-import="${k}" hidden></label></div></div>`).join('')}</div>
    <p class="muted small" style="margin-top:8px">Works with .xlsx (Excel, Google Sheets → Download → Microsoft Excel) and .csv files. Only the first sheet is read; the first row must be the column names.</p></section>`;
}
// header row → which template column each file column is (tolerant of order, case and extra words)
function mapCols(head, kind) {
  const want = KINDS[kind].cols.map(c => c.toLowerCase().replace(/\s*\(.*\)/, '').trim()), idx = {};
  head.forEach((h, i) => { const x = String(h || '').toLowerCase().replace(/\s*\(.*\)/, '').trim(); const k = want.findIndex(w => x === w || (x && (x.startsWith(w) || w.startsWith(x)))); if (k >= 0 && idx[k] == null) idx[k] = i; });
  return idx;
}
// rows → { items, errors } in the shape each kind is saved in
export function parseRows(rows, kind) {
  const head = rows[0] || [], map = mapCols(head, kind), get = (r, k) => map[k] == null ? '' : String(r[map[k]] ?? '').trim();
  if (map[0] == null) return { items: [], bad: [{ row: 1, why: 'The first row must have the column names, starting with “Name”.' }] };
  const items = [], bad = [];
  rows.slice(1).forEach((r, i) => {
    const n = i + 2, name = get(r, 0); if (!name && !(r || []).some(x => String(x || '').trim())) return;
    if (!name) return bad.push({ row: n, why: 'No name' });
    if (kind === 'services') {
      const price = num(get(r, 4)), mins = parseInt(get(r, 3), 10), g = GROUPS[get(r, 1).toLowerCase()] || 'him';
      if (!(price >= 0) || get(r, 4) === '') return bad.push({ row: n, name, why: 'No price' });
      items.push({ name, group: g, cat: get(r, 2) || 'Services', mins: Number.isFinite(mins) && mins >= 0 ? mins : 60, price: round2(price), desc: get(r, 5) });
    } else if (kind === 'products') {
      const t = /supp/i.test(get(r, 1)) ? 'Supply' : 'Retail', stock = parseInt(get(r, 3), 10), reorder = parseInt(get(r, 4), 10);
      items.push({ name, cat: t, unit: get(r, 2) || 'pcs', stock: Number.isFinite(stock) ? stock : 0, reorder: Number.isFinite(reorder) ? Math.max(0, reorder) : 3, cost: round2(num(get(r, 5))), price: round2(num(get(r, 6))), supplier: get(r, 7) });
    } else {
      const phone = get(r, 1), email = get(r, 2), bd = get(r, 3).replace(/\//g, '-');
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return bad.push({ row: n, name, why: 'Email looks wrong' });
      const m = /^(\d{1,2})-(\d{1,2})$/.exec(bd), birthday = m && +m[1] >= 1 && +m[1] <= 12 && +m[2] >= 1 && +m[2] <= 31 ? `${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : '';
      if (bd && !birthday) return bad.push({ row: n, name, why: 'Birthday should look like 03-15' });
      items.push({ name, phone, email, birthday, notes: get(r, 4) });
    }
  });
  return { items, bad };
}
const lc = s => String(s || '').trim().toLowerCase();
function matchOf(kind, x) {
  if (kind === 'services') return services().find(s => lc(s.name) === lc(x.name));
  if (kind === 'products') return S.inventory.find(i => lc(i.name) === lc(x.name));
  const p = normPhone(x.phone); return (p.length >= 7 && S.customers.find(c => normPhone(c.phone) === p)) || S.customers.find(c => lc(c.name) === lc(x.name));
}
function preview(kind, res, fileName) {
  S.imp = { kind, items: res.items };
  const K = KINDS[kind], nNew = res.items.filter(x => !matchOf(kind, x)).length, nUpd = res.items.length - nNew;
  const cell = x => kind === 'services' ? [x.name, x.group, x.cat, `${x.mins} min`, money(x.price)] : kind === 'products' ? [x.name, x.cat, `${x.stock} ${x.unit}`, x.reorder, money(x.cost), x.cat === 'Retail' ? money(x.price) : '—'] : [x.name, x.phone, x.email, x.birthday];
  const heads = kind === 'services' ? ['Name', 'For', 'Category', 'Time', 'Price'] : kind === 'products' ? ['Name', 'Type', 'In stock', 'Reorder at', 'Cost', 'Price'] : ['Name', 'Mobile', 'Email', 'Birthday'];
  openModal(`Import ${K.label.toLowerCase()}`, `<div class="stack"><p><b>${esc(fileName)}</b>: ${res.items.length} row${res.items.length === 1 ? '' : 's'} ready · <b>${nNew}</b> new · <b>${nUpd}</b> will update what’s there${res.bad.length ? ` · <span class="down">${res.bad.length} skipped</span>` : ''}</p>
    ${res.bad.length ? `<details open><summary class="small">Rows that will be skipped</summary><ul class="small">${res.bad.slice(0, 30).map(b => `<li>Row ${b.row}${b.name ? ` (${esc(b.name)})` : ''}: ${esc(b.why)}</li>`).join('')}</ul></details>` : ''}
    ${res.items.length ? `<div class="tbl-wrap imp-prev"><table class="tbl"><thead><tr><th></th>${heads.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${res.items.slice(0, 200).map(x => `<tr><td>${matchOf(kind, x) ? '<span class="chip chip-info">Update</span>' : '<span class="chip chip-good">New</span>'}</td>${cell(x).map(v => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>${res.items.length > 200 ? `<p class="muted small">Showing the first 200 of ${res.items.length}.</p>` : ''}` : '<p class="empty">Nothing to import. Check that the file uses the template’s columns.</p>'}
    <div class="modal-f"><button type="button" class="btn btn-ghost" data-act="closeModal">Cancel</button>${res.items.length ? `<button type="button" class="btn btn-primary" data-act="impRun">Import ${res.items.length} row${res.items.length === 1 ? '' : 's'}</button>` : ''}</div></div>`, true);
}
export async function handleImport(input) {
  const f = input.files && input.files[0], kind = input.dataset.import; input.value = ''; if (!f || !KINDS[kind]) return;
  if (f.size > 5e6) { toast('That file is too big (over 5 MB).', 'bad'); return; }
  try { const rows = /\.csv$/i.test(f.name) || f.type === 'text/csv' ? readCsv(await f.text()) : await readXlsx(await f.arrayBuffer()); preview(kind, parseRows(rows, kind), f.name); }
  catch (e) { console.error(e); toast(e.message || 'Couldn’t read that file. Save it as .xlsx or .csv and try again.', 'bad'); }
}
document.addEventListener('change', e => { if (e.target.matches && e.target.matches('input[data-import]')) handleImport(e.target); });

Object.assign(ACT, {
  impTemplate(el) {
    const k = el.dataset.k, K = KINDS[k]; if (!K) return;
    const notes = { services: 'For: Him, Her, Nails or Braids. Minutes: how long the chair is blocked (0 for an add-on done in the same visit). Price in pesos, numbers only.', products: 'Type: Retail (sold to clients) or Supply (used in the shop). Supplier: the name of a supplier you added in Inventory → Suppliers (optional).', clients: 'Mobile: 11 digits like 0917 123 4567. Birthday: month-day like 03-15 (optional; it’s for the birthday promo).' }[k];
    const rows = [K.cols.map(c => ({ v: c, s: 'head' })), ...K.example];
    saveBlob(buildXlsx([{ name: K.label.replace('&', 'and'), cols: K.cols.map(c => Math.max(12, Math.min(34, c.length + 4))), rows, freeze: 'A2' }, { name: 'How to fill it in', cols: [100], rows: [[{ v: `${info().shop.name}: ${K.label} template`, s: 'title' }], [notes], ['Replace the two sample rows with your own. Keep the first row (the column names).'], ['Save as .xlsx (or .csv) and upload it in Shop setup → Import from Excel.']] }], { title: `${K.label} template`, author: info().shop.name }), `template-${k}.xlsx`);
  },
  async impRun(el) {
    const I = S.imp; if (!I || !I.items.length) return; el.disabled = true; el.textContent = 'Importing…'; let n = 0;
    try {
      if (I.kind === 'services') {
        const list = services().map(s => ({ ...s }));
        for (const x of I.items) { const k = list.findIndex(s => lc(s.name) === lc(x.name)); if (k >= 0) list[k] = { ...list[k], ...x, desc: x.desc || list[k].desc || '' }; else list.push({ id: newId(), ...x, active: true }); n++; }
        if (!await saveInfo({ services: list })) n = 0;
      } else if (I.kind === 'products') {
        for (const x of I.items) { const { supplier, ...data } = x, sup = supplier ? (S.suppliers || []).find(s => lc(s.name) === lc(supplier)) : null, m = matchOf('products', x), rec = { ...data, ...(sup ? { supplierId: sup.id } : {}) };
          if (m ? await patch('inventory', m.id, rec) : await put('inventory', newId(), { ...rec, log: [{ at: Date.now(), delta: rec.stock, note: 'Imported' }] })) n++; }
      } else {
        for (const x of I.items) { const m = matchOf('clients', x), rec = { name: x.name, phone: x.phone, phoneKey: phoneKey(x.phone), ...(x.email ? { email: x.email } : {}), ...(x.birthday ? { birthday: x.birthday } : {}), ...(x.notes ? { notes: x.notes } : {}) };
          if (m ? await patch('customers', m.id, rec) : await put('customers', newId(), { email: '', notes: '', ...rec, createdAt: Date.now(), imported: true })) n++; }
      }
      logAct(I.kind === 'clients' ? 'client' : I.kind === 'services' ? 'price' : 'stock', `Imported ${n} ${KINDS[I.kind].label.toLowerCase()} from Excel`);
      closeModal(); toast(`${n} imported`);
    } catch (e) { console.error(e); toast('The import stopped partway. Check the list and try again.', 'bad'); el.disabled = false; }
    S.imp = null;
  },
});
