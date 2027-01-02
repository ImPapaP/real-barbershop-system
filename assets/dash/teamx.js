// Dashboard · Team extras: one-day schedule changes (day swaps, extra days, covering for a colleague), staff
// expense requests the owner approves, and the time clock kiosk (the shop's tablet; each person types their own PIN).
//
//  shiftChanges/{id} { staffId, type: 'extra' | 'swap' | 'cover', date, start, end, toDate, withId, note,
//                      status: 'requested' | 'approved' | 'declined', by, byName, at, decidedBy, decidedAt, reason }
//     extra: works on `date` (normally a day off) from start to end
//     swap:  off on `date`, works on `toDate` instead (start–end)
//     cover: off on `date`; `withId` works their shift that day
//   Approved changes are written to each person's staff record as `dates` ({ date: [start, end] | null }), which the
//   booking website, the time clock and pay all read (shared.js shiftOf).
//  expenseRequests/{id} { staffId, uid, byName, date, amount, cat, desc, paidFrom: 'drawer' | 'own', status, reason, expenseId }
import { DAYS, esc, fmtTime, shiftOf, sum } from '../shared.js';
import { call } from '../fb.js';
import { qrSvg } from '../qr.js';
import { ACT, EXP_CATS, FORM, S, TAB_VIEWS } from './state.js';
import { activeStaff, addDays, ago, armed, av, chip, cur, del, field, fmtDate, info, money, newId, num, opt, pageHead, patch, put, render, round2, schedule, shortDate, staffById, staffName, today, toast } from './core.js';
import { closeModal, modalErr, openModal } from './modals.js';
import { isBoss, logAct, meName, myRole } from './access.js';
import { syncPublicBarbers } from './forms.js';
import { alertCard } from './alerts.js';

