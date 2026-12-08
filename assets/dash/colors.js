// Dashboard · Colour themes. Each person picks the dashboard's colour on their own device (Appearance in the menu):
// it colours the active menu item, main buttons and page tabs. Light and dark mode each get their own shade, all
// checked for readable contrast (white or dark text on the colour is at least 4.5:1). Status colours (red for
// problems, green for done) and chart colours never change, so they keep their meaning.
import { ACT, CHG, S } from './state.js';
import { effectiveTheme, esc } from '../shared.js';
import { openModal } from './modals.js';
import { render, toast } from './core.js';

// id, name, light colour, dark-mode colour
export const DASH_COLORS = [
  ['classic', 'Classic black', '#0b0b0c', '#f2f2f0'],
  ['red', 'Barber red', '#b3261e', '#ff8a80'],
  ['blue', 'Royal blue', '#1d4ed8', '#8ab0ff'],
  ['green', 'Emerald', '#047857', '#5fd6ac'],
  ['gold', 'Gold', '#8a5a00', '#f5b301'],
  ['violet', 'Violet', '#6d28d9', '#bba3ff'],
];
const KEY = 'rb-dash-color';
export function dashColor() { let v = ''; try { v = localStorage.getItem(KEY) || ''; } catch (_) {} return DASH_COLORS.some(c => c[0] === v) ? v : 'classic'; }
export function applyDashColor(v = dashColor()) { document.documentElement.dataset.dc = v; }
applyDashColor();

export function appearanceModal() {
  const cur = dashColor(), dark = effectiveTheme() === 'dark';
  openModal('Appearance', `<div class="stack">
    <fieldset class="field"><legend>Dashboard colour</legend>
      <div class="dc-grid" role="radiogroup" aria-label="Dashboard colour">${DASH_COLORS.map(([id, name, l, d]) => `<label class="dc-opt"><input type="radio" name="dc" value="${id}" data-change="dashColor" ${id === cur ? 'checked' : ''}><span class="dc-sw" style="--sw:${dark ? d : l}" aria-hidden="true"><i></i></span><span>${esc(name)}</span></label>`).join('')}</div>
      <p class="hint">Only this device changes. Red for problems and green for done stay the same in every colour.</p></fieldset>
    <div class="dc-preview" aria-hidden="true"><span class="dc-p-nav">Payroll</span><span class="btn btn-sm btn-primary">Mark paid</span><span class="dc-p-tab">Payslips</span></div>
    <div class="row"><span class="small muted">Light or dark:</span><button type="button" class="btn btn-sm" data-act="theme">${dark ? 'Use light mode' : 'Use dark mode'}</button></div>
    <div class="modal-f"><button type="button" class="btn btn-primary" data-act="closeModal">Done</button></div></div>`);
}
Object.assign(ACT, { appearance() { appearanceModal(); } });
Object.assign(CHG, { dashColor(el) { setDashColor(el.value); } });
export function setDashColor(v) {
  if (!DASH_COLORS.some(c => c[0] === v)) return;
  try { localStorage.setItem(KEY, v); } catch (_) {}
  applyDashColor(v); render(); toast(`Colour: ${DASH_COLORS.find(c => c[0] === v)[1]}`);
}
void S;
