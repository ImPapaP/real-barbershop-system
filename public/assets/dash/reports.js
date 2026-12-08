// Dashboard · No-show risk, Reports and the forecast.
import { DAYS, DAYS_LONG, esc, fmtTime, pad, phoneKey, sum } from '../shared.js';
import { buildXlsx } from '../xlsx.js';
import { ACT, CHG, FORM, S, TAB_VIEWS } from './state.js';
import { pol, $, addDays, armed, av, barChart, chip, cur, daysIn, del, field, fmtDate, hbars, icon, inR, info, kpi, leaveOn, money, netOf, newId, num, pageHead, parseYmd, patch, periodRange, put, rangeLabel, render, round2, serviceStaff, services, shortDate, staffAll, staffById, staffName, toast, today, ymd } from './core.js';
import { periodBar, saveBlob } from './money.js';
import { stars } from './setup.js';
import { MODAL, closeModal, modalErr, openModal } from './modals.js';
import { logAct, meName } from './access.js';
import { thirteenthOf, advanceModal, cutoffLabel, cutoffOf, cutoffShift, govEE, lockOf, nodeToPng, payslip, printNode, slipFor, slipModal, vPayroll } from './payroll.js';
import { call, db } from '../fb.js';
import { saveInfo } from './forms.js';
import { drawerAdd, drawerDel, methodFields, methodLabel, methodRows, readMethod, readRow, syncHow } from './payout.js';
import { FEATURES, MIN_NOSHOWS, MIN_ROWS, featuresOf, fitNoShow, predict, reasons, scoreForecasts, startOf } from './ml.js';
import { evalPanel } from './survey.js';
import { serviceMarginPanel } from './supplies.js';

// ================= NO-SHOW RISK =================
// From each client's past bookings (not walk-ins): how many they missed. Shown on upcoming bookings so the shop
// can text them to confirm first. Two or more misses and 30%+ of bookings = high; any miss and 20%+ = medium.
export const clientKey = x => x.customerId || phoneKey(x.phone || '') || '';
// The no-show model (dash/ml.js) learns from the shop's finished bookings. It's retrained when bookings change
// or the day changes. Until there's enough history (80 finished bookings, 10 no-shows) the simple rule is used.
export const RISK_HIGH = 0.45, RISK_SOME = 0.25; // chance of a no-show for a High / Some risk tag
let NS = null, nsSig = '';
export function noShowModel() {
  let ns = 0, dn = 0; for (const a of S.appointments) { if (a.status === 'noshow') ns++; else if (a.status === 'done') dn++; }
  const sig = `${today()}|${S.appointments.length}|${ns}|${dn}`;
  if (sig !== nsSig) { nsSig = sig; NS = fitNoShow(S.appointments, clientKey, today(), RISK_SOME); }
  return NS;
}
export function riskOf(a) {
  if (!a || a.source === 'walk-in' || !['booked', 'pending_payment'].includes(a.status) || a.date < today()) return null;
  const k = clientKey(a); if (!k) return null;
  const past = S.appointments.filter(x => x.id !== a.id && x.source !== 'walk-in' && x.date < today() && ['done', 'noshow'].includes(x.status) && clientKey(x) === k).sort((x, y) => startOf(x) - startOf(y));
  const ns = past.filter(x => x.status === 'noshow').length, n = past.length;
  const M = noShowModel();
  if (M.ready) {
    const x = featuresOf(a, past), p = predict(M.model, x), level = p >= RISK_HIGH ? 'high' : p >= RISK_SOME ? 'medium' : null;
    return level ? { ns, n, p, level, why: reasons(M.model, x), model: true } : null;
  }
  if (!ns) return null;
  const rate = ns / n, level = ns >= 2 && rate >= 0.3 ? 'high' : rate >= 0.2 ? 'medium' : null;
  return level ? { ns, n, rate, level } : null;
}
const riskWords = R => R.model ? `${Math.round(R.p * 100)}% chance${R.why.length ? ` · ${R.why.join(', ')}` : ''}` : `missed ${R.ns} of ${R.n}`;
export function riskChip(a) {
  const R = riskOf(a); if (!R) return '';
  if (a.confirmed) return ' ' + chip({ kind: 'good', icon: '✓', label: 'Confirmed by text' });
  return ` <span class="risk risk-${R.level}" title="${R.model ? `No-show model: ${Math.round(R.p * 100)}% chance. Missed ${R.ns} of ${R.n} past bookings.` : `Missed ${R.ns} of their last ${R.n} bookings`}">${R.level === 'high' ? 'High' : 'Some'} no-show risk · ${esc(riskWords(R))}</span><button type="button" class="btn btn-sm btn-ghost risk-btn" data-act="confirmText" data-id="${esc(a.id)}">Text to confirm</button>`;
}
export function confirmModal(a) {
  const sh = info().shop, msg = `Hi ${String(a.name || '').split(' ')[0]}! This is ${sh.name}. Just confirming your booking ${a.date === today() ? 'today' : 'on ' + fmtDate(a.date)} at ${fmtTime(a.time)} with ${staffName(a.barberId)}. Reply YES to confirm, or let us know if you can’t make it. Thank you!`;
  const R = riskOf(a) || { ns: 0, n: 0 };
  const why = R.model ? `The no-show model gives this booking a <b>${Math.round(R.p * 100)}%</b> chance of a no-show${R.why.length ? ` (${esc(R.why.join(', '))})` : ''}. They missed ${R.ns} of ${R.n} past bookings.` : `missed ${R.ns} of their last ${R.n} bookings.`;
  openModal('Text to confirm', `<div class="stack"><p><b>${esc(a.name)}</b> ${R.model ? '· ' : ''}${why} Send a quick text before the visit; if they don’t answer, you can give the slot to a walk-in.</p>
    <div class="field"><label for="cf-msg">Message</label><textarea id="cf-msg" rows="4">${esc(msg)}</textarea></div>
    <p class="muted small">Number: <b>${esc(a.phone || 'none')}</b></p>
    <div class="modal-f"><button type="button" class="btn btn-ghost" data-act="cfCopy">Copy message</button>${a.phone ? `<a class="btn" data-act="cfSms" data-id="${esc(a.id)}" href="sms:${esc(a.phone)}?body=${encodeURIComponent(msg)}">Open in Messages</a>` : ''}<button type="button" class="btn btn-primary" data-act="markConfirmed" data-id="${esc(a.id)}">They confirmed</button></div></div>`);
}

