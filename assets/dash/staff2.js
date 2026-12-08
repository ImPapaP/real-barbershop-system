// Dashboard · Staff and owner extras:
//  - Monthly sales target per barber (Staff → Edit), with a progress bar on their own My day page and on Performance.
//  - Staff → Performance: each barber's month in one table (sales, clients, average ticket, returning clients,
//    no-shows, stars, late days, target).
//  - Staff texts (Staff → Team): which texts go to staff (new booking for them, schedule change answered, payslip
//    ready). Sent by the server (textStaff); each uses one text credit. Off until the owner turns them on.
//  - Dashboard defaults (Shop setup → Access & security): the tab each page opens on, the usual way staff are paid, and
//    how many days back the front desk can change records.
//  - Nightly email summary to the owner (Shop setup → Access & security), sent by the server at 9:30 PM.
import { esc, sum } from '../shared.js';
import { FORM, S } from './state.js';
import { addDays, av, field, info, inR, money, netOf, num, opt, pol, round2, serviceStaff, today, toast } from './core.js';
import { isBoss, logAct } from './access.js';
import { saveInfo } from './forms.js';
import { PAGE_TABS } from './pagetabs.js';
import { PAY_METHODS } from './payout.js';
import { clientKey } from './reports.js';

const monthRange = () => [today().slice(0, 8) + '01', today()];
export function salesOf(b, r = monthRange()) { return round2(sum(S.sales.filter(s => s.barberId === b.id && inR(s.date, r)), s => (s.svcTotal || 0) - (s.discount || 0))); }
export function targetBar(b) {
  const tg = num(b.target); if (!tg) return '';
  const got = salesOf(b), pct = got / tg, dim = new Date(Date.UTC(+today().slice(0, 4), +today().slice(5, 7), 0)).getUTCDate(), day = +today().slice(8), pace = tg * day / dim;
  return `<div class="target"><div class="row" style="justify-content:space-between"><span class="small"><b>${money(got)}</b> of ${money(tg)} this month</span><span class="small ${got >= pace ? 'up' : 'down'}">${got >= tg ? 'Target reached!' : got >= pace ? 'On pace' : `${money(Math.max(0, pace - got))} behind pace`}</span></div><span class="bud-bar" role="img" aria-label="${Math.round(pct * 100)}% of the monthly target"><i class="${pct >= 1 ? 'done' : ''}" style="width:${Math.min(100, Math.round(pct * 100))}%"></i></span></div>`;
}
export function myTargetPanel(b) {
  if (!num(b.target)) return '';
  return `<section class="panel"><div class="panel-h"><h2>My target</h2><span class="muted small">Service sales after discounts</span></div>${targetBar(b)}</section>`;
}

// ---------- Staff → Performance ----------
export function performancePanel() {
  const r = monthRange(), from = r[0];
  const rows = serviceStaff().filter(b => b.active !== false).map(b => {
    const x = S.sales.filter(s => s.barberId === b.id && inR(s.date, r)), keys = [...new Set(x.map(clientKey).filter(Boolean))];
    const first = new Map(); S.sales.forEach(s => { if (s.barberId !== b.id) return; const k = clientKey(s); if (k && (!first.has(k) || s.date < first.get(k))) first.set(k, s.date); });
    const ap = S.appointments.filter(a => a.barberId === b.id && inR(a.date, r) && a.source !== 'walk-in'), ns = ap.filter(a => a.status === 'noshow').length;
    const rated = S.appointments.filter(a => a.barberId === b.id && a.rating && inR(a.date, r));
    const lates = (S.timeclock || []).filter(t => t.staffId === b.id && inR(t.date, r) && t.lateMin && !t.waived).length;
    return { b, sales: salesOf(b, r), clients: x.length, avg: x.length ? sum(x, netOf) / x.length : 0, ret: keys.length ? keys.filter(k => first.get(k) < from).length / keys.length : 0, ns, booked: ap.length, stars: rated.length ? sum(rated, a => a.rating.stars) / rated.length : 0, nr: rated.length, lates, tips: round2(sum(x, s => s.tip || 0)) };
  }).sort((a, b) => b.sales - a.sales);
  return `<section class="panel"><div class="panel-h"><h2>Performance this month</h2><span class="muted small">Set targets in Staff → Edit</span></div>
    ${rows.length ? `<div class="tbl-wrap"><table class="tbl perf-tbl"><caption class="sr">Performance this month</caption><thead><tr><th>Barber</th><th class="r">Service sales</th><th class="r">Clients</th><th class="r">Average ticket</th><th class="r">Returning</th><th class="r">No-shows</th><th class="r">Stars</th><th class="r">Late days</th><th>Target</th></tr></thead><tbody>
      ${rows.map(x => `<tr><td><div class="row" style="flex-wrap:nowrap;gap:8px">${av(x.b)}<b>${esc(x.b.name)}</b></div></td><td class="r num"><b>${money(x.sales)}</b>${x.tips ? `<div class="muted small">+ ${money(x.tips)} tips</div>` : ''}</td><td class="r num">${x.clients}</td><td class="r num">${money(x.avg)}</td><td class="r num">${Math.round(x.ret * 100)}%</td><td class="r num ${x.booked && x.ns / x.booked > 0.15 ? 'down' : ''}">${x.ns}${x.booked ? ` <span class="muted small">(${Math.round(x.ns / x.booked * 100)}%)</span>` : ''}</td><td class="r num">${x.stars ? `${x.stars.toFixed(1)}★ <span class="muted small">(${x.nr})</span>` : '—'}</td><td class="r num ${x.lates > 2 ? 'down' : ''}">${x.lates}</td><td style="min-width:180px">${targetBar(x.b) || '<span class="muted small">No target</span>'}</td></tr>`).join('')}</tbody></table></div>
      <p class="muted small">Returning = clients this month who had come to this barber before. No-shows count bookings only, not walk-ins.</p>` : '<p class="empty">No barbers yet.</p>'}</section>`;
}

