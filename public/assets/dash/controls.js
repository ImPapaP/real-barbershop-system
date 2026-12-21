// Dashboard · small shared controls
// pctField: a slider with a number box beside it (drag or type; both stay in step). The number box keeps the form `name`.
// dayPick: Mon–Sun toggle buttons (checkboxes underneath, so FormData.getAll(name) gives 0–6, Sunday = 0),
//   with quick picks (Every day, Mon–Sat, Weekends, Clear) and an optional strip of the next 14 days.
import { DAYS, esc } from '../shared.js';
import { addDays, fmtDate, parseYmd, today } from './core.js';

export function pctField(label, id, name, value, { min = 0, max = 100, step = 1, unit = '%', hint = '', placeholder = '' } = {}) {
  const v = value === '' || value == null ? '' : Number(value), r = v === '' ? min : Math.min(max, Math.max(min, v));
  return `<div class="field pct-field"><label for="${esc(id)}">${esc(label)}</label>
    <div class="pct-row"><input type="range" min="${min}" max="${max}" step="${step}" value="${r}" data-pair="${esc(id)}" aria-label="${esc(label)} slider" ${v === '' ? 'data-empty="1"' : ''}>
      <span class="pct-num"><input id="${esc(id)}" name="${esc(name)}" type="number" inputmode="decimal" min="${min}" max="${max}" step="${step}" value="${v === '' ? '' : v}" placeholder="${esc(placeholder)}"><i aria-hidden="true">${esc(unit)}</i></span></div>
    ${hint ? `<p class="hint">${hint}</p>` : ''}</div>`;
}
// keep slider and number box together
document.addEventListener('input', e => {
  const t = e.target; if (!t || !t.matches) return;
  if (t.matches('input[type=range][data-pair]')) { const n = document.getElementById(t.dataset.pair); if (n) { n.value = t.value; n.dispatchEvent(new Event('input', { bubbles: true })); } t.removeAttribute('data-empty'); return; }
  if (t.matches('.pct-num input')) { const rg = t.closest('.pct-row') && t.closest('.pct-row').querySelector('input[type=range]'); if (rg && t.value !== '') { rg.value = t.value; rg.removeAttribute('data-empty'); } }
});

const ORDER = [1, 2, 3, 4, 5, 6, 0]; // Mon first
const PRESETS = { all: [0, 1, 2, 3, 4, 5, 6], work: [1, 2, 3, 4, 5, 6], wknd: [6, 0], none: [] };
export function dayPick(name, days = [], { legend = 'Days', hint = '', strip = false, single = false } = {}) {
  const set = new Set((days || []).map(Number)), type = single ? 'radio' : 'checkbox';
  return `<fieldset class="daypick" data-daypick="${esc(name)}"><legend>${esc(legend)}</legend>
    <div class="dp-days" role="group">${ORDER.map(i => `<label class="dp-day"><input type="${type}" name="${esc(name)}" value="${i}" ${set.has(i) ? 'checked' : ''}><span>${DAYS[i]}</span></label>`).join('')}</div>
    ${single ? '' : `<div class="dp-quick">${[['all', 'Every day'], ['work', 'Mon–Sat'], ['wknd', 'Weekends'], ['none', 'Clear']].map(([k, l]) => `<button type="button" class="link-btn" data-dp="${k}">${l}</button>`).join('')}</div>`}
    ${strip ? '<div class="dp-strip" aria-label="Next 14 days"></div>' : ''}
    ${hint ? `<p class="hint">${hint}</p>` : ''}</fieldset>`;
}
export const pickedDays = (fd, name) => fd.getAll(name).map(Number).filter(n => n >= 0 && n <= 6);
// the next 14 days, with the picked ones marked
export function drawStrip(fs) {
  const s = fs && fs.querySelector('.dp-strip'); if (!s) return;
  const on = new Set([...fs.querySelectorAll('.dp-days input:checked')].map(x => +x.value));
  const start = fs.dataset.from && fs.dataset.from > today() ? fs.dataset.from : today();
  s.innerHTML = Array.from({ length: 14 }, (_, i) => { const d = addDays(start, i), w = parseYmd(d).getDay();
    return `<span class="dp-cell${on.has(w) ? ' on' : ''}${w === 0 ? ' sun' : ''}" title="${esc(fmtDate(d))}"><small>${DAYS[w].slice(0, 2)}</small><b>${parseYmd(d).getDate()}</b></span>`; }).join('');
}
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('[data-dp]'); if (!b) return;
  const fs = b.closest('.daypick'), want = new Set(PRESETS[b.dataset.dp] || []);
  fs.querySelectorAll('.dp-days input').forEach(i => { i.checked = want.has(+i.value); });
  fs.querySelector('.dp-days input').dispatchEvent(new Event('change', { bubbles: true })); drawStrip(fs);
});
document.addEventListener('change', e => { const fs = e.target.closest && e.target.closest('.daypick'); if (fs) drawStrip(fs); });
// draw strips when a window opens
new MutationObserver(() => document.querySelectorAll('.daypick .dp-strip:empty').forEach(s => drawStrip(s.closest('.daypick')))).observe(document.documentElement, { childList: true, subtree: true });
// show the weekday pickers only when they apply (Staff → Edit)
document.addEventListener('change', e => {
  const t = e.target; if (!t || !t.name) return; const f = t.closest('form'); if (!f) return;
  if (t.name === 'paySched') { const w = f.querySelector('.pay-weekday'); if (w) w.hidden = t.value !== 'weekly'; }
  if (t.name === 'govCollect') { const w = f.querySelector('.gov-days'); if (w) w.hidden = t.value !== 'payout'; }
});
