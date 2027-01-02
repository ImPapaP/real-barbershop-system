// Dashboard · Page parts added when the pages were reorganized:
//  - Staff → Team: one searchable table of everyone (role, days, today's status, pay plan, sign-in); a row opens the
//    person in a side panel.
//  - Schedule → Calendar: one column per barber working that day and the hours down the side, like MERS. Each visit
//    sits at its time, as tall as it takes; tap it to open. A line marks the time now.
//  - Tabs inside a pop-up (client profile): <div class="mtabs"> buttons switch <div data-mpane> sections in place.
import { DAYS, ACCESS, esc, fmtTime, shiftOf } from '../shared.js';
import { APPT, S } from './state.js';
import { addDays, apptsOn, av, chip, field, fmtDate, info, leaveOn, nowHM, opt, payRule, plannedMins, roleName, serviceStaff, staffAll, staffName, svcNames, today } from './core.js';
import { clockOf } from './staffapp.js';
import './breaks.js';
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
  return `<section class="panel"><div class="panel-h"><h2>Team members</h2><span class="muted small">${all.filter(b => b.active !== false).length} active</span><button type="button" class="btn btn-sm" data-act="breaksOpen">Set break times</button></div>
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
// Day view: one column per barber. Week view: one column per day (Monday to Sunday), visits side by side when they
// overlap. Blocked time (lunch, training…) shows as a grey bar and keeps online booking out (blocks/{id}, synced to
// slots by the server). Tap an empty spot to book or block it; drag a visit to move it (asks first).
const toMin = hm => { const [h, m] = String(hm || '0:0').split(':').map(Number); return h * 60 + (m || 0); };
const toHM = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const LIVE = a => !['expired', 'cancelled'].includes(a.status) || S.calShowCancelled;
const PX = 1.4;
const blocksOn = d => (S.blocks || []).filter(x => x.date === d);
function dayRangeMins(dates) {
  let start = 24 * 60, end = 0;
  dates.forEach(d => { const h = (info().hours || []).find(x => x.d === new Date(d + 'T00:00:00').getDay()) || { open: '09:00', close: '20:00' }; if (!h.closed) { start = Math.min(start, toMin(h.open || '09:00')); end = Math.max(end, toMin(h.close || '20:00')); }
    apptsOn(d).filter(LIVE).forEach(a => { if (!a.time) return; const s = toMin(a.time); start = Math.min(start, s); end = Math.max(end, s + plannedMins(a)); }); });
  if (end <= start) { start = 9 * 60; end = 20 * 60; }
  return [Math.floor(start / 60) * 60, Math.ceil(end / 60) * 60];
}
const evBtn = (a, top, ht, extra = '', style = '') => { const st = APPT[a.status] || {};
  return `<button type="button" class="cal-ev st-${esc(a.status)}" style="top:${top}px;height:${ht}px;${style}" data-act="editAppt" data-id="${esc(a.id)}" data-drag="${['booked', 'pending_payment', 'waiting'].includes(a.status) ? 1 : ''}" aria-label="${esc(`${fmtTime(a.time)} ${a.name || 'Walk-in'}, ${svcNames(a.serviceIds, a.options)}, ${st.label || a.status}${extra ? ', ' + extra : ''}`)}"><b>${esc(fmtTime(a.time))} ${esc(a.name || 'Walk-in')}</b><span>${esc(extra || svcNames(a.serviceIds, a.options))}</span><span class="cal-st">${esc(st.label || a.status)}${a.source === 'online' ? ' · online' : a.source === 'walk-in' ? ' · walk-in' : ''}</span></button>`; };
const blkBtn = (k, top, ht, who = '') => `<button type="button" class="cal-blk" style="top:${top}px;height:${ht}px" data-act="blockEdit" data-id="${esc(k.id)}" aria-label="${esc(`Blocked ${fmtTime(k.time)} for ${k.mins} min: ${k.label || 'Blocked'}${who ? ', ' + who : ''}`)}"><b>${esc(k.label || 'Blocked')}</b><span>${esc(fmtTime(k.time))}–${esc(fmtTime(toHM(toMin(k.time) + (k.mins || 30))))}${who ? ' · ' + esc(who) : ''}</span></button>`;
function times(start, end, H) { const hs = []; for (let m = start; m <= end; m += 60) hs.push(m); return `<div class="cal-times" style="height:${H}px">${hs.map(m => `<span style="top:${(m - start) * PX}px">${fmtTime(toHM(m))}</span>`).join('')}</div>`; }
const lines = (start, end) => { let o = ''; for (let m = start; m <= end; m += 60) o += `<i class="cal-line" style="top:${(m - start) * PX}px"></i>`; return o; };
function weekOf(d) { const dow = (new Date(d + 'T00:00:00').getDay() + 6) % 7; return Array.from({ length: 7 }, (_, i) => addDays(d, i - dow)); }

export function calendarPanel(d) {
  const week = S.calView === 'week';
  const head = `<div class="panel-h"><h2>Calendar</h2><div class="row cal-tools">
      <div class="seg" role="group" aria-label="Calendar view"><button type="button" data-act="calView" data-v="day" aria-pressed="${!week}">Day</button><button type="button" data-act="calView" data-v="week" aria-pressed="${week}">Week</button></div>
      <button class="btn btn-sm" data-act="dayShift" data-n="${week ? -7 : -1}" aria-label="${week ? 'Previous week' : 'Previous day'}">‹</button><b class="cal-date">${week ? `Week of ${esc(fmtDate(weekOf(d)[0]))}` : d === today() ? 'Today' : esc(fmtDate(d, true))}</b><button class="btn btn-sm" data-act="dayShift" data-n="${week ? 7 : 1}" aria-label="${week ? 'Next week' : 'Next day'}">›</button>
      ${d === today() ? '' : '<button class="btn btn-sm btn-ghost" data-act="dayToday">Today</button>'}<button class="btn btn-sm" data-act="blockNew" data-d="${esc(d)}">Block time</button><label class="row small"><input type="checkbox" data-bind="calShowCancelled" data-live ${S.calShowCancelled ? 'checked' : ''}> Show cancelled</label></div></div>`;
  return `<section class="panel cal-panel">${head}${week ? weekGrid(d) : dayGrid(d)}</section>`;
}
function dayGrid(d) {
  const ap = apptsOn(d).filter(LIVE), bl = blocksOn(d), [start, end] = dayRangeMins([d]), H = (end - start) * PX;
  const staff = serviceStaff().filter(b => shiftOf(b, d, info()) || ap.some(a => a.barberId === b.id) || bl.some(k => k.barberId === b.id)).sort((a, b) => (a.chair || 99) - (b.chair || 99));
  const cols = [...staff.map(b => ({ b, id: b.id })), ...(ap.some(a => !a.barberId) ? [{ b: null, id: '' }] : [])];
  if (!cols.length) return '<p class="empty">No barbers working and nothing booked on this day.</p>';
  const now = d === today() ? toMin(nowHM()) : -1;
  const cell = c => {
    const sh = c.b && shiftOf(c.b, d, info()), off = c.b && (!sh || leaveOn(c.b, d));
    const shade = sh && !off ? `<i class="cal-off" style="top:0;height:${Math.max(0, (toMin(sh.start) - start) * PX)}px"></i><i class="cal-off" style="top:${(toMin(sh.end) - start) * PX}px;bottom:0"></i>` : off ? '<i class="cal-off" style="top:0;bottom:0"></i>' : '';
    const items = ap.filter(a => (a.barberId || '') === c.id && a.time).sort((x, y) => x.time.localeCompare(y.time)).map(a => evBtn(a, (toMin(a.time) - start) * PX, Math.max(26, plannedMins(a) * PX - 3))).join('');
    const blks = bl.filter(k => (k.barberId || '') === c.id || (!k.barberId && c.b)).map(k => blkBtn(k, (toMin(k.time) - start) * PX, Math.max(22, (k.mins || 30) * PX - 3), k.barberId ? '' : 'everyone')).join('');
    return `<div class="cal-col" role="group" aria-label="${esc(c.b ? c.b.name : 'No barber yet')}"><div class="cal-body" style="height:${H}px" data-cal-d="${esc(d)}" data-cal-b="${esc(c.id)}" data-cal-start="${start}">${shade}${lines(start, end)}${blks}${items}</div></div>`;
  };
  return `<div class="cal-wrap"><div class="cal" style="--cols:${cols.length}">
      <div class="cal-head"><span></span>${cols.map(c => `<div class="cal-h">${c.b ? `${av(c.b)}<span><b>${esc(c.b.name)}</b><small>${(() => { const sh = shiftOf(c.b, d, info()); return leaveOn(c.b, d) ? 'On leave' : sh ? `${fmtTime(sh.start)}–${fmtTime(sh.end)}` : 'Day off'; })()} · ${(n => `${n} visit${n === 1 ? '' : 's'}`)(ap.filter(a => a.barberId === c.b.id).length)}</small></span>` : '<span><b>No barber yet</b><small>Assign in the booking</small></span>'}</div>`).join('')}</div>
      <div class="cal-grid">${times(start, end, H)}${cols.map(cell).join('')}${now >= start && now <= end ? `<i class="cal-now" style="top:${(now - start) * PX}px" aria-hidden="true"></i>` : ''}</div></div></div>
    <p class="muted small">Tap an empty spot to book or block it. Drag a booking to another time or barber to move it. Grey stripes = outside their hours or on leave. ${ap.length} visit${ap.length === 1 ? '' : 's'}.</p>`;
}
function weekGrid(d) {
  const days = weekOf(d), [start, end] = dayRangeMins(days), H = (end - start) * PX, now = toMin(nowHM());
  const col = day => {
    const ap = apptsOn(day).filter(a => LIVE(a) && a.time).sort((x, y) => x.time.localeCompare(y.time)), lanes = [];
    const placed = ap.map(a => { const s = toMin(a.time), e = s + plannedMins(a); let l = lanes.findIndex(x => x <= s); if (l < 0) { l = lanes.length; lanes.push(e); } else lanes[l] = e; return { a, s, e, l }; });
    const n = Math.max(1, lanes.length), h = (info().hours || []).find(x => x.d === new Date(day + 'T00:00:00').getDay()), closed = h && h.closed;
    const items = placed.map(({ a, s, l }) => evBtn(a, (s - start) * PX, Math.max(24, plannedMins(a) * PX - 3), staffName(a.barberId) || 'Any barber', `left:calc(${(l / n) * 100}% + 2px);right:auto;width:calc(${100 / n}% - 4px)`)).join('');
    const blks = blocksOn(day).map(k => blkBtn(k, (toMin(k.time) - start) * PX, Math.max(20, (k.mins || 30) * PX - 3), k.barberId ? staffName(k.barberId) : 'everyone')).join('');
    return `<div class="cal-col${day === today() ? ' is-today' : ''}" role="group" aria-label="${esc(fmtDate(day))}"><div class="cal-body" style="height:${H}px" data-cal-d="${esc(day)}" data-cal-b="" data-cal-start="${start}">${closed ? '<i class="cal-off" style="top:0;bottom:0"></i>' : ''}${lines(start, end)}${blks}${items}${day === today() && now >= start && now <= end ? `<i class="cal-now in-col" style="top:${(now - start) * PX}px" aria-hidden="true"></i>` : ''}</div></div>`;
  };
  return `<div class="cal-wrap"><div class="cal cal-week" style="--cols:7">
      <div class="cal-head"><span></span>${days.map(day => `<button type="button" class="cal-h cal-hday${day === today() ? ' is-today' : ''}" data-act="dayPick" data-d="${esc(day)}"><span><b>${esc(DAYS[new Date(day + 'T00:00:00').getDay()])} ${+day.slice(8)}</b><small>${(n => `${n} visit${n === 1 ? '' : 's'}`)(apptsOn(day).filter(a => LIVE(a)).length)}</small></span></button>`).join('')}</div>
      <div class="cal-grid">${times(start, end, H)}${days.map(col).join('')}</div></div></div>
    <p class="muted small">Tap a day’s name to open that day. Tap an empty spot to book or block it.</p>`;
}

// tap an empty spot: book it, or block it
function slotAt(body, clientY) {
  const r = body.getBoundingClientRect(), start = +body.dataset.calStart, step = (pol().step || 30);
  const m = start + Math.max(0, Math.round(((clientY - r.top) / PX) / 15) * 15);
  return { date: body.dataset.calD, barberId: body.dataset.calB, time: toHM(Math.floor(m / step) * step) };
}
document.addEventListener('click', e => {
  const body = e.target.closest && e.target.closest('.cal-body'); if (!body || e.target.closest('.cal-ev, .cal-blk') || CAL.justDragged) return;
  const s = slotAt(body, e.clientY), who = s.barberId ? staffName(s.barberId) : '';
  openModal('This time slot', `<div class="stack"><p><b>${esc(fmtDate(s.date, true))}, ${esc(fmtTime(s.time))}</b>${who ? ` with ${esc(who)}` : ''}</p>
    <div class="row"><button type="button" class="btn btn-primary" data-act="calBook" data-d="${esc(s.date)}" data-t="${esc(s.time)}" data-b="${esc(s.barberId)}">New booking here</button><button type="button" class="btn" data-act="blockNew" data-d="${esc(s.date)}" data-t="${esc(s.time)}" data-b="${esc(s.barberId)}">Block this time</button></div></div>`);
});

// drag a booking to move it
const CAL = { drag: null, justDragged: false };
document.addEventListener('pointerdown', e => {
  const ev = e.target.closest && e.target.closest('.cal-ev[data-drag="1"]'); if (!ev || e.button !== 0) return;
  CAL.drag = { ev, x: e.clientX, y: e.clientY, moved: false, top: parseFloat(ev.style.top), body: ev.closest('.cal-body') };
});
document.addEventListener('pointermove', e => {
  const D = CAL.drag; if (!D) return;
  const dx = e.clientX - D.x, dy = e.clientY - D.y;
  if (!D.moved && Math.hypot(dx, dy) < 8) return;
  if (!D.moved) { D.moved = true; D.ev.classList.add('dragging'); D.ev.setPointerCapture && D.ev.setPointerCapture(e.pointerId); }
  e.preventDefault();
  D.ev.style.transform = `translate(${dx}px, ${dy}px)`;
  const under = document.elementsFromPoint(e.clientX, e.clientY).find(x => x.classList && x.classList.contains('cal-body'));
  document.querySelectorAll('.cal-body.drop').forEach(x => x.classList.remove('drop')); if (under) under.classList.add('drop');
  D.under = under;
}, { passive: false });
document.addEventListener('pointerup', e => {
  const D = CAL.drag; CAL.drag = null; if (!D) return;
  document.querySelectorAll('.cal-body.drop').forEach(x => x.classList.remove('drop'));
  if (!D.moved) return;
  CAL.justDragged = true; setTimeout(() => { CAL.justDragged = false; }, 50);
  D.ev.classList.remove('dragging'); D.ev.style.transform = '';
  const body = D.under; if (!body) return;
  const evTop = D.ev.getBoundingClientRect().top + (e.clientY - D.y); // where the top edge ended up
  const r = body.getBoundingClientRect(), start = +body.dataset.calStart, step = pol().step || 30;
  const m = start + Math.round(((evTop - r.top) / PX) / step) * step;
  const a = S.appointments.find(x => x.id === D.ev.dataset.id); if (!a) return;
  const to = { date: body.dataset.calD, time: toHM(Math.max(start, m)), barberId: body.dataset.calB || (S.calView === 'week' ? a.barberId : '') };
  if (to.date === a.date && to.time === a.time && (to.barberId || '') === (a.barberId || '')) return;
  moveAsk(a, to);
  e.preventDefault();
}, true);
document.addEventListener('click', e => { if (CAL.justDragged && e.target.closest && e.target.closest('.cal-ev')) { e.stopPropagation(); e.preventDefault(); } }, true);
function clashes(a, to) {
  const s = toMin(to.time), e = s + plannedMins(a);
  const other = S.appointments.filter(x => x.id !== a.id && x.date === to.date && (x.barberId || '') === (to.barberId || '') && x.time && ['booked', 'pending_payment', 'waiting', 'inchair'].includes(x.status) && toMin(x.time) < e && toMin(x.time) + plannedMins(x) > s);
  const blk = (S.blocks || []).filter(k => k.date === to.date && (!k.barberId || k.barberId === to.barberId) && toMin(k.time) < e && toMin(k.time) + (k.mins || 30) > s);
  const b = to.barberId && staffById(to.barberId), sh = b && shiftOf(b, to.date, info()), outside = b && (!sh || s < toMin(sh.start) || e > toMin(sh.end) || leaveOn(b, to.date));
  return { other, blk, outside };
}
function moveAsk(a, to) {
  const c = clashes(a, to), warn = [c.other.length && `It overlaps ${c.other.map(x => `${x.name || 'a walk-in'} at ${fmtTime(x.time)}`).join(', ')}.`, c.blk.length && `That time is blocked (${c.blk.map(k => k.label || 'blocked').join(', ')}).`, c.outside && `It’s outside ${staffName(to.barberId)}’s hours or they’re off.`].filter(Boolean);
  openModal('Move this booking?', `<div class="stack"><p><b>${esc(a.name || 'Walk-in')}</b> · ${esc(svcNames(a.serviceIds, a.options))}</p>
    <div class="totals"><div><span>From</span><b>${esc(fmtDate(a.date))}, ${esc(fmtTime(a.time))} · ${esc(staffName(a.barberId) || 'No barber')}</b></div><div><span>To</span><b>${esc(fmtDate(to.date))}, ${esc(fmtTime(to.time))} · ${esc(staffName(to.barberId) || 'No barber')}</b></div></div>
    ${warn.length ? `<p class="hint bad-hint">${esc(warn.join(' '))}</p>` : ''}${a.source === 'online' && a.phone ? '<label class="check"><input type="checkbox" id="mv-notify" checked> Text the client the new time</label>' : ''}
    <div class="modal-f"><button type="button" class="btn btn-ghost" data-act="closeModal">Cancel</button><button type="button" class="btn btn-primary" data-act="moveDo" data-id="${esc(a.id)}" data-d="${esc(to.date)}" data-t="${esc(to.time)}" data-b="${esc(to.barberId)}">${warn.length ? 'Move anyway' : 'Move'}</button></div></div>`);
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
import { planModal } from './money.js';
import { staffById } from './core.js';
Object.assign(ACT, { planView(el) { const b = staffById(el.dataset.id); if (b) planModal(b); } });

// ---------- calendar actions: views, booking a slot, blocking time, moving ----------
import { FORM } from './state.js';
import { del, newId, patch, pol, put, toast } from './core.js';
import { startMs } from '../shared.js';
import { apptModal, closeModal, modalErr, openModal } from './modals.js';
import { logAct, meName } from './access.js';
const BLOCK_LABELS = ['Lunch break', 'Break', 'Training', 'Meeting', 'Cleaning', 'Personal'];
export function blockModal(k) {
  const c = k || {}, mins = c.mins || 60;
  openModal(k && k.id ? 'Blocked time' : 'Block time', `<form class="stack" data-form="blockSave" data-id="${esc(c.id || '')}">
    <p class="muted small">Online booking can’t take blocked time. Bookings already there stay; move them first if needed.</p>
    <div class="fgrid">${field('Date', `<input type="date" id="bk-d" name="date" value="${esc(c.date || S.schedDate || today())}" required>`, 'bk-d')}${field('From', `<input type="time" id="bk-t" name="time" step="900" value="${esc(c.time || '12:00')}" required>`, 'bk-t')}</div>
    <div class="fgrid">${field('How long', `<select id="bk-m" name="mins">${[15, 30, 45, 60, 90, 120, 180, 240, 480].map(m => opt(String(m), m < 60 ? `${m} min` : `${m / 60} hour${m === 60 ? '' : 's'}`, m === mins)).join('')}</select>`, 'bk-m')}${field('For', `<select id="bk-b" name="barberId">${opt('', 'Everyone (the whole shop)', !c.barberId)}${serviceStaff().map(b => opt(b.id, b.name, b.id === c.barberId)).join('')}</select>`, 'bk-b')}</div>
    ${field('Reason', `<input id="bk-l" name="label" list="bk-list" maxlength="40" value="${esc(c.label || 'Lunch break')}"><datalist id="bk-list">${BLOCK_LABELS.map(x => `<option value="${esc(x)}">`).join('')}</datalist>`, 'bk-l')}
    ${k && k.id ? '' : field('Repeat', `<select id="bk-r" name="repeat"><option value="0">Just this day</option><option value="6">Every day for a week</option><option value="13">Every day for 2 weeks</option><option value="w4">Same day each week, 4 weeks</option></select>`, 'bk-r')}
    <p class="err" id="m-err" hidden></p>
    <div class="modal-f">${k && k.id ? '<button type="button" class="btn btn-danger" data-act="blockDel" style="margin-right:auto">Remove block</button>' : ''}<button type="button" class="btn btn-ghost" data-act="closeModal">Cancel</button><button class="btn btn-primary" type="submit">${k && k.id ? 'Save' : 'Block'}</button></div></form>`);
}
Object.assign(ACT, {
  calView(el) { S.calView = el.dataset.v === 'week' ? 'week' : 'day'; render(); },
  calBook(el) { apptModal({ date: el.dataset.d, time: el.dataset.t, barberId: el.dataset.b || '' }, 'booking'); },
  blockNew(el) { blockModal({ date: el.dataset.d || S.schedDate || today(), time: el.dataset.t || '12:00', barberId: el.dataset.b || '' }); },
  blockEdit(el) { const k = (S.blocks || []).find(x => x.id === el.dataset.id); if (k) blockModal(k); },
  async blockDel(el) { if (!armed(el)) return; const f = el.closest('form') || document.querySelector('form[data-form=blockSave]'); const id = f && f.dataset.id, k = (S.blocks || []).find(x => x.id === id); if (k && await del('blocks', id)) { logAct('visit', `Removed blocked time ${fmtDate(k.date)} ${fmtTime(k.time)} (${k.label})`); closeModal(); toast('Block removed'); } },
  async moveDo(el) {
    const a = S.appointments.find(x => x.id === el.dataset.id); if (!a) return;
    const to = { date: el.dataset.d, time: el.dataset.t, barberId: el.dataset.b || '' }, notify = !!(document.getElementById('mv-notify') || {}).checked;
    const upd = { date: to.date, time: to.time, startAt: startMs(to.date, to.time), barberId: to.barberId, reminders: {}, quietMove: !notify, ...(a.anyBarber && to.barberId !== a.barberId ? { anyBarber: false } : {}) };
    if (await patch('appointments', a.id, upd)) { logAct('visit', `Moved ${a.name || 'a walk-in'} from ${fmtDate(a.date)} ${fmtTime(a.time)} (${staffName(a.barberId) || 'no barber'}) to ${fmtDate(to.date)} ${fmtTime(to.time)} (${staffName(to.barberId) || 'no barber'})`); closeModal(); toast('Booking moved'); }
  },
});
import { armed } from './core.js';
Object.assign(FORM, {
  async blockSave(f) {
    const fd = new FormData(f), date = String(fd.get('date') || ''), time = String(fd.get('time') || ''), mins = Math.max(15, Math.min(720, +fd.get('mins') || 60));
    const barberId = String(fd.get('barberId') || ''), label = String(fd.get('label') || '').trim().slice(0, 40) || 'Blocked', rep = String(fd.get('repeat') || '0');
    if (!date || !/^\d\d:\d\d$/.test(time)) return modalErr(f, 'Pick the date and time.');
    if (toMin(time) % 15) return modalErr(f, 'Use a time on the quarter hour, like 12:00 or 12:15.');
    const dates = rep === 'w4' ? [0, 7, 14, 21].map(n => addDays(date, n)) : Array.from({ length: (+rep || 0) + 1 }, (_, i) => addDays(date, i));
    const rec = { time, mins, barberId, label, by: meName(), at: Date.now() };
    let ok = true;
    if (f.dataset.id) ok = await patch('blocks', f.dataset.id, { ...rec, date });
    else for (const d of dates) ok = (await put('blocks', newId(), { ...rec, date: d, startAt: startMs(d, time) })) && ok;
    if (ok) { logAct('visit', `${f.dataset.id ? 'Changed' : 'Blocked'} ${label} ${fmtTime(time)} for ${mins} min${barberId ? ` (${staffName(barberId)})` : ' (whole shop)'}${dates.length > 1 && !f.dataset.id ? `, ${dates.length} days from ${fmtDate(date)}` : ` on ${fmtDate(date)}`}`); closeModal(); toast(dates.length > 1 && !f.dataset.id ? `Blocked on ${dates.length} days` : 'Time blocked'); }
  },
});
