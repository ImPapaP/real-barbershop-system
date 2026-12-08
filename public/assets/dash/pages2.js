// Dashboard · Page parts added when the pages were reorganized:
//  - Staff → Team: one searchable table of everyone (role, days, today's status, pay plan, sign-in); a row opens the
//    person in a side panel.
//  - Schedule → Calendar: one column per barber working that day and the hours down the side, like MERS. Each visit
//    sits at its time, as tall as it takes; tap it to open. A line marks the time now.
//  - Tabs inside a pop-up (client profile): <div class="mtabs"> buttons switch <div data-mpane> sections in place.
import { DAYS, ACCESS, esc, fmtTime, shiftOf } from '../shared.js';
import { APPT, S } from './state.js';
import { activeStaff, addDays, apptsOn, av, chip, field, fmtDate, info, leaveOn, nowHM, opt, payRule, plannedMins, roleName, serviceStaff, staffAll, staffName, svcNames, today } from './core.js';
import { clockOf } from './staffapp.js';
import { ROLES } from '../shared.js';

// ---------- Staff → Team ----------
const dayRange = days => {
  const d = [...(days || [])].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  if (!d.length) return 'No set days'; if (d.length === 7) return 'Every day';
  const idx = d.map(x => (x + 6) % 7), run = idx.every((v, i) => !i || v === idx[i - 1] + 1);
  return run && d.length > 2 ? `${DAYS[d[0]]}–${DAYS[d[d.length - 1]]}` : d.map(x => DAYS[x]).join(', ');
};
function todayStatus(b) {
  const t = today();
  if (b.active === false) return { kind: 'mute', icon: '–', label: 'Former' };
  if (leaveOn(b, t)) return { kind: 'mute', icon: '☾', label: 'On leave' };
  const tc = clockOf(b, t); if (tc) return tc.outHM ? { kind: 'mute', icon: '⏏', label: 'Went home' } : { kind: 'good', icon: '●', label: 'In' };
  return shiftOf(b, t, info()) ? { kind: 'warn', icon: '!', label: 'Not in yet' } : { kind: 'mute', icon: '–', label: 'Day off' };
}
export function teamPanel() {
  const q = (S.teamQ || '').trim().toLowerCase(), role = S.teamRole || '';
  const all = staffAll().filter(b => S.showArchived || b.active !== false).sort((a, b) => (a.chair || 99) - (b.chair || 99) || a.name.localeCompare(b.name));
  const list = all.filter(b => (!role || (b.role || 'barber') === role) && (!q || `${b.name} ${b.title || ''} ${b.phone || ''} ${(b.login && b.login.email) || ''}`.toLowerCase().includes(q)));
  const roles = [...new Set(all.map(b => b.role || 'barber'))];
  return `<section class="panel"><div class="panel-h"><h2>Team members</h2><span class="muted small">${all.filter(b => b.active !== false).length} active</span></div>
    <div class="filters"><input type="search" id="tm-q" data-bind="teamQ" data-live value="${esc(S.teamQ || '')}" placeholder="Search name, title, phone or email" aria-label="Search staff">
      <label class="sr" for="tm-role">Role</label><select id="tm-role" data-bind="teamRole" data-live style="width:auto">${opt('', 'All roles', !role)}${roles.map(r => opt(r, ROLES[r] || r, r === role)).join('')}</select>
      <label class="row small"><input type="checkbox" data-bind="showArchived" data-live ${S.showArchived ? 'checked' : ''}> Show former staff</label></div>
    ${list.length ? `<div class="tbl-wrap"><table class="tbl team-tbl"><caption class="sr">Team members</caption><thead><tr><th>Name</th><th>Role</th><th>Works</th><th>Today</th><th>How they’re paid</th><th>Dashboard sign-in</th><th></th></tr></thead><tbody>
      ${list.map(b => `<tr class="click" data-act="editStaff" data-id="${esc(b.id)}" tabindex="0"><td><div class="row" style="flex-wrap:nowrap;gap:10px">${av(b)}<div><b>${esc(b.name)}</b><div class="muted small">${esc(b.title || roleName(b))}${b.chair ? ` · Chair ${esc(b.chair)}` : ''}</div></div></div></td>
        <td class="small">${esc(roleName(b))}</td><td class="small">${esc(b.shifts && Object.keys(b.shifts).length ? `${Object.keys(b.shifts).length} days, own hours` : dayRange(b.days))}</td><td>${chip(todayStatus(b))}</td>
        <td class="small pay-rule">${esc(payRule(b))}</td><td class="small">${b.login ? `${esc(b.login.email)}<div class="muted">${esc((ACCESS[b.login.role] || '').replace(/ \(.*\)$/, ''))}</div>` : '<span class="muted">None</span>'}</td>
        <td><div class="acts"><button class="btn btn-sm btn-ghost" data-act="editStaff" data-id="${esc(b.id)}">Edit</button></div></td></tr>`).join('')}</tbody></table></div>`
      : `<p class="empty">${q || role ? 'No one matches.' : 'No staff yet. Use “+ Staff member”.'}</p>`}</section>`;
}