// ---------- schedule changes ----------
const TYPES = { extra: 'Extra day', swap: 'Day swap', cover: 'Covered by a colleague' };
const ST = { requested: { label: 'Waiting for the owner', kind: 'warn', icon: '◷' }, approved: { label: 'Approved', kind: 'good', icon: '✓' }, declined: { label: 'Declined', kind: 'mute', icon: '–' } };
export function changeLine(c) {
  const w = c.withId ? staffName(c.withId) : '', hrs = c.start && c.end ? `${fmtTime(c.start)}–${fmtTime(c.end)}` : '';
  if (c.type === 'extra') return `Works ${fmtDate(c.date)}${hrs ? ', ' + hrs : ''} (extra day)`;
  if (c.type === 'swap') return `Off ${fmtDate(c.date)}, works ${fmtDate(c.toDate)}${hrs ? ', ' + hrs : ''} instead`;
  return `Off ${fmtDate(c.date)}; ${w || 'a colleague'} works the shift${hrs ? ' (' + hrs + ')' : ''}`;
}
// one person's day-by-day changes from the approved list (newest decision wins)
export function datesFor(staffId, list = S.shiftChanges || []) {
  const out = {}, from = addDays(today(), -62);
  for (const c of list.filter(x => x.status === 'approved').sort((a, b) => (a.decidedAt || 0) - (b.decidedAt || 0))) {
    const hrs = c.start && c.end ? [c.start, c.end] : null;
    if (c.staffId === staffId) {
      if (c.type === 'extra' && hrs) out[c.date] = hrs;
      if (c.type === 'swap') { out[c.date] = null; if (c.toDate && hrs) out[c.toDate] = hrs; }
      if (c.type === 'cover') out[c.date] = null;
    }
    if (c.type === 'cover' && c.withId === staffId && hrs) out[c.date] = hrs;
  }
  return Object.fromEntries(Object.entries(out).filter(([d]) => d >= from));
}
// write the changes to the staff records, then to the website
export async function syncDates(ids) {
  for (const id of new Set(ids.filter(Boolean))) { const b = staffById(id); if (!b) continue; const dates = datesFor(id); if (JSON.stringify(dates) !== JSON.stringify(b.dates || {})) await patch('staff', id, { dates }); }
  setTimeout(syncPublicBarbers, 400);
}
const usualShift = (b, d) => { const x = shiftOf({ ...b, dates: null }, d, info()); return x ? [x.start, x.end] : null; };
export function shiftPanel() {
  const list = [...(S.shiftChanges || [])], t = today();
  const pending = list.filter(c => c.status === 'requested').sort((a, b) => a.date.localeCompare(b.date));
  const upcoming = list.filter(c => c.status === 'approved' && (c.toDate || c.date) >= addDays(t, -7)).sort((a, b) => a.date.localeCompare(b.date));
  const row = c => { const b = staffById(c.staffId); return `<li>${b ? av(b) : ''}<div class="grow"><b>${esc(b ? b.name : 'Former staff')}</b> <span class="muted small">${esc(TYPES[c.type] || '')}</span><div class="sub">${esc(changeLine(c))}${c.note ? ' · ' + esc(c.note) : ''}${c.status === 'requested' ? ` · asked ${ago(c.at)}` : ''}</div></div>
    ${c.status === 'requested' ? `<button class="btn btn-sm btn-primary" data-act="shiftDecide" data-v="approved" data-id="${esc(c.id)}">Approve</button><button class="btn btn-sm btn-ghost" data-act="shiftDecide" data-v="declined" data-id="${esc(c.id)}">Decline</button>` : `<button class="btn btn-sm btn-ghost" data-act="shiftDel" data-id="${esc(c.id)}">Remove</button>`}</li>`; };
  return `<section class="panel"><div class="panel-h"><h2>Schedule changes</h2><button class="btn btn-sm btn-primary" data-act="shiftNew">+ Change a day</button></div>
    ${pending.length ? `<h3 class="dc-h">Asked by staff (${pending.length})</h3><ul class="list">${pending.map(row).join('')}</ul>` : ''}
    ${upcoming.length ? `<h3 class="dc-h">Coming up</h3><ul class="list">${upcoming.map(row).join('')}</ul>` : !pending.length ? '<p class="empty">No changes. Use “+ Change a day” for an extra day, a day swap, or when someone covers a colleague’s shift. Staff can also ask from My day.</p>' : ''}
    <p class="muted small" style="margin-top:10px">Approved changes update the booking calendar on the website, the time clock (late is counted from the new start) and who’s in for daily pay.</p></section>`;
}
export function shiftModal(mine) {
  const me = mine ? staffById((S.me || {}).staffId) || activeStaff()[0] : null, d0 = addDays(today(), 1);
  openModal(mine ? 'Ask for a schedule change' : 'Change a day', `<form class="stack" data-form="shift" data-mine="${mine ? 1 : ''}">
    ${mine ? '' : field('Who', `<select id="sc-who" name="staffId" required>${activeStaff().map(b => opt(b.id, b.name)).join('')}</select>`, 'sc-who')}
    <fieldset class="field"><legend>What changes</legend>
      <label class="check"><input type="radio" name="type" value="extra" checked> <span><b>Extra day</b>: work on a day off</span></label>
      <label class="check"><input type="radio" name="type" value="swap"> <span><b>Day swap</b>: take a work day off and work another day instead</span></label>
      <label class="check"><input type="radio" name="type" value="cover"> <span><b>A colleague covers</b>: they work my shift that day</span></label></fieldset>
    <div class="fgrid">${field('Day', `<input id="sc-date" name="date" type="date" value="${d0}" min="${addDays(today(), -14)}" required>`, 'sc-date')}<div class="sc-swap" hidden>${field('Works instead on', `<input id="sc-to" name="toDate" type="date" value="${addDays(d0, 1)}" min="${addDays(today(), -14)}">`, 'sc-to')}</div><div class="sc-cover" hidden>${field('Who covers', `<select id="sc-with" name="withId">${activeStaff().filter(b => !me || b.id !== me.id).map(b => opt(b.id, b.name)).join('')}</select>`, 'sc-with')}</div></div>
    <div class="fgrid sc-hours">${field('From', `<input id="sc-start" name="start" type="time" value="10:00">`, 'sc-start')}${field('To', `<input id="sc-end" name="end" type="time" value="19:00">`, 'sc-end')}</div>
    ${field('Reason or note (optional)', `<input id="sc-note" name="note" maxlength="120" placeholder="e.g. Family event, swapping with Renz">`, 'sc-note')}
    ${mine ? '<p class="hint">The owner gets your request and approves it. You’ll see the answer here in My day.</p>' : ''}
    <p class="err" id="m-err" hidden></p><div class="modal-f"><button type="button" class="btn btn-ghost" data-act="closeModal">Cancel</button><button class="btn btn-primary" type="submit">${mine ? 'Send request' : 'Save change'}</button></div></form>`);
  fillHours();
}
// show the right fields for the chosen kind of change, and fill in the usual hours
function fillHours() {
  const f = document.querySelector('form[data-form="shift"]'); if (!f) return;
  const type = (f.querySelector('input[name=type]:checked') || {}).value, who = staffById((f.querySelector('[name=staffId]') || {}).value || (S.me || {}).staffId) || activeStaff()[0];
  f.querySelector('.sc-swap').hidden = type !== 'swap'; f.querySelector('.sc-cover').hidden = type !== 'cover';
  if (!who) return;
  const date = f.querySelector('[name=date]').value, src = type === 'swap' || type === 'cover' ? usualShift(who, date) : null;
  const any = src || Object.values(who.shifts || {}).find(x => x && x[0]) || ['10:00', '19:00'];
  f.querySelector('[name=start]').value = any[0]; f.querySelector('[name=end]').value = any[1];
}
document.addEventListener('change', e => { if (e.target.closest && e.target.closest('form[data-form="shift"]') && ['type', 'staffId', 'date'].includes(e.target.name)) fillHours(); });

