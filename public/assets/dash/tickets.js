// Dashboard · Today's tickets: one card per client still to ring up today (booked, waiting, in chair, walk-ins).
// Tap a card → Checkout opens with that visit already filled in (client, barber, services, down payment, promo);
// everything on the ticket can still be changed before charging. Shown on Checkout and Overview.
import { esc, fmtTime, withOption } from '../shared.js';
import { ACT, APPT, S } from './state.js';
import { apptsOn, armed, av, depositPaid, money, render, staffById, staffName, svcById, today } from './core.js';

const OPEN = ['inchair', 'waiting', 'booked', 'pending_payment'];
const ORDER = { inchair: 0, waiting: 1, booked: 2, pending_payment: 3 };
const estimate = a => (a.serviceIds || []).map(svcById).filter(Boolean).map(s => withOption(s, a.options)).reduce((t, s) => t + (Number(s.price) || 0), 0);
const svcText = a => (a.serviceIds || []).map(svcById).filter(Boolean).map(s => s.name).join(' + ') || (a.source === 'setmore' ? a.extTitle || 'Setmore booking' : 'No service picked');

export function todayTickets({ where = 'checkout' } = {}) {
  const all = apptsOn(today()), list = all.filter(a => OPEN.includes(a.status) && !a.saleId && !a.groupOf)
    .sort((x, y) => (ORDER[x.status] - ORDER[y.status]) || String(x.time || '').localeCompare(String(y.time || '')));
  const done = all.filter(a => a.status === 'done').length, cur = S.pos && S.pos.apptId;
  const head = `<div class="panel-h"><h2>Today’s tickets</h2><span class="muted small">${list.length ? `${list.length} to ring up` : 'Nobody waiting'}${done ? ` · ${done} done` : ''}</span></div>`;
  if (!list.length) return where === 'overview' ? '' : `<section class="panel tix-panel">${head}<p class="muted small" style="margin:0">Bookings and walk-ins for today show here. Tap one to fill in the ticket.</p></section>`;
  return `<section class="panel tix-panel">${head}<div class="tix" role="list">${list.map(a => {
    const st = APPT[a.status] || APPT.booked, dep = depositPaid(a), est = estimate(a), b = a.barberId ? staffById(a.barberId) : null;
    const when = a.source === 'walk-in' ? `Walk-in${a.queueNo ? ' #' + esc(a.queueNo) : ''}` : fmtTime(a.time);
    return `<button type="button" role="listitem" class="tix-card s-${esc(a.status)}${cur === a.id ? ' on' : ''}" data-act="tixPick" data-id="${esc(a.id)}" aria-label="Ring up ${esc(a.name || 'walk-in')}, ${esc(when)}">
      <span class="tix-top"><b class="tix-time">${when}</b><span class="tix-st">${esc(st.label)}</span></span>
      <span class="tix-name">${esc(a.name || 'Walk-in')}</span>
      <span class="tix-svc">${esc(svcText(a))}</span>
      <span class="tix-foot"><span class="tix-bar">${b ? av(b) : ''}${esc(a.barberId ? staffName(a.barberId) : 'Any barber')}</span><span class="tix-amt">${est ? money(Math.max(0, est - dep)) : ''}${dep ? `<small>${money(dep)} paid</small>` : ''}</span></span>
      ${a.source === 'setmore' ? '<span class="tix-src">Setmore</span>' : ''}
    </button>`; }).join('')}</div>${where === 'overview' ? '' : '<p class="muted small tix-hint">Tap a ticket to fill in checkout. You can still change anything before charging.</p>'}</section>`;
}

// Tap a ticket: fill checkout with that visit. If another ticket is half-done, ask first (it can be held instead).
ACT.tixPick = el => {
  const p = S.pos, id = el.dataset.id;
  if (p && p.apptId === id) { document.getElementById('pos-ticket')?.focus(); return; }
  if (p && (p.lines.length || p.name) && !armed(el)) return;
  const onCheckout = location.hash.startsWith('#checkout');
  ACT.checkoutAppt({ dataset: { id } });
  if (onCheckout) { render(); setTimeout(() => { const t = document.getElementById('pos-ticket'); if (t) { t.focus({ preventScroll: true }); if (innerWidth < 900) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }, 40); }
};