// ---------- Schedule → Calendar ----------
const toMin = hm => { const [h, m] = String(hm || '0:0').split(':').map(Number); return h * 60 + (m || 0); };
const LIVE = a => !['expired', 'cancelled'].includes(a.status) || S.calShowCancelled;
export function calendarPanel(d) {
  const h = (info().hours || []).find(x => x.d === new Date(d + 'T00:00:00').getDay()) || { open: '09:00', close: '20:00' };
  const ap = apptsOn(d).filter(LIVE);
  let start = toMin(h.open || '09:00'), end = toMin(h.close || '20:00');
  ap.forEach(a => { if (!a.time) return; const s = toMin(a.time); start = Math.min(start, s); end = Math.max(end, s + plannedMins(a)); });
  start = Math.floor(start / 60) * 60; end = Math.ceil(end / 60) * 60;
  const staff = serviceStaff().filter(b => shiftOf(b, d, info()) || ap.some(a => a.barberId === b.id)).sort((a, b) => (a.chair || 99) - (b.chair || 99));
  const cols = [...staff.map(b => ({ b, id: b.id })), ...(ap.some(a => !a.barberId) ? [{ b: null, id: '' }] : [])];
  const PX = 1.4, H = (end - start) * PX, hours = []; for (let m = start; m <= end; m += 60) hours.push(m);
  const now = d === today() ? toMin(nowHM()) : -1;
  const cell = c => {
    const sh = c.b && shiftOf(c.b, d, info()), off = c.b && (!sh || leaveOn(c.b, d));
    const shade = sh && !off ? `<i class="cal-off" style="top:0;height:${Math.max(0, (toMin(sh.start) - start) * PX)}px"></i><i class="cal-off" style="top:${(toMin(sh.end) - start) * PX}px;bottom:0"></i>` : off ? '<i class="cal-off" style="top:0;bottom:0"></i>' : '';
    const items = ap.filter(a => (a.barberId || '') === c.id && a.time).sort((x, y) => x.time.localeCompare(y.time)).map(a => {
      const top = (toMin(a.time) - start) * PX, ht = Math.max(26, plannedMins(a) * PX - 3), st = APPT[a.status] || {};
      return `<button type="button" class="cal-ev st-${esc(a.status)}" style="top:${top}px;height:${ht}px" data-act="editAppt" data-id="${esc(a.id)}" aria-label="${esc(`${fmtTime(a.time)} ${a.name || 'Walk-in'}, ${svcNames(a.serviceIds, a.options)}, ${st.label || a.status}`)}"><b>${esc(fmtTime(a.time))} ${esc(a.name || 'Walk-in')}</b><span>${esc(svcNames(a.serviceIds, a.options))}</span><span class="cal-st">${esc(st.label || a.status)}${a.source === 'online' ? ' · online' : a.source === 'walk-in' ? ' · walk-in' : ''}</span></button>`;
    }).join('');
    return `<div class="cal-col" role="group" aria-label="${esc(c.b ? c.b.name : 'No barber yet')}"><div class="cal-body" style="height:${H}px">${shade}${hours.map(m => `<i class="cal-line" style="top:${(m - start) * PX}px"></i>`).join('')}${items}</div></div>`;
  };
  return `<section class="panel cal-panel"><div class="panel-h"><h2>Calendar</h2><div class="row">
      <button class="btn btn-sm" data-act="dayShift" data-n="-1" aria-label="Previous day">‹</button><b class="cal-date">${d === today() ? 'Today' : esc(fmtDate(d, true))}</b><button class="btn btn-sm" data-act="dayShift" data-n="1" aria-label="Next day">›</button>
      ${d === today() ? '' : '<button class="btn btn-sm btn-ghost" data-act="dayToday">Today</button>'}<label class="row small"><input type="checkbox" data-bind="calShowCancelled" data-live ${S.calShowCancelled ? 'checked' : ''}> Show cancelled</label></div></div>
    ${cols.length ? `<div class="cal-wrap"><div class="cal" style="--cols:${cols.length}">
      <div class="cal-head"><span></span>${cols.map(c => `<div class="cal-h">${c.b ? `${av(c.b)}<span><b>${esc(c.b.name)}</b><small>${(() => { const sh = shiftOf(c.b, d, info()); return leaveOn(c.b, d) ? 'On leave' : sh ? `${fmtTime(sh.start)}–${fmtTime(sh.end)}` : 'Day off'; })()} · ${(n => `${n} visit${n === 1 ? '' : 's'}`)(ap.filter(a => a.barberId === c.b.id).length)}</small></span>` : '<span><b>No barber yet</b><small>Assign in the booking</small></span>'}</div>`).join('')}</div>
      <div class="cal-grid"><div class="cal-times" style="height:${H}px">${hours.map(m => `<span style="top:${(m - start) * PX}px">${fmtTime(`${String(Math.floor(m / 60)).padStart(2, '0')}:00`)}</span>`).join('')}</div>
        ${cols.map(cell).join('')}${now >= start && now <= end ? `<i class="cal-now" style="top:${(now - start) * PX}px" aria-hidden="true"></i>` : ''}</div></div></div>
      <p class="muted small">Grey = outside their hours or on leave. Tap a visit to open it. ${ap.length} visit${ap.length === 1 ? '' : 's'} on this day.</p>`
      : '<p class="empty">No barbers working and nothing booked on this day.</p>'}</section>`;
}