// ---------- expense requests ----------
const RQ = { requested: { label: 'Waiting for the owner', kind: 'warn', icon: '◷' }, approved: { label: 'Approved', kind: 'good', icon: '✓' }, declined: { label: 'Declined', kind: 'mute', icon: '–' } };
export function requestModal() {
  openModal('Ask for an expense', `<form class="stack" data-form="expReq">
    <p class="muted">For something you paid for the shop, or cash you took from the drawer (water, supplies, a repair). The owner approves it and it’s added to Income &amp; expenses.</p>
    <div class="fgrid">${field('Amount (' + cur() + ')', '<input id="rq-amt" name="amount" inputmode="decimal" required placeholder="e.g. 250">', 'rq-amt')}${field('Date', `<input id="rq-date" name="date" type="date" value="${today()}" max="${today()}">`, 'rq-date')}</div>
    <div class="fgrid">${field('Category', `<select id="rq-cat" name="cat">${EXP_CATS.filter(c => !['Rent', 'Wages', 'Government contributions', 'Payment fees'].includes(c)).map(c => opt(c, c, c === 'Supplies')).join('')}</select>`, 'rq-cat')}${field('What for', '<input id="rq-desc" name="desc" required maxlength="120" placeholder="e.g. 2 gallons of water">', 'rq-desc')}</div>
    <fieldset class="field"><legend>Paid from</legend><div class="row"><label class="check"><input type="radio" name="paidFrom" value="drawer" checked> The shop’s cash drawer</label><label class="check"><input type="radio" name="paidFrom" value="own"> My own money (pay me back)</label></div></fieldset>
    <p class="err" id="m-err" hidden></p><div class="modal-f"><button type="button" class="btn btn-ghost" data-act="closeModal">Cancel</button><button class="btn btn-primary" type="submit">Send request</button></div></form>`);
}
export function requestsPanel() {
  const list = [...(S.expenseRequests || [])].filter(r => r.status === 'requested').sort((a, b) => (a.at || 0) - (b.at || 0));
  if (!list.length) return '';
  return `<section class="panel req-panel"><div class="panel-h"><h2>Expense requests</h2><span class="muted small">${list.length} to approve · ${money(sum(list, r => r.amount))}</span></div><ul class="list">
    ${list.map(r => `<li><div class="grow"><b>${esc(r.byName || staffName(r.staffId))}</b> · ${money(r.amount, 1)} <span class="muted small">${esc(r.cat)}</span><div class="sub">${esc(r.desc)} · ${fmtDate(r.date)} · ${r.paidFrom === 'own' ? '<b>paid with their own money: pay them back</b>' : 'taken from the cash drawer'} · asked ${ago(r.at)}</div></div>
      <button class="btn btn-sm btn-primary" data-act="reqDecide" data-v="approved" data-id="${esc(r.id)}">Approve</button><button class="btn btn-sm btn-ghost" data-act="reqDecide" data-v="declined" data-id="${esc(r.id)}">Decline</button></li>`).join('')}</ul></section>`;
}
// staff (My day) and the front desk (Day check): their own requests and changes
export function myRequestsPanel() {
  const uid = S.user && S.user.uid, sid = (S.me || {}).staffId, rq = (S.expenseRequests || []).filter(r => r.uid === uid).sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 8);
  const sc = (S.shiftChanges || []).filter(c => sid && (c.staffId === sid || c.withId === sid) && (c.toDate || c.date) >= addDays(today(), -14)).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8);
  return `<section class="panel"><div class="panel-h"><h2>Requests</h2><div class="row">${sid ? '<button class="btn btn-sm" data-act="shiftMine">Change my schedule</button>' : ''}<button class="btn btn-sm" data-act="reqNew">Ask for an expense</button></div></div>
    ${sc.length || rq.length ? `<ul class="list">${sc.map(c => `<li><div class="grow"><b>${esc(TYPES[c.type])}</b><div class="sub">${esc(c.staffId === sid ? changeLine(c) : `You cover ${staffName(c.staffId)} on ${fmtDate(c.date)}${c.start ? `, ${fmtTime(c.start)}–${fmtTime(c.end)}` : ''}`)}${c.reason ? ' · ' + esc(c.reason) : ''}</div></div>${chip(ST[c.status] || ST.requested)}${c.status === 'requested' && c.staffId === sid ? `<button class="btn btn-sm btn-ghost" data-act="shiftDel" data-id="${esc(c.id)}">Cancel</button>` : ''}</li>`).join('')}
      ${rq.map(r => `<li><div class="grow"><b>${money(r.amount, 1)}</b> · ${esc(r.desc)}<div class="sub">${fmtDate(r.date)} · ${esc(r.cat)}${r.reason ? ' · ' + esc(r.reason) : ''}</div></div>${chip(RQ[r.status] || RQ.requested)}${r.status === 'requested' ? `<button class="btn btn-sm btn-ghost" data-act="reqDel" data-id="${esc(r.id)}">Cancel</button>` : ''}</li>`).join('')}</ul>`
      : '<p class="empty">Ask for an extra day or a day swap, or for money you spent on the shop. The owner answers here.</p>'}</section>`;
}
// a new request pops up on the owner's screen
const seenReq = new Set(); let primedReq = false;
export function watchRequests() {
  if (!isBoss()) return;
  const fresh = [...(S.expenseRequests || []).filter(r => r.status === 'requested').map(r => ['e:' + r.id, r]), ...(S.shiftChanges || []).filter(c => c.status === 'requested').map(c => ['s:' + c.id, c])].filter(([k]) => !seenReq.has(k));
  fresh.forEach(([k]) => seenReq.add(k));
  if (primedReq) for (const [k, x] of fresh) {
    if (k[0] === 'e') alertCard({ kind: 'req', icon: '₱', title: `${x.byName || staffName(x.staffId)} asks for ${money(x.amount, 1)}`, detail: `${esc(x.desc)} · ${x.paidFrom === 'own' ? 'paid with their own money' : 'from the cash drawer'}`, buttons: `<a class="btn btn-sm btn-primary" href="#money/expenses">Review</a>` });
    else alertCard({ kind: 'req', icon: '⇄', title: `${staffName(x.staffId)} asks for a schedule change`, detail: esc(changeLine(x)), buttons: `<a class="btn btn-sm btn-primary" href="#team/schedule">Review</a>` });
  }
  if (S.loaded.expenseRequests && S.loaded.shiftChanges) primedReq = true;
}

