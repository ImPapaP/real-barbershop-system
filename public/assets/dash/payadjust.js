// Dashboard · Owner-set payroll amounts: change a payslip's lines (holiday pay, overtime, SSS, PhilHealth,
// Pag-IBIG, tax, extra pay or deductions), set the 13th month by hand, and set the shop's holiday pay rates.
// slipAdjust/{cutoff}_{staffId} and slipAdjust/13_{year}_{staffId}; rates in info.policy.payRates.
import { ACT, FORM, S } from './state.js';
import { armed, del, info, num, pol, put, round2, staffById, toast } from './core.js';
import { closeModal, modalErr } from './modals.js';
import { logAct, meName } from './access.js';
import { saveInfo } from './forms.js';
import { PAY_RATES } from './calc.js';
import { adj13Modal, adjustModal, cutoffLabel, extrasRows, lockOf, slipFor } from './payroll.js';

const cash = v => { const s = String(v ?? '').replace(/[₱,\s]/g, ''); if (s === '') return null; const n = Number(s); return isFinite(n) && n >= 0 ? round2(n) : NaN; };
const readExtras = f => {
  const fd = new FormData(f), L = fd.getAll('exLabel'), K = fd.getAll('exKind'), A = fd.getAll('exAmount'), T = new Set(fd.getAll('exTax').map(String));
  return L.map((l, i) => ({ label: String(l).trim().slice(0, 60), kind: K[i] === 'deduct' ? 'deduct' : 'earn', amount: cash(A[i]), taxable: T.has(String(i)) }));
};
const canChange = (c, id) => { if (lockOf(c)) { toast(`Payroll for ${cutoffLabel(c)} is locked. Unlock it first.`, 'bad'); return false; } if (slipFor(c, id)) { toast('This payslip is already paid. Undo the payment first.', 'bad'); return false; } return true; };
const keepRows = () => [...document.querySelectorAll('#aj-extras .aj-row')].map(r => ({ label: r.querySelector('[name=exLabel]').value, kind: r.querySelector('[name=exKind]').value, amount: r.querySelector('[name=exAmount]').value, taxable: r.querySelector('[name=exTax]').checked }));

Object.assign(ACT, {
  slipAdjust(el) { const b = staffById(el.dataset.id), c = el.dataset.c || S.cutoff; if (b && canChange(c, b.id)) adjustModal(b, c); },
  ajAdd() { const box = document.getElementById('aj-extras'); if (!box) return; box.innerHTML = extrasRows([...keepRows(), { kind: 'earn' }]); const l = box.querySelectorAll('[name=exLabel]'); l[l.length - 1]?.focus(); },
  ajDel(el) { const row = el.closest('.aj-row'), box = document.getElementById('aj-extras'); if (!row || !box) return; row.remove(); box.innerHTML = extrasRows(keepRows()); },
  async ajClear(el) { if (!armed(el)) return; const f = el.closest('form'); if (!f) return; const id = `${f.dataset.c}_${f.dataset.id}`; if (await del('slipAdjust', id)) { logAct('money', `Put ${staffById(f.dataset.id)?.name || 'a'} payslip for ${cutoffLabel(f.dataset.c)} back to the worked-out amounts`); closeModal(); toast('Back to the worked-out amounts'); } },
  edit13(el) { const b = staffById(el.dataset.id); if (!b) return; if (S.payouts.find(x => x.bonus13 === `${el.dataset.y}_${b.id}`)) { toast('Already paid. Undo the payment first.', 'bad'); return; } adj13Modal(b, el.dataset.y); },
  async a13Clear(el) { if (!armed(el)) return; const f = el.closest('form'); if (f && await del('slipAdjust', `13_${f.dataset.y}_${f.dataset.id}`)) { logAct('money', `Put ${staffById(f.dataset.id)?.name}'s ${f.dataset.y} 13th month back to the worked-out amount`); closeModal(); toast('Back to the worked-out amount'); } },
  async ratesReset(el) { if (!armed(el)) return; if (await saveInfo({ policy: { ...(info().policy || {}), payRates: null } })) { logAct('money', 'Set holiday and overtime pay back to the DOLE rates'); toast('Back to the DOLE rates'); } },
});

