// Dashboard · More on the Overview (owner): bookings for the next 7 days, today hour by hour, how clients paid,
// top services, who's working today, income vs costs for 6 months, stock that's running low, sales by weekday,
// expenses by category, services vs products, average ticket, new vs returning clients, where clients come from,
// no-shows and cancellations, and the busiest hours.
// Every chart has a "View as table" under it, and every number is also in a table or label (never colour alone).
import { DAYS, esc, fmtTime, sum } from '../shared.js';
import { METHODS, S } from './state.js';
import { activeStaff, addDays, apptsOn, av, barChart, chip, fmtDate, hbars, leaveOn, money, netOf, parseYmd, round2, scheduledDay, shortDate, summary, today } from './core.js';
import { clockOf } from './staffapp.js';
import { onOrder, supById } from './stockorders.js';
import { paidIn } from './calc.js';
import { clientKey, heatmap, hourCells } from './reports.js';

const LIVE = ['booked', 'pending_payment', 'waiting', 'inchair', 'done'];
const count = n => String(Math.round(n));
const MONTHS3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function next7() {
  const t = today(), days = Array.from({ length: 7 }, (_, i) => addDays(t, i));
  const bk = days.map((d, i) => ({ key: d, label: i === 0 ? 'Today' : DAYS[parseYmd(d).getDay()], tip: fmtDate(d), match: x => x === d }));
  const online = days.map(d => S.appointments.filter(a => a.date === d && LIVE.includes(a.status) && a.source === 'online').length);
  const other = days.map(d => S.appointments.filter(a => a.date === d && LIVE.includes(a.status) && a.source !== 'online').length);
  const add = a => a.reduce((x, y) => x + y, 0), tot = add(online) + add(other);
  return `<section class="panel"><div class="panel-h"><h2>Bookings, next 7 days</h2><span class="muted small">${tot} booked · ${add(online)} online</span></div>
    ${barChart(bk, [{ name: 'Online', values: online, cls: 's1', fmt: count }, { name: 'Walk-in & phone', values: other, cls: 's2', fmt: count }])}</section>`;
}
function todayByHour() {
  const t = today(), ap = apptsOn(t).filter(a => LIVE.includes(a.status) && a.time), hrs = [];
  for (let h = 9; h <= 20; h++) hrs.push(h);
  const bk = hrs.map(h => ({ key: h, label: fmtTime(`${String(h).padStart(2, '0')}:00`).replace(':00', ''), tip: `${fmtTime(`${String(h).padStart(2, '0')}:00`)} to ${fmtTime(`${String(h + 1).padStart(2, '0')}:00`)}` }));
  const vals = hrs.map(h => ap.filter(a => +a.time.slice(0, 2) === h).length), peak = Math.max(...vals);
  const busiest = peak ? bk[vals.indexOf(peak)].tip : '';
  return `<section class="panel"><div class="panel-h"><h2>Today hour by hour</h2><span class="muted small">${peak ? `Busiest: ${esc(busiest)} (${peak})` : 'Nothing booked yet'}</span></div>
    ${barChart(bk, [{ name: 'Clients starting', values: vals, cls: 's1', fmt: count }])}</section>`;
}
function payMix(m) {
  const rows = METHODS.map(x => ({ label: x, value: round2(sum(m.sales, s => paidIn(s, x))) })).filter(r => r.value > 0);
  if (m.deposits) rows.push({ label: 'Online down payments', value: round2(m.deposits) });
  const tot = sum(rows, r => r.value) || 1;
  rows.sort((a, b) => b.value - a.value).forEach(r => { r.text = `${money(r.value)} · ${Math.round(r.value / tot * 100)}%`; });
  return `<section class="panel"><div class="panel-h"><h2>How clients paid</h2><span class="muted small">This month</span></div>${hbars(rows)}</section>`;
}
function topServices(m) {
  const map = new Map(); m.sales.forEach(s => (s.lines || []).filter(l => l.kind === 'service').forEach(l => { const o = map.get(l.name) || { n: 0, rev: 0 }; o.n += Number(l.qty) || 1; o.rev += (Number(l.price) || 0) * (Number(l.qty) || 1); map.set(l.name, o); }));
  const list = [...map].map(([name, o]) => ({ name, ...o })).sort((a, b) => b.rev - a.rev).slice(0, 6), tot = sum(list, x => x.rev) || 1;
  return `<section class="panel"><div class="panel-h"><h2>Top services</h2><a class="btn btn-sm btn-ghost" href="#reports">Reports</a></div>
    ${list.length ? `<div class="tbl-wrap"><table class="tbl tbl-tight"><caption class="sr">Top services this month</caption><thead><tr><th>Service</th><th class="r">Done</th><th class="r">Sales</th><th class="r">Share</th></tr></thead><tbody>
      ${list.map(x => `<tr><td>${esc(x.name)}</td><td class="r num">${x.n}</td><td class="r num">${money(x.rev)}</td><td class="r num">${Math.round(x.rev / tot * 100)}%</td></tr>`).join('')}</tbody></table></div><p class="muted small">This month</p>` : '<p class="empty">No services rung up this month yet.</p>'}</section>`;
}
function staffToday() {
  const t = today(), ap = apptsOn(t), sales = S.sales.filter(s => s.date === t);
  const rows = activeStaff().map(b => {
    const tc = clockOf(b, t), lv = leaveOn(b, t), on = scheduledDay(b, t), mine = sales.filter(s => s.barberId === b.id), inChair = ap.find(a => a.barberId === b.id && a.status === 'inchair');
    const status = lv ? { kind: 'mute', icon: '☾', label: 'On leave' } : inChair ? { kind: 'info', icon: '✂', label: 'In chair' } : tc && tc.outHM ? { kind: 'mute', icon: '⏏', label: 'Went home' } : tc ? { kind: 'good', icon: '●', label: 'In' } : on ? { kind: 'warn', icon: '!', label: 'Not in yet' } : { kind: 'mute', icon: '–', label: 'Day off' };
    return { b, tc, status, clients: mine.length, sales: round2(sum(mine, netOf)), next: ap.filter(a => a.barberId === b.id && a.status === 'booked').sort((x, y) => x.time.localeCompare(y.time))[0] };
  });
  return `<section class="panel"><div class="panel-h"><h2>Staff today</h2><a class="btn btn-sm btn-ghost" href="#team/clock">Time clock</a></div>
    <div class="tbl-wrap"><table class="tbl tbl-tight"><caption class="sr">Staff today</caption><thead><tr><th>Name</th><th>Status</th><th>Time in</th><th class="r">Clients</th><th class="r">Sales</th><th>Next</th></tr></thead><tbody>
    ${rows.map(r => `<tr><td><span class="row" style="gap:8px;flex-wrap:nowrap">${av(r.b)}<b>${esc(r.b.name)}</b></span></td><td>${chip(r.status)}</td><td class="num small">${r.tc ? esc(fmtTime(r.tc.inHM)) + (r.tc.lateMin ? ` <span class="down">${r.tc.lateMin}m late</span>` : '') : '—'}</td><td class="r num">${r.clients || ''}</td><td class="r num">${r.sales ? money(r.sales) : ''}</td><td class="small">${r.next ? `${esc(fmtTime(r.next.time))} ${esc(r.next.name || '')}` : ''}</td></tr>`).join('')}</tbody></table></div></section>`;
}
function sixMonths() {
  const t = today(); let y = +t.slice(0, 4), mo = +t.slice(5, 7);
  const months = []; for (let i = 0; i < 6; i++) { months.unshift([y, mo]); mo--; if (mo < 1) { mo = 12; y--; } }
  const bk = [], inc = [], cost = [], prof = [];
  months.forEach(([yy, mm]) => {
    const k = `${yy}-${String(mm).padStart(2, '0')}`, last = new Date(Date.UTC(yy, mm, 0)).getUTCDate(), end = `${k}-${String(last).padStart(2, '0')}`;
    const s = summary([`${k}-01`, end < t ? end : t]);
    bk.push({ key: k, label: MONTHS3[mm - 1], tip: `${MONTHS3[mm - 1]} ${yy}${end > t ? ' (so far)' : ''}` });
    inc.push(round2(s.income)); cost.push(round2(s.income - s.profit)); prof.push(s.profit);
  });
  const best = Math.max(...prof), bi = prof.indexOf(best);
  return `<section class="panel"><div class="panel-h"><h2>Income vs costs, 6 months</h2><a class="btn btn-sm btn-ghost" href="#money">Full report</a></div>
    ${barChart(bk, [{ name: 'Income', values: inc, cls: 's1' }, { name: 'Costs (pay, running costs, fees)', values: cost, cls: 's2' }])}
    <p class="muted small">Best month: <b>${esc(bk[bi].tip)}</b>, ${money(best)} profit. Equipment and renovation aren’t counted as costs here.</p></section>`;
}
function lowStock() {
  const low = S.inventory.filter(i => i.stock <= i.reorder).sort((a, b) => (a.stock / Math.max(1, a.reorder)) - (b.stock / Math.max(1, b.reorder))).slice(0, 8);
  return `<section class="panel"><div class="panel-h"><h2>Stock running low</h2><a class="btn btn-sm btn-ghost" href="#stock">Inventory</a></div>
    ${low.length ? `<div class="tbl-wrap"><table class="tbl tbl-tight"><caption class="sr">Stock running low</caption><thead><tr><th>Product</th><th class="r">Left</th><th>Status</th></tr></thead><tbody>
      ${low.map(i => { const sp = i.supplierId && supById(i.supplierId); return `<tr><td>${esc(i.name)}<div class="muted small">${sp ? esc(sp.name) : 'No supplier set'}</div></td><td class="r num nowrap">${i.stock} ${esc(i.unit || '')}<div class="muted small">reorder at ${i.reorder}</div></td><td>${onOrder(i.id) ? chip({ kind: 'info', icon: '⇄', label: 'On order' }) : i.stock <= 0 ? chip({ kind: 'bad', icon: '✕', label: 'Out' }) : chip({ kind: 'warn', icon: '!', label: 'Low' })}</td></tr>`; }).join('')}</tbody></table></div>` : '<p class="empty">Everything is above its reorder level.</p>'}</section>`;
}