// ---------- Staff → Team: texts to staff ----------
const ST = () => ({ booking: false, schedule: false, payslip: false, ...(pol().staffTexts || {}) });
export function staffTextsPanel() {
  const t = ST(), withPhone = serviceStaff().filter(b => b.active !== false && b.phone && b.textMe !== false).length;
  return `<section class="panel"><div class="panel-h"><h2>Texts to staff</h2><span class="muted small">${withPhone} staff with a phone number</span></div>
    <form class="stack" data-form="staffTexts"><p class="muted small" style="max-width:72ch">Each text uses one Semaphore credit. Staff can be left out one by one in Staff → Edit.</p>
      <label class="check"><input type="checkbox" name="booking" ${t.booking ? 'checked' : ''}> A booking is made for them, moved to them, or cancelled</label>
      <label class="check"><input type="checkbox" name="schedule" ${t.schedule ? 'checked' : ''}> Their schedule change request is approved or declined</label>
      <label class="check"><input type="checkbox" name="payslip" ${t.payslip ? 'checked' : ''}> Their payslip is marked paid</label>
      <div class="row"><button class="btn btn-sm btn-primary" type="submit">Save</button></div></form></section>`;
}

// ---------- Shop setup → Access & security: dashboard defaults and the nightly email ----------
export function defaultsPanel() {
  const P = pol(), D = P.defaultTabs || {}, names = { overview: 'Overview', schedule: 'Schedule', team: 'Staff', clients: 'Clients', money: 'Income & expenses', payroll: 'Payroll', reports: 'Reports', website: 'Website', setup: 'Shop setup' };
  return `<section class="panel"><div class="panel-h"><h2>Dashboard defaults</h2></div>
    <form class="stack" data-form="dashDefaults">
      <fieldset class="field"><legend>The tab each page opens on</legend><div class="fgrid three">${Object.entries(PAGE_TABS).filter(([k]) => names[k]).map(([k, T]) => field(names[k], `<select id="df-${k}" name="tab_${k}">${opt('', `${T[0][1]} (first)`, !D[k])}${T.slice(1).map(([id, l]) => opt(id, l, D[k] === id)).join('')}</select>`, 'df-' + k)).join('')}</div>
        <p class="hint">Each device still remembers the last tab used on a page while the dashboard is open.</p></fieldset>
      <div class="fgrid">${field('Usual way staff are paid (when not set per person)', `<select id="df-pay" name="payBy">${PAY_METHODS.map(m => opt(m, m, (P.payBy || 'Cash') === m)).join('')}</select>`, 'df-pay')}${field('Front desk can change records up to (days back)', `<input id="df-days" name="editDays" type="number" min="0" max="365" value="${esc(P.editDays ?? '')}" placeholder="No limit">`, 'df-days')}</div>
      <p class="hint">With a limit, the front desk can’t edit or delete sales, expenses, time records or leave older than that. The owner always can (and a locked payroll still blocks everyone).</p>
      <label class="check"><input type="checkbox" name="nightEmail" ${P.nightEmail ? 'checked' : ''}> Email the owner a summary every night at 9:30 PM</label>
      ${field('Owner’s email for the summary', `<input id="df-em" name="ownerEmail" type="email" maxlength="120" value="${esc((info().shop || {}).ownerEmail || '')}" placeholder="owner@email.com">`, 'df-em')}
      <div class="row"><button class="btn btn-sm btn-primary" type="submit">Save defaults</button></div></form></section>`;
}
// the front desk's edit window (used by guardLock)
export function tooOld(d) {
  const n = pol().editDays; if (n == null || n === '' || isBoss()) return false;
  return d < addDays(today(), -Number(n));
}

Object.assign(FORM, {
  async staffTexts(f) {
    const fd = new FormData(f), t = { booking: fd.has('booking'), schedule: fd.has('schedule'), payslip: fd.has('payslip') };
    if (await saveInfo({ policy: { ...(info().policy || {}), staffTexts: t } })) { logAct('price', `Texts to staff: ${Object.entries(t).filter(([, v]) => v).map(([k]) => k).join(', ') || 'all off'}`); toast('Saved'); }
  },
  async dashDefaults(f) {
    const fd = new FormData(f), tabs = {}; for (const [k, v] of fd.entries()) if (k.startsWith('tab_') && v) tabs[k.slice(4)] = String(v);
    const days = String(fd.get('editDays') || '').trim(), em = String(fd.get('ownerEmail') || '').trim();
    if (em && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) { toast('Check the email address.', 'bad'); return; }
    const pol2 = { ...(info().policy || {}), defaultTabs: tabs, payBy: PAY_METHODS.includes(String(fd.get('payBy'))) ? String(fd.get('payBy')) : 'Cash', editDays: days === '' ? null : Math.max(0, Math.min(365, Math.round(num(days)))), nightEmail: fd.has('nightEmail') };
    if (await saveInfo({ policy: pol2, shop: { ...(info().shop || {}), ownerEmail: em } })) { logAct('price', 'Changed the dashboard defaults'); toast('Defaults saved'); }
  },
});