// ---------- tabs inside a pop-up ----------
export const mtabs = (tabs, cur) => `<div class="mtabs" role="tablist">${tabs.map(([k, l, n]) => `<button type="button" role="tab" class="mtab" data-mtab="${esc(k)}" aria-selected="${k === cur}" id="mt-${esc(k)}" aria-controls="mp-${esc(k)}">${esc(l)}${n ? ` <span class="muted">${n}</span>` : ''}</button>`).join('')}</div>`;
export const mpane = (k, cur, html) => `<div data-mpane="${esc(k)}" id="mp-${esc(k)}" role="tabpanel" aria-labelledby="mt-${esc(k)}"${k === cur ? '' : ' hidden'}>${html}</div>`;
document.addEventListener('click', e => {
  const t = e.target.closest && e.target.closest('[data-mtab]'); if (!t) return;
  const box = t.closest('.modal, .panel') || document, k = t.dataset.mtab;
  box.querySelectorAll('[data-mtab]').forEach(b => b.setAttribute('aria-selected', String(b === t)));
  box.querySelectorAll('[data-mpane]').forEach(p => { p.hidden = p.dataset.mpane !== k; });
  S.mtabMem = k;
});
document.addEventListener('keydown', e => {
  const t = e.target; if (!t.matches || !t.matches('[data-mtab]') || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  const all = [...t.parentElement.querySelectorAll('[data-mtab]')], i = all.indexOf(t), n = all[(i + (e.key === 'ArrowRight' ? 1 : -1) + all.length) % all.length];
  n.focus(); n.click(); e.preventDefault();
});

// ---------- small actions for the reorganized pages ----------
import { ACT } from './state.js';
import { render } from './core.js';
import { buildXlsx } from '../xlsx.js';
import { saveBlob } from './money.js';
import { ACT_KINDS } from './access.js';
Object.assign(ACT, {
  // Checkout on a phone: the bar at the bottom jumps to the ticket
  posJump() { const t = document.getElementById('pos-ticket'); if (t) { t.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); t.focus({ preventScroll: true }); } },
  // Shop setup → Opening hours: copy Monday's times to every day
  hoursSame() {
    const o = document.getElementById('h-open-1'), c = document.getElementById('h-close-1'), x = document.getElementById('h-closed-1'); if (!o || !c) return;
    [0, 2, 3, 4, 5, 6].forEach(d => { const a = document.getElementById('h-open-' + d), b = document.getElementById('h-close-' + d), k = document.getElementById('h-closed-' + d); if (a) a.value = o.value; if (b) b.value = c.value; if (k && x) k.checked = x.checked; });
  },
  // Website → Photos: show the next 8
  galMoreShow() { S.galN = (S.galN || 8) + 8; render(); },
  // Activity log → Excel
  actExport() {
    const rows = [['Date', 'Time', 'Who', 'Role', 'Type', 'What happened'], ...(S.actRows || []).map(a => { const t = new Date(a.at + 8 * 3600e3).toISOString(); return [t.slice(0, 10), t.slice(11, 16), a.who || '', a.role || '', ACT_KINDS[a.kind] || a.kind || '', a.text || '']; })];
    saveBlob(buildXlsx([{ name: 'Activity', cols: [12, 8, 18, 10, 18, 80], rows, freeze: 'A2' }]), `activity-log-${today()}.xlsx`);
  },
});
// folding panels remember being open or closed while the dashboard is open (<details data-remember="key">)
document.addEventListener('toggle', e => { const d = e.target; if (d && d.dataset && d.dataset.remember) S[d.dataset.remember] = d.open; }, true);