// ---------- more trends (Business tab) ----------
// the last 8 weeks, Monday to Sunday, the current week last
function weeks8() {
  const t = today(), dow = (parseYmd(t).getDay() + 6) % 7, mon = addDays(t, -dow);
  return Array.from({ length: 8 }, (_, i) => { const a = addDays(mon, (i - 7) * 7), b = addDays(a, 6); return { key: a, a, b: b > t ? t : b, label: shortDate(a), tip: `Week of ${fmtDate(a)}${b > t ? ' (so far)' : ''}`, match: x => x >= a && x <= b }; });
}
function weekdaySales() {
  const t = today(), from = addDays(t, -55), sales = S.sales.filter(x => x.date >= from && x.date <= t), order = [1, 2, 3, 4, 5, 6, 0];
  const nDays = d => { let n = 0; for (let i = 0; i < 56; i++) if (parseYmd(addDays(from, i)).getDay() === d) n++; return n || 1; };
  const vals = order.map(d => round2(sum(sales.filter(x => parseYmd(x.date).getDay() === d), netOf) / nDays(d)));
  const bk = order.map(d => ({ key: d, label: DAYS[d], tip: `Average ${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d]}` }));
  const best = Math.max(...vals), worst = Math.min(...vals);
  return `<section class="panel"><div class="panel-h"><h2>Sales by day of the week</h2><span class="muted small">Average, last 8 weeks</span></div>
    ${barChart(bk, [{ name: 'Average sales', values: vals, cls: 's1' }])}
    <p class="muted small">Best: <b>${bk[vals.indexOf(best)].tip.replace('Average ', '')}</b> (${money(best)}). Quietest: <b>${bk[vals.indexOf(worst)].tip.replace('Average ', '')}</b> (${money(worst)}).</p></section>`;
}
function newVsReturning() {
  const W = weeks8(), first = new Map();
  [...S.sales].sort((a, b) => a.date.localeCompare(b.date)).forEach(x => { const k = clientKey(x); if (k && !first.has(k)) first.set(k, x.date); });
  const nw = [], ret = [], walk = [];
  W.forEach(w => { const ks = new Set(), anon = S.sales.filter(x => w.match(x.date) && !clientKey(x)).length; S.sales.filter(x => w.match(x.date)).forEach(x => { const k = clientKey(x); if (k) ks.add(k); });
    let n = 0, r = 0; ks.forEach(k => { if (first.get(k) >= w.a) n++; else r++; }); nw.push(n); ret.push(r); walk.push(anon); });
  return `<section class="panel"><div class="panel-h"><h2>New and returning clients</h2><span class="muted small">Per week</span></div>
    ${barChart(W, [{ name: 'Returning', values: ret, cls: 's1', fmt: count }, { name: 'New', values: nw, cls: 's2', fmt: count }])}
    <p class="muted small">Walk-ins without a name or number aren’t counted here (${walk.reduce((a, b) => a + b, 0)} in these 8 weeks).</p></section>`;
}
function avgTicket() {
  const W = weeks8(), vals = W.map(w => { const x = S.sales.filter(s => w.match(s.date)); return x.length ? round2(sum(x, netOf) / x.length) : 0; });
  const tips = W.map(w => { const x = S.sales.filter(s => w.match(s.date)); return x.length ? round2(sum(x, s => s.tip || 0) / x.length) : 0; });
  return `<section class="panel"><div class="panel-h"><h2>Average ticket</h2><span class="muted small">Per client, per week</span></div>
    ${barChart(W, [{ name: 'Average ticket', values: vals, cls: 's1' }, { name: 'Average tip', values: tips, cls: 's2' }])}</section>`;
}
function noShows() {
  const W = weeks8(), ap = d => S.appointments.filter(a => a.date === d);
  const ns = W.map(w => S.appointments.filter(a => w.match(a.date) && a.status === 'noshow').length);
  const cx = W.map(w => S.appointments.filter(a => w.match(a.date) && a.status === 'cancelled').length);
  const booked = W.map(w => S.appointments.filter(a => w.match(a.date) && a.source !== 'walk-in' && a.status !== 'expired').length);
  const tn = ns.reduce((a, b) => a + b, 0), tb = booked.reduce((a, b) => a + b, 0);
  void ap;
  return `<section class="panel"><div class="panel-h"><h2>No-shows and cancellations</h2><span class="muted small">${tb ? `${Math.round(tn / tb * 100)}% no-shows in 8 weeks` : 'Per week'}</span></div>
    ${barChart(W, [{ name: 'No-shows', values: ns, cls: 's2', fmt: count }, { name: 'Cancelled', values: cx, cls: 's1', fmt: count }])}</section>`;
}
function svcVsProd() {
  const t = today(); let y = +t.slice(0, 4), mo = +t.slice(5, 7); const months = [];
  for (let i = 0; i < 6; i++) { months.unshift([y, mo]); mo--; if (mo < 1) { mo = 12; y--; } }
  const bk = [], sv = [], pr = [];
  months.forEach(([yy, mm]) => { const k = `${yy}-${String(mm).padStart(2, '0')}`, x = S.sales.filter(s => s.date.startsWith(k)); bk.push({ key: k, label: MONTHS3[mm - 1], tip: `${MONTHS3[mm - 1]} ${yy}` }); sv.push(round2(sum(x, s => s.svcTotal || 0))); pr.push(round2(sum(x, s => s.prodTotal || 0))); });
  return `<section class="panel"><div class="panel-h"><h2>Services and products</h2><span class="muted small">Sales per month</span></div>
    ${barChart(bk, [{ name: 'Services', values: sv, cls: 's1' }, { name: 'Products', values: pr, cls: 's2' }])}</section>`;
}
function expenseCats(m) {
  const map = new Map(); m.exps.forEach(e => map.set(e.cat || 'Other', (map.get(e.cat || 'Other') || 0) + (e.amount || 0)));
  const rows = [...map].map(([label, value]) => ({ label, value: round2(value) })).sort((a, b) => b.value - a.value).slice(0, 8), tot = sum(rows, r => r.value) || 1;
  rows.forEach(r => { r.text = `${money(r.value)} · ${Math.round(r.value / tot * 100)}%`; });
  return `<section class="panel"><div class="panel-h"><h2>Where money went</h2><span class="muted small">Expenses this month</span></div>${hbars(rows, 's2')}</section>`;
}
function sources(m0) {
  const t = today(), from = t.slice(0, 8) + '01', ap = S.appointments.filter(a => a.date >= from && a.date <= t && a.status !== 'expired');
  const name = a => a.source === 'online' ? 'Online booking' : a.source === 'walk-in' ? 'Walk-in' : a.fromQr ? 'QR code at the shop' : a.source === 'phone' ? 'Phone or message' : 'Added by the front desk';
  const map = new Map(); ap.forEach(a => map.set(name(a), (map.get(name(a)) || 0) + 1));
  const rows = [...map].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value), tot = sum(rows, r => r.value) || 1;
  rows.forEach(r => { r.text = `${r.value} · ${Math.round(r.value / tot * 100)}%`; r.tip = `${r.value} visits`; });
  void m0;
  return `<section class="panel"><div class="panel-h"><h2>Where clients come from</h2><span class="muted small">Visits this month</span></div>${hbars(rows)}</section>`;
}
function busyHeat() {
  const t = today(), r = [addDays(t, -27), t], sales = S.sales.filter(x => x.date >= r[0] && x.date <= t), cells = hourCells(sales, r), hours = [];
  for (let h = 9; h <= 20; h++) hours.push(h);
  const max = Math.max(0, ...cells.flatMap(c => Object.values(c)));
  return `<section class="panel"><div class="panel-h"><h2>Busiest hours</h2><span class="muted small">Average clients per hour, last 4 weeks</span></div>${heatmap(cells, max, hours)}</section>`;
}

export function moreOverview() {
  const t = today(), m = summary([t.slice(0, 8) + '01', t]);
  return `<h2 class="ov-sec">More at a glance</h2>
  <div class="grid2">${next7()}${todayByHour()}</div>
  ${staffToday()}
  <div class="grid2">${payMix(m)}${topServices(m)}</div>
  <div class="grid2">${sixMonths()}${lowStock()}</div>
  <div class="grid2">${weekdaySales()}${expenseCats(m)}</div>
  <div class="grid2">${svcVsProd()}${avgTicket()}</div>
  <div class="grid2">${newVsReturning()}${sources(m)}</div>
  ${noShows()}
  ${busyHeat()}`;
}
void shortDate;