// ---------- time clock kiosk (#kiosk): the shop's tablet; each person taps their name and types their PIN ----------
export function vKiosk() {
  const t = today(), staff = activeStaff(), K = S.kiosk || (S.kiosk = { who: '', pin: '', msg: null, busy: false, mode: (() => { try { return localStorage.getItem('rb-kiosk-mode') || 'pin'; } catch (_) { return 'pin'; } })() });
  if (K.mode === 'qr' && !K.code && !K.qrErr && !qrTimer) setTimeout(kioskQr, 0);
  const stateOf = b => { const r = S.timeclock.find(x => x.staffId === b.id && x.date === t); return !r ? 'out' : r.outHM ? 'done' : 'in'; };
  const who = staffById(K.who);
  return `<div class="kiosk">
    <header class="kiosk-h"><div><p class="eyebrow">${esc(info().shop.name)}</p><h1>Time clock</h1><p class="kiosk-now">${fmtDate(t, true)} · <span id="kiosk-clock">${fmtTime(new Date(Date.now() + 8 * 3600e3).toISOString().slice(11, 16))}</span></p></div>
      <div class="row kiosk-tools"><div class="seg" role="group" aria-label="How staff time in"><button type="button" class="${K.mode === 'qr' ? 'on' : ''}" data-act="kioskMode" data-m="qr" aria-pressed="${K.mode === 'qr'}">Scan QR</button><button type="button" class="${K.mode === 'pin' || !K.mode ? 'on' : ''}" data-act="kioskMode" data-m="pin" aria-pressed="${K.mode === 'pin' || !K.mode}">PIN pad</button><button type="button" class="${K.mode === 'desk' ? 'on' : ''}" data-act="kioskMode" data-m="desk" aria-pressed="${K.mode === 'desk'}">Front desk</button></div>
      <a class="btn btn-ghost" href="#${myRole() === 'desk' ? 'schedule' : 'overview'}">Exit kiosk</a></div></header>
    ${K.msg ? `<div class="kiosk-msg ${K.msg.ok ? 'ok' : 'bad'}" role="status"><b>${esc(K.msg.title)}</b><span>${esc(K.msg.sub || '')}</span></div>` : ''}
    ${K.mode === 'qr' ? kioskQrView(staff, stateOf, t) : K.mode === 'desk' ? kioskDeskView(staff, stateOf, t, who) : who ? `<div class="kiosk-pad" role="dialog" aria-label="PIN for ${esc(who.name)}">
        <div class="row" style="justify-content:center">${av(who)}<b class="kiosk-name">${esc(who.name)}</b></div>
        <p class="muted">${stateOf(who) === 'in' ? 'Type your PIN to time out' : 'Type your PIN to time in'}</p>
        <div class="pin-dots" aria-live="polite" aria-label="${K.pin.length} of 4 digits">${[0, 1, 2, 3].map(i => `<i class="${i < K.pin.length ? 'on' : ''}"></i>`).join('')}</div>
        <div class="keypad">${['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', 'back'].map(k => `<button type="button" class="key${k.length > 1 ? ' key-sm' : ''}" data-act="kioskKey" data-k="${k}" ${K.busy ? 'disabled' : ''} aria-label="${k === 'back' ? 'Delete' : k === 'clear' ? 'Clear' : k}">${k === 'back' ? '⌫' : k === 'clear' ? 'Clear' : k}</button>`).join('')}</div>
        <button type="button" class="btn btn-ghost" data-act="kioskCancel">Not me</button></div>`
      : `<p class="kiosk-help">Tap your name, then type your 4-digit time clock PIN. Set your PIN in My day on your phone.</p>
      <div class="kiosk-grid">${staff.map(b => { const s = stateOf(b), r = S.timeclock.find(x => x.staffId === b.id && x.date === t); return `<button type="button" class="kiosk-btn k-${s}" data-act="kioskWho" data-id="${esc(b.id)}" ${b.clockPin ? '' : 'disabled'}>${av(b)}<b>${esc(b.name)}</b><small>${!b.clockPin ? 'No PIN yet' : s === 'in' ? `In since ${fmtTime(r.inHM)}` : s === 'done' ? `Out at ${fmtTime(r.outHM)}` : shiftOf(b, t, info()) ? `Starts ${fmtTime(shiftOf(b, t, info()).start)}` : 'Day off'}</small></button>`; }).join('')}</div>`}
  </div>`;
}
// Scan mode: this phone shows a QR that changes every 30 seconds; staff scan it with their own phone (clock.html?s=…)
// Front desk mode: the receptionist times someone in or out without their PIN (two taps: pick, then confirm).
// Not remembered on this device, so a tablet left on the kiosk goes back to PIN pad / Scan QR next time.
function kioskDeskView(staff, stateOf, t, who) {
  const K = S.kiosk, line = b => { const s = stateOf(b), r = S.timeclock.find(x => x.staffId === b.id && x.date === t); return s === 'in' ? `In since ${fmtTime(r.inHM)}` : s === 'done' ? `Out at ${fmtTime(r.outHM)}` : shiftOf(b, t, info()) ? `Starts ${fmtTime(shiftOf(b, t, info()).start)}` : 'Day off'; };
  if (who) { const s = stateOf(who);
    return `<div class="kiosk-pad" role="dialog" aria-label="Time ${s === 'in' ? 'out' : 'in'} ${esc(who.name)}"><div class="row" style="justify-content:center">${av(who)}<b class="kiosk-name">${esc(who.name)}</b></div>
      <p class="muted">${esc(line(who))}</p>
      ${s === 'done' ? '<p>Already timed out today. The owner can change it in Staff → Time records.</p>' : `<button type="button" class="btn btn-primary btn-lg" data-act="deskPunch" ${K.busy ? 'disabled' : ''}>${K.busy ? '<span class="spinner"></span> Saving…' : s === 'in' ? `Time out ${esc(who.name.split(' ')[0])} now` : `Time in ${esc(who.name.split(' ')[0])} now`}</button>`}
      <button type="button" class="btn btn-ghost" data-act="kioskCancel">Back</button></div>`; }
  return `<p class="kiosk-help">Front desk: tap a name to time them in or out now, no PIN needed. It’s saved with your name.</p>
    <div class="kiosk-grid">${staff.map(b => { const s = stateOf(b); return `<button type="button" class="kiosk-btn k-${s}" data-act="kioskWho" data-id="${esc(b.id)}">${av(b)}<b>${esc(b.name)}</b><small>${esc(line(b))}</small></button>`; }).join('')}</div>`;
}
function kioskQrView(staff, stateOf, t) {
  const K = S.kiosk, url = K.code ? new URL(`../clock.html?s=${encodeURIComponent(K.code)}`, location.href).href : '';
  return `<div class="kiosk-qr">
    <div class="kq-card">${url ? `<div class="kq-code" role="img" aria-label="Time clock QR code">${qrSvg(url, { size: 320 })}</div>` : `<div class="kq-code kq-wait">${K.qrErr ? `<p class="err">${esc(K.qrErr)}</p><button type="button" class="btn btn-sm" data-act="kioskMode" data-m="qr">Try again</button>` : '<span class="spinner"></span>'}</div>`}
      <p class="kq-help"><b>Scan with your phone camera</b> when you come in and when you leave. Sign in with your own account if it asks.</p>
      <p class="muted small" id="kq-left">${url ? 'The code changes every 30 seconds, so a photo of it won’t work later.' : ''}</p></div>
    <div class="kq-list"><h2 class="kq-h">Today</h2><ul>${staff.map(b => { const st = stateOf(b), r = S.timeclock.find(x => x.staffId === b.id && x.date === t), sh = shiftOf(b, t, info());
      return `<li class="k-${st}">${av(b)}<span class="kq-who"><b>${esc(b.name)}</b><small>${st === 'in' ? `In since ${fmtTime(r.inHM)}${r.lateMin ? ` · ${r.lateMin} min late` : ''}` : st === 'done' ? `${fmtTime(r.inHM)} – ${fmtTime(r.outHM)}` : sh ? `Starts ${fmtTime(sh.start)}` : 'Day off'}</small></span><i class="kq-dot" aria-hidden="true"></i></li>`; }).join('')}</ul></div>
  </div>`;
}
let qrTimer = 0, qrDue = 0;
async function kioskQr() {
  clearTimeout(qrTimer); const K = S.kiosk; if (!K || K.mode !== 'qr' || location.hash.replace('#', '') !== 'kiosk') return;
  try { const r = await call('clockScreen', {}); K.code = r.s; K.qrErr = ''; qrDue = Date.now() + (r.next || 30e3); qrTimer = setTimeout(kioskQr, (r.next || 30e3) + 300); }
  catch (e) { K.code = ''; K.qrErr = e.message || 'Couldn’t get the code. Check the internet.'; qrTimer = setTimeout(kioskQr, 15e3); }
  if (S.kiosk && S.kiosk.mode === 'qr') render();
}
window.addEventListener('hashchange', () => { if (S.kiosk && S.kiosk.mode === 'qr' && location.hash === '#kiosk') kioskQr(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.kiosk && S.kiosk.mode === 'qr' && location.hash === '#kiosk') kioskQr(); });
setInterval(() => { const el = document.getElementById('kq-left'); if (el && qrDue && S.kiosk && S.kiosk.code) el.textContent = `New code in ${Math.max(0, Math.ceil((qrDue - Date.now()) / 1000))}s · a photo of it won’t work later.`; }, 1000);
setInterval(() => { const c = document.getElementById('kiosk-clock'); if (c) c.textContent = fmtTime(new Date(Date.now() + 8 * 3600e3).toISOString().slice(11, 16)); }, 15000);
let kioskTimer = 0;
const kioskMsg = (m, ms = 6000) => { S.kiosk.msg = m; render(); clearTimeout(kioskTimer); kioskTimer = setTimeout(() => { if (S.kiosk) { S.kiosk.msg = null; schedule(); } }, ms); };
async function kioskSubmit() {
  const K = S.kiosk, who = staffById(K.who); if (!who) return;
  K.busy = true; render();
  try {
    const r = await call('kioskPunch', { staffId: who.id, pin: K.pin });
    const late = r.action === 'in' && r.rec && r.rec.lateMin ? ` · ${r.rec.lateMin} min late` : '';
    Object.assign(K, { who: '', pin: '', busy: false });
    kioskMsg({ ok: true, title: `${r.action === 'in' ? 'Good morning' : 'Thank you'}, ${who.name.split(' ')[0]}!`, sub: `${r.action === 'in' ? 'Timed in' : 'Timed out'} at ${fmtTime((r.rec || {})[r.action === 'in' ? 'inHM' : 'outHM'] || '')}${late}` });
  } catch (e) { Object.assign(K, { pin: '', busy: false }); kioskMsg({ ok: false, title: e.message || 'Couldn’t save. Try again.', sub: who.name }, 5000); }
}