Object.assign(FORM, {
  async slipAdjust(f) {
    const b = staffById(f.dataset.id), c = f.dataset.c; if (!b || !canChange(c, b.id)) return;
    const fd = new FormData(f), rec = { at: Date.now(), by: meName() }, bad = [];
    const hol = {}; for (const [k, v] of fd.entries()) if (k.startsWith('hol_')) { const n = cash(v); if (Number.isNaN(n)) bad.push('a holiday amount'); else if (n != null) hol[k.slice(4)] = n; }
    if (Object.keys(hol).length) rec.hol = hol;
    for (const k of ['ot', 'wtax']) { if (!fd.has(k)) continue; const n = cash(fd.get(k)); if (Number.isNaN(n)) bad.push(k === 'ot' ? 'overtime' : 'tax'); else if (n != null) rec[k] = n; }
    const gov = {}; for (const k of ['sss', 'ph', 'hdmf']) { if (!fd.has(k)) continue; const n = cash(fd.get(k)); if (Number.isNaN(n)) bad.push(k.toUpperCase()); else if (n != null) gov[k] = n; }
    if (Object.keys(gov).length) rec.gov = gov;
    const ex = readExtras(f).filter(x => x.label || x.amount);
    if (ex.some(x => !x.label)) return modalErr(f, 'Say what each extra line is for.');
    if (ex.some(x => !(x.amount > 0))) return modalErr(f, 'Enter an amount for each extra line.');
    if (ex.length) rec.extras = ex.slice(0, 12);
    if (bad.length) return modalErr(f, `Check ${bad.join(', ')}: use numbers only.`);
    const note = String(fd.get('note') || '').trim().slice(0, 140); if (note) rec.note = note;
    if (Object.keys(rec).length === 2) { if (await del('slipAdjust', `${c}_${b.id}`)) { closeModal(); toast('Nothing changed: using the worked-out amounts'); } return; }
    if (await put('slipAdjust', `${c}_${b.id}`, { ...rec, staffId: b.id, cutoff: c })) {
      const parts = [rec.hol && 'holiday pay', rec.ot != null && 'overtime', rec.gov && 'contributions', rec.wtax != null && 'tax', ex.length && `${ex.length} extra line${ex.length > 1 ? 's' : ''}`].filter(Boolean);
      logAct('money', `Changed ${b.name}'s payslip for ${cutoffLabel(c)}: ${parts.join(', ')}${note ? ` · ${note}` : ''}`); closeModal(); toast('Amounts saved');
    }
  },
  async adj13(f) {
    const b = staffById(f.dataset.id), y = f.dataset.y; if (!b) return;
    const fd = new FormData(f), n = cash(fd.get('amount')), note = String(fd.get('note') || '').trim().slice(0, 120);
    if (Number.isNaN(n)) return modalErr(f, 'Use numbers only for the amount.');
    if (n == null) { if (await del('slipAdjust', `13_${y}_${b.id}`)) { closeModal(); toast('Using the worked-out amount'); } return; }
    if (await put('slipAdjust', `13_${y}_${b.id}`, { amount: n, note, staffId: b.id, year: y, at: Date.now(), by: meName() })) { logAct('money', `Set ${b.name}'s ${y} 13th month to ₱${n.toLocaleString('en-PH')}${note ? ` · ${note}` : ''}`); closeModal(); toast('13th month saved'); }
  },
  async payRates(f) {
    const fd = new FormData(f), r = {};
    for (const k of Object.keys(PAY_RATES)) { const v = num(fd.get(k)); if (!(v >= 0 && v <= 500)) { toast('Rates must be between 0 and 500%.', 'bad'); return; } r[k] = v; }
    const low = Object.keys(PAY_RATES).filter(k => r[k] < PAY_RATES[k]);
    if (await saveInfo({ policy: { ...(info().policy || {}), payRates: r } })) { logAct('money', `Changed holiday and overtime pay rates (regular ${r.regWorked}%/${r.regOff}%, special ${r.spWorked}%/${r.spOff}%, OT ${r.ot}%)`); toast(low.length ? 'Saved. Some rates are below the DOLE minimum, so check with DOLE first.' : 'Rates saved', low.length ? 'warn' : 'ok'); }
  },
});
void pol;