// ================= REPORTS =================
export const prevRange = r => { const n = Math.round((parseYmd(r[1]) - parseYmd(r[0])) / 864e5) + 1; return [addDays(r[0], -n), addDays(r[0], -1)]; };
export const salesIn = r => S.sales.filter(s => inR(s.date, r));
export function reportData(r) {
  const sales = salesIn(r), firstSeen = new Map();
  S.sales.forEach(s => { const k = clientKey(s); if (k && (!firstSeen.has(k) || s.date < firstSeen.get(k))) firstSeen.set(k, s.date); });
  const keys = [...new Set(sales.map(clientKey).filter(Boolean))], returning = keys.filter(k => firstSeen.get(k) < r[0]).length;
  const appts = S.appointments.filter(a => inR(a.date, r) && a.source !== 'walk-in' && ['done', 'noshow'].includes(a.status));
  const ns = appts.filter(a => a.status === 'noshow').length;
  return { sales, total: round2(sum(sales, netOf)), count: sales.length, avg: sales.length ? sum(sales, netOf) / sales.length : 0, keys: keys.length, returning, repeat: keys.length ? returning / keys.length : 0, appts, ns, nsRate: appts.length ? ns / appts.length : 0 };
}
export const pct = v => `${Math.round(v * 100)}%`;
export function dPct(cur, prev, invert) {
  if (!prev) return '<span class="d">no earlier data</span>';
  const p = (cur - prev) / prev * 100, good = invert ? p <= 0 : p >= 0;
  return `<span class="d"><span class="${good ? 'up' : 'down'}">${p >= 0 ? '▲' : '▼'} ${Math.abs(p).toFixed(0)}%</span> vs before</span>`;
}
export function heatmap(cells, max, hours) {
  const dows = [1, 2, 3, 4, 5, 6, 0];
  return `<div class="tbl-wrap"><div class="heat" style="--cols:${hours.length}"><span></span>${hours.map(h => `<span class="hh">${h % 12 || 12}${h < 12 ? 'a' : 'p'}</span>`).join('')}
    ${dows.map(d => `<span class="hd">${DAYS[d]}</span>${hours.map(h => { const v = cells[d][h] || 0, k = max ? v / max : 0; return `<span class="hc" style="--k:${k.toFixed(2)};--m:${(k < 0.5 ? k * 0.6 : 0.6 + (k - 0.5) * 0.8).toFixed(2)}" data-tip="${esc(`${DAYS_LONG[d]} ${fmtTime(pad(h) + ':00')}\nabout ${v.toFixed(1)} client${v === 1 ? '' : 's'}`)}">${v >= 0.5 ? v.toFixed(v < 10 ? 1 : 0) : ''}</span>`; }).join('')}`).join('')}</div></div>
    <div class="heat-key"><span>Quiet</span><i></i><span>Busy</span></div>`;
}
// average clients per hour by weekday, over the range
export function hourCells(sales, r) {
  const occ = Array(7).fill(0); daysIn(r).forEach(d => occ[parseYmd(d).getDay()]++);
  const cells = Array.from({ length: 7 }, () => ({}));
  sales.forEach(s => { if (!s.time) return; const d = parseYmd(s.date).getDay(), h = +s.time.slice(0, 2); cells[d][h] = (cells[d][h] || 0) + 1; });
  cells.forEach((c, d) => Object.keys(c).forEach(h => { c[h] = occ[d] ? c[h] / occ[d] : 0; }));
  return cells;
}
export const shopHours = () => { const hs = info().hours || []; let a = 24, b = 0; hs.forEach(x => { if (x && !x.closed && x.open) { a = Math.min(a, +x.open.slice(0, 2)); b = Math.max(b, +String(x.close || '20:00').slice(0, 2)); } }); if (a >= b) { a = 9; b = 20; } return Array.from({ length: b - a }, (_, i) => a + i); };
export function exportBtns(key) { return `<div class="row exp-btns"><button type="button" class="btn btn-sm btn-ghost" data-act="repCsv" data-k="${key}">CSV</button><button type="button" class="btn btn-sm btn-ghost" data-act="repImg" data-k="${key}">Image</button></div>`; }
export const REP = {}; // CSV rows per section, filled while drawing
export function vReports() {
  const r = periodRange(S.period), pr = prevRange(r), D = reportData(r), P = reportData(pr);
  // barbers
  const barbers = serviceStaff().map(b => { const x = D.sales.filter(s => s.barberId === b.id), keys = [...new Set(x.map(clientKey).filter(Boolean))];
    const fs = new Map(); S.sales.forEach(s => { if (s.barberId === b.id) { const k = clientKey(s); if (k && (!fs.has(k) || s.date < fs.get(k))) fs.set(k, s.date); } });
    const ap = D.appts.filter(a => a.barberId === b.id), ns = ap.filter(a => a.status === 'noshow').length, rated = S.appointments.filter(a => a.barberId === b.id && a.rating && inR(a.date, r));
    return { b, clients: x.length, sales: round2(sum(x, s => (s.svcTotal || 0) - (s.discount || 0))), avg: x.length ? sum(x, netOf) / x.length : 0, repeat: keys.length ? keys.filter(k => fs.get(k) < r[0]).length / keys.length : 0, ns, booked: ap.length, stars: rated.length ? sum(rated, a => a.rating.stars) / rated.length : 0 }; })
    .filter(x => x.clients || x.booked).sort((a, b) => b.sales - a.sales);
  REP.barbers = [['Barber', 'Clients', 'Service sales', 'Average ticket', 'Returning clients %', 'Bookings', 'No-shows', 'No-show %', 'Average stars'], ...barbers.map(x => [x.b.name, x.clients, x.sales, round2(x.avg), Math.round(x.repeat * 100), x.booked, x.ns, x.booked ? Math.round(x.ns / x.booked * 100) : 0, x.stars ? +x.stars.toFixed(1) : ''])];
  // services
  const svcMap = new Map(); D.sales.forEach(s => (s.lines || []).filter(l => l.kind === 'service').forEach(l => { const o = svcMap.get(l.name) || { n: 0, rev: 0 }; o.n += Number(l.qty) || 1; o.rev += (Number(l.price) || 0) * (Number(l.qty) || 1); svcMap.set(l.name, o); }));
  const svcs = [...svcMap].map(([name, o]) => ({ name, ...o })).sort((a, b) => b.rev - a.rev);
  REP.services = [['Service', 'Times done', 'Revenue'], ...svcs.map(x => [x.name, x.n, round2(x.rev)])];
  // busiest
  const hours = shopHours(), cells = hourCells(D.sales, r), max = Math.max(0.0001, ...cells.flatMap(c => Object.values(c)));
  const dayTot = [1, 2, 3, 4, 5, 6, 0].map(d => ({ d, v: sum(Object.values(cells[d]), x => x) }));
  REP.hours = [['Day', ...hours.map(h => fmtTime(pad(h) + ':00'))], ...[1, 2, 3, 4, 5, 6, 0].map(d => [DAYS_LONG[d], ...hours.map(h => +(cells[d][h] || 0).toFixed(2))])];
  // month vs last month
  const ym = today().slice(0, 7), lm = addDays(ym + '-01', -1).slice(0, 7), dim = new Date(+lm.slice(0, 4), +lm.slice(5, 7), 0).getDate();
  const byDom = m => { const a = Array(31).fill(0); S.sales.forEach(s => { if (s.date.slice(0, 7) === m) a[+s.date.slice(8) - 1] += netOf(s); }); return a.map(round2); };
  const cm = byDom(ym), pm = byDom(lm), dToday = +today().slice(8), bk = Array.from({ length: 31 }, (_, i) => ({ key: i, label: String(i + 1), tip: `Day ${i + 1}`, match: () => false }));
  const cmTo = round2(sum(cm.slice(0, dToday), x => x)), pmTo = round2(sum(pm.slice(0, dToday), x => x));
  REP.month = [['Day of month', `This month (${ym})`, `Last month (${lm})`], ...bk.map((b, i) => [i + 1, cm[i], i < dim ? pm[i] : ''])];
  // discounts
  const grp = new Map(); D.sales.filter(s => (s.discount || 0) > 0).forEach(s => { const k = String(s.discountNote || 'Other discount').split(/[:(]/)[0].trim() || 'Other discount'; const o = grp.get(k) || { n: 0, amt: 0, sales: 0 }; o.n++; o.amt += s.discount; o.sales += netOf(s); grp.set(k, o); });
  const disc = [...grp].map(([k, o]) => ({ k, ...o })).sort((a, b) => b.amt - a.amt), couponsGiven = S.customers.flatMap(c => c.coupons || []).filter(cp => inR(ymd(new Date(cp.at || 0)), r)).length;
  REP.discounts = [['Discount', 'Times used', 'Total discount', 'Sales with it'], ...disc.map(x => [x.k, x.n, round2(x.amt), round2(x.sales)])];
  return `${pageHead(rangeLabel(r), 'Reports', '')}
  ${periodBar()}
  <div class="kpis">${kpi('Sales', money(D.total), dPct(D.total, P.total))}${kpi('Clients served', D.count, dPct(D.count, P.count))}${kpi('Average ticket', money(D.avg), dPct(D.avg, P.avg))}${kpi('Returning clients', pct(D.repeat), `<span class="d">${D.returning} of ${D.keys} known clients came before</span>`)}${kpi('No-show rate', pct(D.nsRate), `<span class="d">${D.ns} of ${D.appts.length} bookings · before: ${pct(P.nsRate)}</span>`)}</div>
  ${forecastPanel()}
  ${accuracyPanel()}
  ${chairPanel(D.sales)}
  ${serviceMarginPanel(D.sales)}
  <section class="panel rep" data-rep="month"><div class="panel-h"><h2>This month vs last month</h2>${exportBtns('month')}</div>
    <p class="muted small">Days 1–${dToday}: <b>${money(cmTo)}</b> this month vs <b>${money(pmTo)}</b> last month ${dPct(cmTo, pmTo)}</p>
    ${barChart(bk, [{ name: 'This month', cls: 's1', values: cm }, { name: 'Last month', cls: 's2', values: pm }])}</section>
  <div class="grid2e">
  <section class="panel rep" data-rep="barbers"><div class="panel-h"><h2>Best barbers</h2>${exportBtns('barbers')}</div>${hbars(barbers.slice(0, 8).map(x => ({ label: x.b.name, value: x.sales, tip: `${money(x.sales)} · ${x.clients} clients` })))}</section>
  <section class="panel rep" data-rep="services"><div class="panel-h"><h2>Best services</h2>${exportBtns('services')}</div>${hbars(svcs.slice(0, 8).map(x => ({ label: x.name, value: x.rev, tip: `${money(x.rev)} · done ${x.n}×` })))}</section></div>
  <section class="panel"><div class="panel-h"><h2>Barbers: returning clients and no-shows</h2></div>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Barber</th><th class="r">Clients</th><th class="r">Service sales</th><th class="r">Avg ticket</th><th class="r">Returning</th><th class="r">No-show rate</th><th class="r">Stars</th></tr></thead><tbody>
    ${barbers.map(x => `<tr><td><div class="row" style="flex-wrap:nowrap">${av(x.b)}<b>${esc(x.b.name)}</b></div></td><td class="r">${x.clients}</td><td class="r">${money(x.sales)}</td><td class="r">${money(x.avg)}</td><td class="r">${pct(x.repeat)}</td><td class="r">${x.booked ? `${pct(x.ns / x.booked)} <span class="muted small">(${x.ns}/${x.booked})</span>` : '—'}</td><td class="r">${x.stars ? '★ ' + x.stars.toFixed(1) : '—'}</td></tr>`).join('')}</tbody></table></div></section>
  <section class="panel rep" data-rep="hours"><div class="panel-h"><h2>Busiest hours and days</h2>${exportBtns('hours')}</div>
    <p class="muted small">Average clients started each hour. Busiest day: <b>${DAYS_LONG[dayTot.slice().sort((a, b) => b.v - a.v)[0].d]}</b>. Quietest: <b>${DAYS_LONG[dayTot.slice().sort((a, b) => a.v - b.v)[0].d]}</b>.</p>${heatmap(cells, max, hours)}</section>
  <section class="panel rep" data-rep="discounts"><div class="panel-h"><h2>Coupons, promos and discounts</h2>${exportBtns('discounts')}</div>
    <p class="muted small">${couponsGiven} coupon${couponsGiven === 1 ? '' : 's'} given to clients in this period · ${D.sales.filter(s => s.couponId).length} used at checkout.</p>
    ${disc.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Discount</th><th class="r">Times used</th><th class="r">Total discount</th><th class="r">Sales with it</th></tr></thead><tbody>${disc.map(x => `<tr><td><b>${esc(x.k)}</b></td><td class="r">${x.n}</td><td class="r">${money(x.amt)}</td><td class="r">${money(x.sales)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">No discounts in this period.</p>'}</section>
  ${evalPanel()}`;
}

// ================= FORECAST =================
// See forecastModel below for how each day is predicted. Capacity = barbers working that day × 1 client an hour. 80%+ of capacity = busy, 30% or less = slow.
// Forecast for each weekday: a weighted average of the same weekday over the last 8 weeks (last week counts most,
// each older week 0.7× as much), times a damped recent trend (square root of the last 4 weeks vs the 4 before, per
// day with sales, kept between −10% and +15%). Days with no sales at all (closed, or before records began) are left out.
export const FC_WEEKS = 8, FC_DECAY = 0.7, FC_TREND = 0.5; // tuned on the accuracy check: a damped trend (square root) misses least
export function forecastModel(asOf = today()) {
  const from = addDays(asOf, -FC_WEEKS * 7), win = S.sales.filter(s => s.date >= from && s.date < asOf);
  const byDay = new Map(); win.forEach(s => { const o = byDay.get(s.date) || { n: 0, v: 0, h: {} }; o.n++; o.v += netOf(s); byDay.set(s.date, o); });
  const barberSale = s => { const b = staffById(s.barberId); return !b || (b.role || 'barber') === 'barber'; };
  win.forEach(s => { if (s.time && barberSale(s)) { const o = byDay.get(s.date), h = +s.time.slice(0, 2); o.h[h] = (o.h[h] || 0) + 1; } });
  // trend: average clients per recorded day, last 4 weeks vs the 4 before
  const per = (a, b) => { let n = 0, c = 0; for (let i = a; i <= b; i++) { const o = byDay.get(addDays(asOf, -i)); if (!o) continue; c++; n += o.n; } return c ? n / c : 0; };
  const recent = per(1, 28), before = per(29, 56), trend = before > 0 && recent > 0 ? Math.min(1.15, Math.max(0.9, (recent / before) ** FC_TREND)) : 1;
  const W = Array(7).fill(0), cnt = Array(7).fill(0), rev = Array(7).fill(0), cells = Array.from({ length: 7 }, () => ({}));
  for (let i = 1; i <= FC_WEEKS * 7; i++) {
    const d = addDays(asOf, -i), o = byDay.get(d); if (!o) continue; // a day with no sales at all: closed, or before records began
    const dow = parseYmd(d).getDay(), w = FC_DECAY ** Math.floor((i - 1) / 7);
    W[dow] += w; cnt[dow] += w * o.n; rev[dow] += w * o.v; Object.keys(o.h).forEach(h => { cells[dow][h] = (cells[dow][h] || 0) + w * o.h[h]; });
  }
  cells.forEach((c, d) => Object.keys(c).forEach(h => { c[h] = W[d] ? c[h] / W[d] * trend : 0; }));
  return { trend, cells, clients: cnt.map((n, d) => W[d] ? n / W[d] * trend : 0), sales: rev.map((v, d) => W[d] ? v / W[d] * trend : 0), weeks: FC_WEEKS };
}
export const workingOn = d => serviceStaff().filter(b => b.active !== false && (b.role || 'barber') === 'barber' && (b.days || [0, 1, 2, 3, 4, 5, 6]).includes(parseYmd(d).getDay()) && !leaveOn(b, d)); // barbers: haircuts are most of the demand
export function runs(hours, test) { const out = []; let st = null; hours.forEach((h, i) => { if (test(h)) { if (st === null) st = h; } else if (st !== null) { out.push([st, hours[i - 1] + 1]); st = null; } }); if (st !== null) out.push([st, hours[hours.length - 1] + 1]); return out; }
export const hrLabel = (a, b) => { const f = h => `${h % 12 || 12}${h < 12 ? ' AM' : ' PM'}`; return `${f(a).replace(/ (AM|PM)$/, (a < 12) === (b < 12) ? '' : ' $1')}–${f(b)}`; };
export function forecastPanel() {
  const M = forecastModel(), hours = shopHours(), days = Array.from({ length: 7 }, (_, i) => addDays(today(), i));
  const tips = [];
  const rows = days.map(d => { const dow = parseYmd(d).getDay(), cap = workingOn(d).length || 1, c = M.cells[dow];
    const busy = runs(hours, h => (c[h] || 0) / cap >= 0.8), slow = runs(hours, h => (c[h] || 0) / cap <= 0.3).filter(([a, b]) => b - a >= 2 && b - a <= 4);
    const booked = S.appointments.filter(a => a.date === d && !['cancelled', 'expired', 'noshow'].includes(a.status)).length;
    busy.forEach(([a, b]) => tips.push({ kind: 'busy', d, text: `<b>${DAYS_LONG[dow]} ${hrLabel(a, b)}</b> is usually full: about ${(sum(hours.filter(h => h >= a && h < b), h => c[h] || 0) / (b - a)).toFixed(1)} clients an hour for ${cap} barber${cap === 1 ? '' : 's'}. Add a barber, or avoid giving a day off then.` }));
    if (dow >= 1 && dow <= 4) slow.slice(0, 1).forEach(([a, b]) => tips.push({ kind: 'slow', d, text: `<b>${DAYS_LONG[dow]} ${hrLabel(a, b)}</b> is usually slow. A good time for a promo, breaks or training.` }));
    return { d, dow, cap, clients: M.clients[dow], sales: M.sales[dow], booked, busy };
  });
  // how close the forecast has been: the last 14 days, each forecast only from data before that day
  const back = Array.from({ length: 14 }, (_, i) => addDays(today(), -(i + 1))).map(d => { const m = forecastModel(d), act = S.sales.filter(s => s.date === d).length, f = m.clients[parseYmd(d).getDay()]; return act ? Math.abs(f - act) / act : null; }).filter(v => v !== null);
  const mape = back.length ? sum(back, x => x) / back.length : null;
  REP.forecast = [['Date', 'Expected clients', 'Expected sales', 'Booked so far', 'Barbers working', 'Busy hours'], ...rows.map(x => [x.d, +x.clients.toFixed(1), round2(x.sales), x.booked, x.cap, x.busy.map(([a, b]) => hrLabel(a, b)).join(', ')])];
  return `<section class="panel rep" data-rep="forecast"><div class="panel-h"><h2>Next 7 days forecast</h2>${exportBtns('forecast')}</div>
    ${tips.length ? `<ul class="fc-tips">${tips.sort((x, y) => (x.kind === 'busy' ? 0 : 1) - (y.kind === 'busy' ? 0 : 1)).slice(0, 6).map(t => `<li class="fc-${t.kind}"><span>${t.kind === 'busy' ? '▲' : '▽'}</span><div>${t.text}</div></li>`).join('')}</ul>` : '<p class="muted">No busy or slow stretches expected this week.</p>'}
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Day</th><th class="r">Expected clients</th><th class="r">Expected sales</th><th class="r">Booked so far</th><th class="r">Barbers</th><th>Busy hours</th></tr></thead><tbody>
    ${rows.map(x => `<tr><td class="nowrap"><b>${x.d === today() ? 'Today' : DAYS[x.dow] + ' ' + shortDate(x.d)}</b></td><td class="r">${Math.round(x.clients * 0.85)}–${Math.round(x.clients * 1.15)}</td><td class="r">${money(Math.round(x.sales / 100) * 100)}</td><td class="r">${x.booked}</td><td class="r">${x.cap}</td><td class="small">${x.busy.length ? x.busy.map(([a, b]) => hrLabel(a, b)).join(', ') : '<span class="muted">—</span>'}</td></tr>`).join('')}</tbody></table></div>
    <p class="muted small" style="margin-top:10px">How it works: a weighted average of the same weekday over the last ${M.weeks} weeks (recent weeks count more), adjusted for a damped recent trend (${M.trend >= 1 ? '+' : ''}${Math.round((M.trend - 1) * 100)}% vs the 4 weeks before). Busy = 80%+ of what the barbers working that day can take (one client an hour each).${mape !== null ? ` Over the last 14 days it was off by about <b>${Math.round(mape * 100)}%</b> on average.` : ''}</p></section>`;
}
// ================= PREDICTION ACCURACY =================
// How well the forecast and the no-show model have done, measured on days and bookings they didn't learn from.
// For the owner deciding how much to trust them (and for the capstone write-up: every number here can be exported).
const pctOr = v => v == null ? '—' : `${Math.round(v * 100)}%`;
export function forecastScores(days = 28) {
  const cnt = d => S.sales.filter(s => s.date === d).length;
  const rows = Array.from({ length: days }, (_, i) => addDays(today(), -(i + 1))).map(d => {
    const dow = parseYmd(d).getDay(), last7 = Array.from({ length: 7 }, (_, k) => cnt(addDays(d, -(k + 1))));
    return { d, actual: cnt(d), model: forecastModel(d).clients[dow], lastWeek: last7[6], avg7: sum(last7, x => x) / 7 };
  });
  return { rows, score: scoreForecasts(rows) };
}
// Service timer: how long each barber actually takes in the chair against the time the services are set to take
export function chairPanel(sales) {
  const timed = sales.filter(s => s.chairMins > 0 && s.plannedMins > 0);
  if (!timed.length) return `<section class="panel"><div class="panel-h"><h2>Time in the chair</h2></div><p class="empty">No timed visits in this period yet. The timer starts when a visit is set to “In chair” (or Start in the walk-in queue) and stops at checkout.</p></section>`;
  const rows = serviceStaff().map(b => { const x = timed.filter(s => s.barberId === b.id); if (!x.length) return null; const act = sum(x, s => s.chairMins) / x.length, plan = sum(x, s => s.plannedMins) / x.length; return { b, n: x.length, act, plan, over: x.filter(s => s.chairMins > s.plannedMins + 5).length }; }).filter(Boolean).sort((a, b) => (b.act - b.plan) - (a.act - a.plan));
  return `<section class="panel"><div class="panel-h"><h2>Time in the chair</h2><span class="muted small">${timed.length} timed visits</span></div>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Barber</th><th class="r">Visits timed</th><th class="r">Average time</th><th class="r">Set time</th><th class="r">Difference</th><th class="r">Ran 5+ min over</th></tr></thead><tbody>
    ${rows.map(x => { const d = Math.round(x.act - x.plan); return `<tr><td><div class="row" style="flex-wrap:nowrap">${av(x.b)}<b>${esc(x.b.name)}</b></div></td><td class="r">${x.n}</td><td class="r">${Math.round(x.act)} min</td><td class="r">${Math.round(x.plan)} min</td><td class="r"><span class="${d > 5 ? 'down' : ''}">${d > 0 ? '+' : ''}${d} min</span></td><td class="r">${x.over} of ${x.n}</td></tr>`; }).join('')}
    </tbody></table></div><p class="muted small" style="margin-top:10px">If someone is always over, the service may need more minutes in Shop setup so online bookings don’t overlap.</p></section>`;
}
export function accuracyPanel() {
  const F = forecastScores(), fs = F.score, M = noShowModel();
  const names = { model: 'Our forecast (same weekday, 8 weeks weighted, trend)', lastWeek: 'Guess: same as last week', avg7: 'Guess: average of the last 7 days' };
  const best = ['lastWeek', 'avg7'].map(k => fs[k]).filter(Boolean).sort((a, b) => a.mae - b.mae)[0];
  const gain = fs.model && best && best.mae ? 1 - fs.model.mae / best.mae : null;
  REP.accuracy = [['Section', 'Method', 'Average miss (clients a day)', 'Average % off', 'Days or bookings checked'],
    ...Object.keys(names).filter(k => fs[k]).map(k => ['Forecast', names[k], +fs[k].mae.toFixed(2), +(fs[k].mape * 100).toFixed(1), fs[k].n])];
  let ns = `<p class="muted">The no-show model needs more history first: ${M.rows} finished bookings and ${M.noshows} no-shows so far (it needs ${MIN_ROWS} and ${MIN_NOSHOWS}). Until then the risk tags use the simple rule: missed 2 or more, 30% of the time.</p>`;
  if (M.ready) {
    const E = M.eval, R = M.rule, w = M.model.w.map((v, j) => ({ j, v })).sort((a, b) => Math.abs(b.v) - Math.abs(a.v)), wmax = Math.max(...w.map(x => Math.abs(x.v))) || 1;
    REP.accuracy.push([], ['No-show', 'Method', 'AUC', 'Accuracy', 'Precision', 'Recall', 'Bookings checked'],
      ['No-show', 'Learned model', +E.auc.toFixed(3), +E.accuracy.toFixed(3), E.precision == null ? '' : +E.precision.toFixed(3), E.recall == null ? '' : +E.recall.toFixed(3), M.test],
      ['No-show', 'Old rule', R.auc == null ? '' : +R.auc.toFixed(3), +R.accuracy.toFixed(3), R.precision == null ? '' : +R.precision.toFixed(3), R.recall == null ? '' : +R.recall.toFixed(3), M.test],
      ['No-show', 'Assume everyone comes', 0.5, +M.usual.accuracy.toFixed(3), '', 0, M.test],
      [], ['No-show factor', 'Weight (per standard deviation)', 'Effect'], ...w.map(x => [FEATURES[x.j][1], +x.v.toFixed(3), x.v > 0 ? 'raises risk' : 'lowers risk']));
    ns = `<div class="acc-kpis">
        <div class="kpi"><span>Tells no-shows apart (AUC)</span><b>${E.auc.toFixed(2)}</b><small>0.5 is guessing, 1.0 is perfect. Old rule: ${R.auc == null ? '—' : R.auc.toFixed(2)}</small></div>
        <div class="kpi"><span>No-shows it flagged</span><b>${pctOr(E.recall)}</b><small>${E.tp} of ${E.testNoshows} in the test bookings</small></div>
        <div class="kpi"><span>Flags that were right</span><b>${pctOr(E.precision)}</b><small>${E.tp} of ${E.tp + E.fp} flagged didn't come</small></div>
      </div>
      <div class="acc-grid">
        <div class="tbl-wrap"><table class="tbl"><caption class="sr-only">No-show model compared with the old rule</caption><thead><tr><th>Method</th><th class="r">AUC</th><th class="r">Accuracy</th><th class="r">Precision</th><th class="r">Recall</th></tr></thead><tbody>
          <tr><td><b>Learned model</b></td><td class="r"><b>${E.auc.toFixed(2)}</b></td><td class="r">${pctOr(E.accuracy)}</td><td class="r">${pctOr(E.precision)}</td><td class="r">${pctOr(E.recall)}</td></tr>
          <tr><td>Old rule (missed 2+, 30%)</td><td class="r">${R.auc == null ? '—' : R.auc.toFixed(2)}</td><td class="r">${pctOr(R.accuracy)}</td><td class="r">${pctOr(R.precision)}</td><td class="r">${pctOr(R.recall)}</td></tr>
          <tr><td>Assume everyone comes</td><td class="r">0.50</td><td class="r">${pctOr(M.usual.accuracy)}</td><td class="r">—</td><td class="r">0%</td></tr></tbody></table></div>
        <div><table class="cm" aria-label="Test bookings: what the model said and what happened"><thead><tr><th></th><th scope="col">Didn’t come</th><th scope="col">Came</th></tr></thead><tbody>
          <tr><th scope="row">Flagged</th><td class="cm-ok">${E.tp}</td><td class="cm-no">${E.fp}</td></tr>
          <tr><th scope="row">Not flagged</th><td class="cm-no">${E.fn}</td><td class="cm-ok">${E.tn}</td></tr></tbody></table>
          <p class="muted small">Test bookings, flagged at ${Math.round(M.thr * 100)}% chance or more (the “Some risk” tag).</p></div>
      </div>
      <h3 class="acc-h">What the model learned</h3>
      <ul class="acc-w">${w.map(x => `<li><span>${esc(FEATURES[x.j][1])}</span><i aria-hidden="true"><b class="${x.v > 0 ? 'up' : 'dn'}" style="width:${Math.round(Math.abs(x.v) / wmax * 100)}%"></b></i><em>${Math.abs(x.v) < 0.05 ? 'little effect' : x.v > 0 ? 'raises risk' : 'lowers risk'}</em></li>`).join('')}</ul>
      <p class="muted small">Logistic regression trained on the oldest ${M.train} of ${M.rows} finished bookings and tested on the newest ${M.test} (it never saw those while learning). It retrains by itself as bookings come in. Accuracy alone can look good by guessing “everyone comes”, because most clients do, so AUC and recall matter more here.</p>`;
  }
  return `<section class="panel rep" data-rep="accuracy"><div class="panel-h"><h2>How accurate the predictions are</h2>${exportBtns('accuracy')}</div>
    <h3 class="acc-h">Sales forecast, last 28 days</h3>
    ${fs.model ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Method</th><th class="r">Average miss</th><th class="r">Average % off</th></tr></thead><tbody>
      ${Object.keys(names).filter(k => fs[k]).map(k => `<tr${k === 'model' ? ' class="acc-best"' : ''}><td>${k === 'model' ? `<b>${names[k]}</b>` : names[k]}</td><td class="r">${fs[k].mae.toFixed(1)} clients a day</td><td class="r">${(fs[k].mape * 100).toFixed(0)}%</td></tr>`).join('')}</tbody></table></div>
      <p class="muted small">${gain == null ? '' : gain > 0 ? `The forecast misses by ${Math.round(gain * 100)}% less than the better simple guess. ` : `The forecast isn’t beating a simple guess yet (often the case with little history). `}Each day is predicted only from sales before that day.</p>` : '<p class="muted">Not enough sales yet to check the forecast.</p>'}
    <h3 class="acc-h">No-show model</h3>
    ${ns}</section>`;
}
Object.assign(ACT, {
  cutPrev() { S.cutoff = cutoffShift(S.cutoff, -1); render(); },
  cutNext() { S.cutoff = cutoffShift(S.cutoff, 1); render(); },
  viewSlip(el) { const b = staffById(el.dataset.id); if (b) slipModal(b, el.dataset.c || S.cutoff); },
  // Mark paid: asks how (cash or online), then saves the payslip, the payout and any cash taken from the drawer
  paySlip(el) {
    const b = staffById(el.dataset.id), c = S.cutoff; if (!b) return; const s = payslip(b, c); if (!s.draft) return;
    openModal(`Pay ${b.name}`, `<form class="stack" data-form="paySlip" data-id="${esc(b.id)}" data-c="${esc(c)}"><p>${esc(cutoffLabel(c))} · net pay <b>${money(s.net, 1)}</b></p>${methodFields(b)}<p class="err" id="m-err" hidden></p>
      <div class="modal-f"><button type="button" class="btn btn-ghost" data-act="closeModal">Cancel</button><button class="btn btn-primary" type="submit">Mark paid</button></div></form>`);
    syncHow();
  },
  payAll() {
    const c = S.cutoff, list = staffAll().filter(x => x.active !== false).map(b => ({ b, s: payslip(b, c) })).filter(x => x.s.draft).map(x => ({ b: x.b, net: x.s.net }));
    if (!list.length) { toast('Everyone is already paid'); return; }
    openModal(`Mark all paid · ${cutoffLabel(c)}`, `<form class="stack" data-form="payAll" data-c="${esc(c)}"><p class="muted small">Each person starts with their usual way of being paid (Staff → Edit). Change any row before saving. Total <b>${money(sum(list, x => x.net), 1)}</b>.</p>${methodRows(list)}<p class="err" id="m-err" hidden></p>
      <div class="modal-f"><button type="button" class="btn btn-ghost" data-act="closeModal">Cancel</button><button class="btn btn-primary" type="submit">Mark ${list.length} paid</button></div></form>`, true);
    syncHow();
  },
  async unpaySlip(el) {
    if (lockOf(S.cutoff)) { toast('This payroll is locked. Unlock it first.', 'bad'); return; }
    if (!armed(el)) return; const b = staffById(el.dataset.id), c = S.cutoff, id = `${c}_${b.id}`, was = slipFor(c, b.id);
    if (await del('payslips', id)) { await del('payouts', `ps_${id}`); if (was && was.fromDrawer) await drawerDel(was.paidOn, `ps_${id}`); logAct('money', `Undid ${b.name}'s paid payslip for ${cutoffLabel(c)}`); toast('Payslip back to not paid'); }
  },
  async slipImg(el) { const n = $('#payslip'); if (!n) return; el.disabled = true; try { await nodeToPng(n, `payslip-${el.dataset.c}-${el.dataset.id}.png`); } catch (e) { toast(e.message || 'Couldn’t make the image.', 'bad'); } el.disabled = false; },
  slipPrint(el) { const n = $('#payslip'); if (n) printNode(n, `Payslip ${el.dataset.id} ${el.dataset.c}`); },
  exportPayroll() {
    const c = S.cutoff, rows = [['Name', 'Days', 'Base pay', 'Commission', 'Kept down payments', 'Tips', 'Paid leave days', 'Unpaid leave days', 'Late deductions', 'Cash advance', 'Gross', 'Net pay', 'Status', 'Paid by', 'Reference']];
    staffAll().filter(b => b.active !== false || slipFor(c, b.id)).forEach(b => { const s = payslip(b, c); rows.push([b.name, s.days, s.base, s.comm, s.dep, s.tips, s.paidLeave, s.unpaidLeave, s.fines, round2(sum(s.adv || [], x => x.amount)), s.gross, s.net, s.draft ? 'Not paid' : 'Paid ' + s.paidOn, s.draft ? '' : (s.method || ''), s.draft ? '' : (s.ref || '')]); });
    saveBlob(buildXlsx([{ name: 'Payroll', cols: [18, 7, 11, 11, 12, 9, 10, 10, 11, 11, 11, 11, 14, 13, 16], rows, freeze: 'A2' }]), `payroll-${c}.xlsx`);
  },
  newAdvance() { advanceModal(); },
  pay13(el) {
    const b = staffById(el.dataset.id), y = el.dataset.y; if (!b) return; const t = thirteenthOf(b, y); if (!(t.amount > 0)) return;
    openModal(`13th month · ${b.name}`, `<form class="stack" data-form="pay13" data-id="${esc(b.id)}" data-y="${esc(y)}"><p>${y} 13th month pay: <b>${money(t.amount, 1)}</b></p>${methodFields(b, 'p13')}<p class="err" id="m-err" hidden></p>
      <div class="modal-f"><button type="button" class="btn btn-ghost" data-act="closeModal">Cancel</button><button class="btn btn-primary" type="submit">Mark paid</button></div></form>`);
    syncHow();
  },
  async unpay13(el) { if (!armed(el)) return; const b = staffById(el.dataset.id), y = el.dataset.y, id = `b13_${y}_${b.id}`, p = S.payouts.find(x => x.id === id); if (b && await del('payouts', id)) { if (p && p.fromDrawer) await drawerDel(p.date, id); logAct('money', `Undid ${b.name}'s ${y} 13th month payment`); toast('Back to not paid'); } },
  exp13(el) {
    const y = el.dataset.y, rows = [['Name', `Basic pay earned in ${y}`, '13th month pay', 'Paid on']];
    staffAll().filter(b => !b.no13).forEach(b => { const t = thirteenthOf(b, y), p = S.payouts.find(x => x.bonus13 === `${y}_${b.id}`); if (t.basic || p) rows.push([b.name, t.basic, p ? p.amount : t.amount, p ? p.date : '']); });
    saveBlob(buildXlsx([{ name: '13th month', cols: [18, 20, 16, 14], rows, freeze: 'A2' }]), `13th-month-${y}.xlsx`);
  },
  async expTax(el) {
    const y = el.dataset.y, ids = await privateIds(), cuts = Array.from({ length: 24 }, (_, i) => `${y}-${String(Math.floor(i / 2) + 1).padStart(2, '0')}-${i % 2 + 1}`).filter(x => x <= cutoffOf(today()));
    const months = [...new Set(cuts.map(x => x.slice(0, 7)))], rows = [['Name', 'TIN', 'Minimum wage earner', ...months.map(m => `Tax withheld ${m}`), 'Taxable pay (year so far)', 'SSS/PhilHealth/Pag-IBIG (employee)', 'Tax withheld (year so far)']];
    staffAll().filter(b => b.wtax).forEach(b => { const sl = cuts.map(x => payslip(b, x)); rows.push([b.name, (ids[b.id] || {}).tin || '', b.mwe ? 'Yes' : 'No', ...months.map(m => round2(sum(sl.filter(s => s.cutoff.startsWith(m)), s => s.wtax || 0))), round2(sum(sl, s => (s.base || 0) + (s.comm || 0) + (s.dep || 0) + (s.holidayPay || 0) + (s.otPay || 0) - govEE(s))), round2(sum(sl, s => govEE(s))), round2(sum(sl, s => s.wtax || 0))]); });
    saveBlob(buildXlsx([{ name: 'Withholding tax', cols: [18, 18, 12, ...months.map(() => 14), 18, 18, 16], rows, freeze: 'A2' }]), `withholding-tax-${y}.xlsx`);
  },
  async payLock(el) { if (!armed(el)) return; const c = S.cutoff; if (await put('paylocks', c, { at: Date.now(), by: meName() })) { logAct('money', `Locked payroll for ${cutoffLabel(c)}`); toast(`Payroll for ${cutoffLabel(c)} locked`); } },
  async payUnlock(el) { if (!armed(el)) return; const c = S.cutoff; if (await del('paylocks', c)) { logAct('money', `Unlocked payroll for ${cutoffLabel(c)}`); toast('Payroll unlocked. Lock it again when you’re done.'); } },
  slipEmail(el) { const b = staffById(el.dataset.id); if (b) emailSlip(b, el.dataset.c || S.cutoff); },
  async slipEmailAll(el) { if (!armed(el)) return;
    const c = S.cutoff, list = staffAll().filter(b => slipFor(c, b.id)), to = list.filter(slipTo), skip = list.length - to.length; if (!to.length) { toast('No one with a paid payslip has an email. Add it in Staff → Edit.', 'bad'); return; }
    el.disabled = true; let n = 0; for (const b of to) if (await emailSlip(b, c, true)) n++; el.disabled = false;
    toast(`${n} payslip${n === 1 ? '' : 's'} emailed${skip ? ` · ${skip} without an email` : ''}`);
  },
  async govExport(el) {
    const ids = await privateIds();
    const ym = el.dataset.m, rows = [['Name', 'SSS no.', 'PhilHealth no.', 'Pag-IBIG no.', 'Monthly pay', 'SSS MSC', 'SSS employee', 'SSS employer + EC', 'PhilHealth employee', 'PhilHealth employer', 'Pag-IBIG employee', 'Pag-IBIG employer', 'Total']];
    staffAll().filter(b => b.gov).forEach(b => { const a = payslip(b, `${ym}-1`).gov || {}, z = payslip(b, `${ym}-2`).gov || {}, g = k => round2((a[k] || 0) + (z[k] || 0)); rows.push([b.name, (ids[b.id] || {}).sss || '', (ids[b.id] || {}).philhealth || '', (ids[b.id] || {}).pagibig || '', z.monthPay || a.monthPay || 0, z.msc || a.msc || 0, g('sss'), g('erSss'), g('ph'), g('erPh'), g('hdmf'), g('erHdmf'), round2(['sss', 'erSss', 'ph', 'erPh', 'hdmf', 'erHdmf'].reduce((t, k) => t + g(k), 0))]); });
    saveBlob(buildXlsx([{ name: 'Contributions', cols: [18, 16, 16, 16, 12, 10, 12, 14, 14, 14, 13, 13, 12], rows, freeze: 'A2' }]), `contributions-${ym}.xlsx`);
  },
  async govExpense(el) {
    const ym = el.dataset.m; if (S.expenses.some(e => e.govMonth === ym)) return;
    const er = round2(staffAll().filter(b => b.gov).reduce((t, b) => t + ((payslip(b, `${ym}-1`).gov || {}).er || 0) + ((payslip(b, `${ym}-2`).gov || {}).er || 0), 0));
    if (!(er > 0)) { toast('Nothing to record for this month yet.'); return; }
    if (await put('expenses', newId(), { date: today(), cat: 'Government contributions', kind: 'opex', desc: `Shop’s share of SSS, PhilHealth and Pag-IBIG for ${cutoffLabel(`${ym}-1`).replace(/ \d+–\d+,/, '')}`, amount: er, method: 'Bank transfer', govMonth: ym, createdAt: Date.now() })) { logAct('money', `Recorded the shop’s ${money(er)} share of government contributions for ${ym}`); toast(`${money(er)} recorded as an expense`); }
  },
  async delAdvance(el) { if (!armed(el)) return; const a = S.advances.find(x => x.id === el.dataset.id); if (a && await del('advances', a.id)) { logAct('money', `Deleted ${staffName(a.staffId)}'s ${money(a.amount)} cash advance`); toast('Cash advance deleted'); } },
  confirmText(el) { const a = S.appointments.find(x => x.id === el.dataset.id); if (a) confirmModal(a); },
  async cfCopy() { const t = $('#cf-msg'); try { await navigator.clipboard.writeText(t.value); toast('Message copied'); } catch (_) { t.select(); } },
  cfSms(el) { const a = S.appointments.find(x => x.id === el.dataset.id); if (a) { patch('appointments', a.id, { confirmAsked: Date.now() }); logAct('visit', `Texted ${a.name} to confirm their booking (${fmtDate(a.date)} ${fmtTime(a.time)})`); } },
  async markConfirmed(el) { const a = S.appointments.find(x => x.id === el.dataset.id); if (a && await patch('appointments', a.id, { confirmed: Date.now() })) { logAct('visit', `${a.name} confirmed their booking (${fmtDate(a.date)} ${fmtTime(a.time)})`); closeModal(); toast('Marked as confirmed'); } },
  repCsv(el) { const rows = REP[el.dataset.k]; if (!rows) return; const csv = rows.map(r => r.map(v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(',')).join('\n'); saveBlob(new Blob(['﻿' + csv], { type: 'text/csv' }), `${el.dataset.k}-${periodRange(S.period).join('_')}.csv`); },
  async repImg(el) { const p = el.closest('.rep'); if (!p) return; el.disabled = true; p.classList.add('snap'); try { await nodeToPng(p, `${el.dataset.k}-${today()}.png`); } catch (e) { toast(e.message || 'Couldn’t make the image.', 'bad'); } p.classList.remove('snap'); el.disabled = false; }
});
// saving a paid payslip: the payslip itself, the payout, the drawer note for cash from the drawer, and the email
async function savePaid(b, c, how) {
  const s = payslip(b, c); if (!s.draft) return false;
  const rec = { ...s, draft: false, paidOn: how.paidOn, paidAt: Date.now(), paidBy: meName(), method: how.method, ref: how.ref, fromDrawer: how.fromDrawer }; delete rec.id;
  if (!await put('payslips', `${c}_${b.id}`, rec)) return false;
  await put('payouts', `ps_${c}_${b.id}`, { barberId: b.id, amount: rec.net, date: how.paidOn, note: `Payslip ${cutoffLabel(c)}`, payslip: `${c}_${b.id}`, method: how.method, ref: how.ref, fromDrawer: how.fromDrawer, createdAt: Date.now() });
  if (how.fromDrawer) await drawerAdd(how.paidOn, `ps_${c}_${b.id}`, rec.net);
  if (pol().emailSlips && slipTo(b)) emailSlip(b, c, true);
  return rec;
}
Object.assign(FORM, {
  async paySlip(f) {
    const b = staffById(f.dataset.id), c = f.dataset.c; if (!b) return; if (lockOf(c)) return modalErr(f, 'This payroll is locked. Unlock it first.');
    const how = readMethod(new FormData(f)), rec = await savePaid(b, c, how); if (!rec) return;
    logAct('money', `Paid ${b.name}'s payslip for ${cutoffLabel(c)}: ${money(rec.net, 1)} net by ${methodLabel(how)}${rec.fines ? `, −${money(rec.fines)} late` : ''}${(rec.adv || []).length ? `, −${money(sum(rec.adv, x => x.amount))} cash advance` : ''}${govEE(rec) ? `, −${money(govEE(rec))} SSS/PhilHealth/Pag-IBIG` : ''}`);
    closeModal(); toast(`${b.name}: paid by ${how.method}`);
  },
  async payAll(f) {
    const c = f.dataset.c, fd = new FormData(f); if (lockOf(c)) return modalErr(f, 'This payroll is locked. Unlock it first.');
    const by = {}; let n = 0;
    for (const id of fd.getAll('id')) { const b = staffById(String(id)); if (!b) continue; const how = readRow(fd, b.id); if (await savePaid(b, c, how)) { n++; by[how.method] = (by[how.method] || 0) + 1; } }
    logAct('money', `Marked ${n} payslips paid for ${cutoffLabel(c)} (${Object.entries(by).map(([m, k]) => `${k} by ${m}`).join(', ')})`); closeModal(); toast(`${n} payslip${n === 1 ? '' : 's'} marked paid`);
  },
  async pay13(f) {
    const b = staffById(f.dataset.id), y = f.dataset.y; if (!b) return; const t = thirteenthOf(b, y); if (!(t.amount > 0)) return;
    const how = readMethod(new FormData(f)), id = `b13_${y}_${b.id}`;
    if (await put('payouts', id, { barberId: b.id, amount: t.amount, date: how.paidOn, note: `13th month pay ${y}`, bonus13: `${y}_${b.id}`, basic: t.basic, method: how.method, ref: how.ref, fromDrawer: how.fromDrawer, createdAt: Date.now() })) {
      if (how.fromDrawer) await drawerAdd(how.paidOn, id, t.amount);
      logAct('money', `Paid ${b.name}'s ${y} 13th month pay: ${money(t.amount, 1)} by ${methodLabel(how)}`); closeModal(); toast(`${b.name}: 13th month paid by ${how.method}`);
    }
  },
});
Object.assign(CHG, {
  cutPick(el) { S.cutoff = el.value; render(); },
  async comm13(el) { if (await saveInfo({ policy: { ...(info().policy || {}), comm13: el.checked } })) toast(el.checked ? 'Commission now counts toward the 13th month' : 'Only basic pay counts toward the 13th month'); },
  async slipAuto(el) { if (await saveInfo({ policy: { ...(info().policy || {}), emailSlips: el.checked } })) toast(el.checked ? 'Payslips will be emailed when marked paid' : 'Payslips won’t be emailed automatically'); },
  async govTiming(el) { if (await saveInfo({ policy: { ...(info().policy || {}), govTiming: el.value === 'end' ? 'end' : 'split' } })) toast('Saved. Unpaid payslips use the new setting.'); },
});
// SSS, PhilHealth, Pag-IBIG and TIN numbers (owner only, staffPrivate/)
async function privateIds() { const out = {}; await Promise.all(staffAll().map(b => db.doc(`staffPrivate/${b.id}`).get().then(d => { if (d.exists) out[b.id] = d.data(); }).catch(() => {}))); return out; }
// who gets a payslip by email: the email set in Staff → Edit, or their dashboard sign-in
const slipTo = b => String(b.slipEmail || (b.login && b.login.email) || '').trim();
async function emailSlip(b, c, quiet) {
  const to = slipTo(b); if (!to) { toast(`Add ${b.name}’s email in Staff → Edit first.`, 'bad'); return false; }
  if (!slipFor(c, b.id)) { toast('Mark the payslip paid first.', 'bad'); return false; }
  try { const r = await call('emailPayslip', { cutoff: c, staffId: b.id, email: to }); if (!quiet) toast(r && r.demo ? `Demo: the payslip would be emailed to ${to}` : `Payslip emailed to ${to}`); return true; }
  catch (e) { toast(e.message || 'Couldn’t email the payslip.', 'bad'); return false; }
}
Object.assign(FORM, {
  async advance(f) {
    const fd = new FormData(f), staffId = String(fd.get('staffId') || ''), amt = num(fd.get('amount'));
    if (!staffById(staffId)) return modalErr(f, 'Pick the staff member.'); if (!(amt > 0)) return modalErr(f, 'Enter the amount.');
    const rec = { staffId, amount: round2(amt), date: String(fd.get('date') || today()), parts: Math.max(1, +fd.get('parts') || 1), start: String(fd.get('start') || cutoffOf(today())), note: String(fd.get('note') || '').trim(), at: Date.now(), by: meName() };
    if (await put('advances', newId(), rec)) { logAct('money', `Gave ${staffName(staffId)} a ${money(rec.amount)} cash advance${rec.parts > 1 ? ` (taken back over ${rec.parts} payslips)` : ''}${rec.note ? ` · ${rec.note}` : ''}`); closeModal(); toast('Cash advance saved'); }
  }
});
Object.assign(TAB_VIEWS, { payroll: vPayroll, reports: vReports });