Object.assign(ACT, {
  shiftNew() { shiftModal(false); },
  shiftMine() { shiftModal(true); },
  async shiftDecide(el) {
    const c = (S.shiftChanges || []).find(x => x.id === el.dataset.id); if (!c) return; const v = el.dataset.v;
    if (await patch('shiftChanges', c.id, { status: v, decidedBy: meName(), decidedAt: Date.now() })) {
      logAct('staff', `${v === 'approved' ? 'Approved' : 'Declined'} ${staffName(c.staffId)}'s schedule change: ${changeLine(c)}`);
      if (v === 'approved') { S.shiftChanges = S.shiftChanges.map(x => x.id === c.id ? { ...x, status: v, decidedAt: Date.now() } : x); await syncDates([c.staffId, c.withId]); warnConflicts([c.staffId], [c.date]); }
      toast(v === 'approved' ? 'Approved. The calendar and time clock are updated.' : 'Declined');
    }
  },
  async shiftDel(el) {
    const c = (S.shiftChanges || []).find(x => x.id === el.dataset.id); if (!c || !armed(el)) return;
    if (await del('shiftChanges', c.id)) { logAct('staff', `Removed a schedule change for ${staffName(c.staffId)}: ${changeLine(c)}`); if (c.status === 'approved') { S.shiftChanges = S.shiftChanges.filter(x => x.id !== c.id); await syncDates([c.staffId, c.withId]); } toast('Removed'); }
  },
  reqNew() { requestModal(); },
  async reqDel(el) { if (!armed(el)) return; if (await del('expenseRequests', el.dataset.id)) toast('Request cancelled'); },
  async reqDecide(el) {
    const r = (S.expenseRequests || []).find(x => x.id === el.dataset.id); if (!r) return; const v = el.dataset.v;
    if (v === 'approved') {
      const id = newId(), desc = `${r.desc} · asked by ${r.byName || staffName(r.staffId)}${r.paidFrom === 'own' ? ' (paid back from the drawer)' : ''}`;
      if (!await put('expenses', id, { date: r.date, cat: r.cat, desc, amount: r.amount, method: 'Cash', requestId: r.id, createdAt: Date.now() })) return;
      await patch('expenseRequests', r.id, { status: 'approved', expenseId: id, decidedBy: meName(), decidedAt: Date.now() });
      logAct('money', `Approved ${r.byName || staffName(r.staffId)}'s ${money(r.amount, 1)} expense request: ${r.desc}`);
      toast(r.paidFrom === 'own' ? `Approved. Pay ${r.byName || 'them'} back ${money(r.amount, 1)} from the drawer.` : 'Approved and added to expenses');
    } else if (await patch('expenseRequests', r.id, { status: 'declined', decidedBy: meName(), decidedAt: Date.now() })) { logAct('money', `Declined ${r.byName || staffName(r.staffId)}'s ${money(r.amount, 1)} expense request`); toast('Declined'); }
  },
  kioskMode(el) { const m = ['qr', 'desk'].includes(el.dataset.m) ? el.dataset.m : 'pin'; S.kiosk = { ...(S.kiosk || {}), mode: m, who: '', pin: '', msg: null, qrErr: '' }; if (m !== 'desk') { try { localStorage.setItem('rb-kiosk-mode', m); } catch (_) {} } render(); if (m === 'qr') kioskQr(); },
  async deskPunch() {
    const K = S.kiosk, who = staffById(K.who); if (!who || K.busy) return;
    K.busy = true; render();
    try {
      const r = await call('deskPunch', { staffId: who.id });
      const late = r.action === 'in' && r.rec && r.rec.lateMin ? ` · ${r.rec.lateMin} min late` : '';
      Object.assign(K, { who: '', busy: false });
      kioskMsg({ ok: true, title: `${who.name} timed ${r.action === 'in' ? 'in' : 'out'}`, sub: `at ${fmtTime((r.rec || {})[r.action === 'in' ? 'inHM' : 'outHM'] || '')}${late}` });
    } catch (e) { K.busy = false; kioskMsg({ ok: false, title: e.message || 'Couldn’t save. Try again.', sub: who.name }, 5000); }
  },
  kioskWho(el) { S.kiosk = { ...(S.kiosk || {}), who: el.dataset.id, pin: '', msg: null, busy: false }; render(); },
  kioskCancel() { Object.assign(S.kiosk, { who: '', pin: '' }); render(); },
  kioskKey(el) {
    const K = S.kiosk, k = el.dataset.k; if (!K || K.busy) return;
    if (k === 'back') K.pin = K.pin.slice(0, -1); else if (k === 'clear') K.pin = ''; else if (K.pin.length < 4) K.pin += k;
    render(); if (K.pin.length === 4) kioskSubmit();
  },
  async clockPinSet(el) {
    const f = el.closest('.clock-pin') || document; const a = (f.querySelector('#cp-pin') || {}).value || '', b = (f.querySelector('#cp-pin2') || {}).value || '';
    if (!/^\d{4}$/.test(a)) { toast('The PIN is 4 digits.', 'bad'); return; } if (a !== b) { toast('The two PINs don’t match.', 'bad'); return; }
    el.disabled = true; try { await call('setClockPin', { pin: a, staffId: el.dataset.id || '' }); toast('Time clock PIN saved'); f.querySelectorAll('#cp-pin, #cp-pin2').forEach(x => { x.value = ''; }); } catch (e) { toast(e.message || 'Couldn’t save the PIN.', 'bad'); } el.disabled = false;
  },
});
// typing on a keyboard works on the kiosk too
document.addEventListener('keydown', e => { if (!S.kiosk || !S.kiosk.who || location.hash !== '#kiosk' || e.target.matches('input,textarea,select')) return; if (/^\d$/.test(e.key)) ACT.kioskKey({ dataset: { k: e.key } }); if (e.key === 'Backspace') ACT.kioskKey({ dataset: { k: 'back' } }); if (e.key === 'Escape') ACT.kioskCancel(); });
export const clockPinForm = (staffId, has) => `<div class="stack clock-pin"><p class="muted small">${has ? 'Change' : 'Set'} the 4-digit PIN for the shop’s time clock kiosk${staffId ? '' : '. Don’t use your birthday or 1234'}.</p><div class="fgrid">${field('New PIN', '<input id="cp-pin" type="password" inputmode="numeric" maxlength="4" pattern="[0-9]{4}" autocomplete="off" placeholder="••••">', 'cp-pin')}${field('Type it again', '<input id="cp-pin2" type="password" inputmode="numeric" maxlength="4" pattern="[0-9]{4}" autocomplete="off" placeholder="••••">', 'cp-pin2')}</div><button type="button" class="btn btn-sm" data-act="clockPinSet" data-id="${esc(staffId || '')}">Save PIN</button></div>`;

Object.assign(FORM, {
  async shift(f) {
    const fd = new FormData(f), mine = !!f.dataset.mine, type = String(fd.get('type') || 'extra'), date = String(fd.get('date') || ''), staffId = mine ? (S.me || {}).staffId : String(fd.get('staffId') || '');
    const start = String(fd.get('start') || ''), end = String(fd.get('end') || ''), toDate = type === 'swap' ? String(fd.get('toDate') || '') : '', withId = type === 'cover' ? String(fd.get('withId') || '') : '';
    const b = staffById(staffId); if (!b && !staffId) return modalErr(f, 'Pick who.');
    if (!date) return modalErr(f, 'Pick the day.');
    if (!start || !end || end <= start) return modalErr(f, 'The hours must end after they start.');
    if (type === 'swap' && (!toDate || toDate === date)) return modalErr(f, 'Pick the other day they’ll work.');
    if (type === 'cover' && (!withId || withId === staffId)) return modalErr(f, 'Pick who covers.');
    const usual = b ? usualShift(b, date) : null;
    if (b && type === 'extra' && usual) return modalErr(f, `${b.name} already works on ${fmtDate(date)}. Pick a day off.`);
    if (b && type !== 'extra' && !usual) return modalErr(f, `${b.name} is already off on ${fmtDate(date)}.`);
    const boss = isBoss() && !mine, rec = { staffId, type, date, start, end, toDate, withId, note: String(fd.get('note') || '').trim(), status: boss ? 'approved' : 'requested', by: (S.user && S.user.uid) || '', byName: meName(), at: Date.now(), ...(boss ? { decidedBy: meName(), decidedAt: Date.now() } : {}) };
    const id = newId(); if (!await put('shiftChanges', id, rec)) return;
    logAct('staff', `${boss ? 'Changed' : 'Asked to change'} ${b ? b.name + "'s" : 'their'} schedule: ${changeLine(rec)}`);
    if (boss) { S.shiftChanges = [...(S.shiftChanges || []), { id, ...rec }]; await syncDates([staffId, withId]); warnConflicts([staffId], [date]); }
    closeModal(); toast(boss ? 'Saved. The calendar and time clock are updated.' : 'Request sent to the owner');
  },
  async expReq(f) {
    const fd = new FormData(f), amount = round2(num(fd.get('amount'))), desc = String(fd.get('desc') || '').trim();
    if (!(amount > 0)) return modalErr(f, 'Type the amount.'); if (!desc) return modalErr(f, 'Say what it was for.');
    if (amount > 20000) return modalErr(f, 'That’s a big amount. Ask the owner directly.');
    const rec = { staffId: (S.me || {}).staffId || '', uid: (S.user && S.user.uid) || '', byName: meName(), date: String(fd.get('date') || today()), amount, cat: String(fd.get('cat') || 'Supplies'), desc, paidFrom: fd.get('paidFrom') === 'own' ? 'own' : 'drawer', status: 'requested', at: Date.now() };
    if (await put('expenseRequests', newId(), rec)) { logAct('money', `Asked for a ${money(amount, 1)} expense: ${desc}`); closeModal(); toast('Request sent to the owner'); }
  },
});
Object.assign(TAB_VIEWS, { kiosk: vKiosk });

// Bookings that now fall on the barber's day off (leave, a day swap, a covered shift, or a changed weekly schedule).
export function offConflicts(ids, dates) {
  const t = today();
  return S.appointments.filter(a => a.date >= t && a.barberId && ['booked', 'pending_payment'].includes(a.status) && a.source !== 'walk-in' && (!ids || ids.includes(a.barberId)) && (!dates || dates.includes(a.date)))
    .filter(a => { const b = staffById(a.barberId); return b && (!shiftOf(b, a.date, info()) || (S.leaves || []).some(l => l.staffId === b.id && l.from <= a.date && a.date <= (l.to || l.from))); })
    .sort((x, y) => (x.date + x.time).localeCompare(y.date + y.time));
}
export function conflictsPanel() {
  const list = offConflicts(); if (!list.length) return '';
  return `<section class="panel req-panel"><div class="panel-h"><h2>Bookings on a day off</h2><span class="muted small">The barber is off or on leave that day. Move them to someone else or another time.</span></div><ul class="list">
    ${list.map(a => `<li>${av(staffById(a.barberId))}<div class="grow"><b>${esc(a.name || 'Client')}</b> <span class="muted small">${esc(a.phone || '')}</span><div class="sub">${fmtDate(a.date)} ${fmtTime(a.time)} with ${esc(staffName(a.barberId))} · off that day</div></div><button class="btn btn-sm btn-primary" data-act="editAppt" data-id="${esc(a.id)}">Move</button></li>`).join('')}</ul></section>`;
}
export const warnConflicts = (ids, dates) => { const n = offConflicts(ids, dates).length; if (n) setTimeout(() => toast(`${n} booking${n > 1 ? 's are' : ' is'} on that day off. Move ${n > 1 ? 'them' : 'it'} in Schedule → Bookings on a day off.`, 'bad'), 900); };
