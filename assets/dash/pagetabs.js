// Dashboard · Tabs inside a page. Long pages (Payroll, Income & expenses, Staff, Reports, Website, Shop setup,
// Overview) show one group of panels at a time instead of one long scroll, like MERS.
// The address says which tab is open: #payroll/gov. Opening #payroll alone goes back to the tab last used there.
// Each tab lists the panel headings it holds (the start of the heading is enough). A panel that isn't listed lands
// on the first tab, so nothing can disappear. Toolbars, banners and the page header stay on every tab.
import { esc } from '../shared.js';
import { S } from './state.js';
import { info, today } from './core.js';
import { billsDue } from './money2.js';

const pending = (list, k = 'status') => (list || []).filter(x => x[k] === 'requested').length;
// [id, label, panel headings, options]  options: kpis (show the summary cards here), badge()
export const PAGE_TABS = {
  overview: [
    ['today', 'Today', ['GCash screenshots', 'Needs attention', 'Today’s chairs', 'Text to confirm', 'Staff today', 'Today hour by hour', 'Stock running low'], { kpis: true }],
    ['business', 'Business', ['Sales, last 14 days', 'This month', 'Barbers this week', 'Bookings, next 7 days', 'How clients paid', 'Top services', 'Income vs costs', 'Sales by day of the week', 'Where money went', 'Services and products', 'Average ticket']],
    ['clients', 'Clients & busy times', ['New and returning clients', 'Where clients come from', 'No-shows and cancellations', 'Busiest hours']],
  ],
  team: [
    ['people', 'Team', ['Team members', 'Texts to staff']],
    ['pay', 'Pay', ['Pay and commissions']],
    ['rules', 'Pay plans', ['How each person is paid', 'Pay vs what each person brings in']],
    ['clock', 'Time clock', ['Time in and out']],
    ['schedule', 'Schedule & leave', ['Schedule changes', 'Leave'], { badge: () => pending(S.shiftChanges) }],
    ['payouts', 'Payouts', ['Payout history']],
    ['perf', 'Performance', ['Performance this month']],
  ],
  schedule: [
    ['list', 'Day list', ['Paid, but the slot was taken', 'Bookings on a day off', 'GCash screenshots']],
    ['calendar', 'Calendar', ['Calendar']],
    ['queue', 'Walk-in queue', ['Walk-in queue', 'Waitlist'], { badge: () => (S.appointments || []).filter(a => a.date === today() && a.status === 'waiting').length }],
    ['who', 'Who’s in', ['Who’s in']],
    ['check', 'Day check', ['Day check']],
  ],
  clients: [
    ['all', 'All clients', [], { kpis: true }],
    ['birthdays', 'Birthdays', ['Birthdays coming up']],
    ['trim', 'Due for a trim', ['Due for a trim']],
  ],
  money: [
    ['summary', 'Summary', ['Income vs expenses', 'Payments received', 'Top services', 'Where money went', 'Breakdown'], { kpis: true }],
    ['sales', 'Sales', ['Sales', 'Sale fixes to approve'], { badge: () => pending(S.saleEdits) }],
    ['expenses', 'Expenses', ['Expenses', 'Expense requests', 'Budget this month'], { badge: () => pending(S.expenseRequests) }],
    ['bills', 'Bills', ['Monthly bills', 'Text credits'], { badge: () => billsDue().length }],
    ['tax', 'Fees & tax', ['Fees & tax']],
  ],
  payroll: [
    ['slips', 'Payslips', ['Payslips'], { kpis: true }],
    ['gov', 'Contributions', ['Contributions to remit']],
    ['holidays', 'Holidays & rates', ['Holidays for pay']],
    ['13th', '13th month', ['13th month']],
    ['vale', 'Loans & debts', ['Loans and other debts', 'Cash advances']],
  ],
  reports: [
    ['forecast', 'Forecast', ['Next 7 days forecast', 'How accurate the predictions are'], { kpis: true }],
    ['sales', 'Sales & services', ['This month vs last month', 'Best services', 'What each service leaves', 'Time in the chair', 'Coupons, promos and discounts'], { kpis: true }],
    ['barbers', 'Barbers & clients', ['Best barbers', 'Barbers: returning clients', 'Busiest hours and days'], { kpis: true }],
    ['eval', 'Evaluation', ['System evaluation']],
  ],
  website: [
    ['home', 'Homepage', ['Homepage photo', 'Announcement bar', 'Promos & events', 'Team photos']],
    ['photos', 'Photos', ['Fresh from the chair', 'Facebook photos']],
    ['reviews', 'Reviews & ratings', ['Ratings from customers', 'Reviews', 'Star rating']],
    ['faq', 'FAQ', ['Questions (FAQ)']],
  ],
  setup: [
    ['shop', 'Shop & hours', ['Shop details', 'Opening hours', 'Holidays and special days']],
    ['booking', 'Booking & services', ['Online booking rules', 'Services & prices', 'Promo codes', 'Packages']],
    ['payments', 'Payments & tax', ['Payments & tax', 'Checkout extras']],
    ['access', 'Access & security', ['Who can use this dashboard', 'Owner PIN', 'Time clock', 'Two-step sign-in', 'Dashboard defaults']],
    ['data', 'Import & backup', ['Bookings from Setmore', 'Import from Excel', 'Backups']],
  ],
};

const norm = s => String(s || '').toLowerCase().replace(/[’']/g, '').replace(/\s+/g, ' ').trim();
const tabsOf = page => PAGE_TABS[page] || null;
// which tab of a page holds a panel heading ('' when the page has no tabs)
export function tabFor(page, heading) {
  const T = tabsOf(page); if (!T) return '';
  const h = norm(heading), hit = T.find(([, , heads]) => heads.some(x => h.startsWith(norm(x))));
  return (hit || T[0])[0];
}
export const subOfHash = () => (location.hash.split('/')[1] || '').replace(/[^a-z0-9-]/gi, '');
// the open tab: from the address, else the one last used on this page, else the first
export function curSub(page) {
  const T = tabsOf(page); if (!T) return '';
  const want = subOfHash(), mem = (S.subMem = S.subMem || {});
  const def = ((info().policy || {}).defaultTabs || {})[page], id = T.some(t => t[0] === want) ? want : T.some(t => t[0] === mem[page]) ? mem[page] : T.some(t => t[0] === def) ? def : T[0][0];
  mem[page] = id; return id;
}
export const subHref = (page, id) => `#${page}/${id}`;
export function tabBar(page, label) {
  const T = tabsOf(page); if (!T) return '';
  const cur = curSub(page);
  return `<nav class="page-tabs" aria-label="${esc(label)} sections"><div class="pt-in">${T.map(([id, l, , o = {}]) => { const n = o.badge ? o.badge() : 0; return `<a href="${subHref(page, id)}" class="pt"${id === cur ? ' aria-current="page"' : ''}>${esc(l)}${n ? `<span class="badge" aria-label="${n} waiting">${n}</span>` : ''}</a>`; }).join('')}</div></nav>`;
}
// keep only the open tab's panels in a page's HTML
export function tabify(page, html, label) {
  const T = tabsOf(page); if (!T) return html;
  const cur = curSub(page), def = T.find(t => t[0] === cur), first = T[0][0];
  const tpl = document.createElement('template'); tpl.innerHTML = html;
  const root = tpl.content, headOf = el => { const h = el.querySelector('h2'); return h ? h.textContent : ''; };
  const keepPanel = el => tabFor(page, headOf(el)) === cur;
  let barAt = null;
  [...root.children].forEach(el => {
    const c = el.classList;
    if (el.matches('header.page-head')) { barAt = el; return; }
    if (c.contains('toolbar') || c.contains('banner') || c.contains('lock-banner') || c.contains('seg') || c.contains('elev-banner')) return;
    if (c.contains('ov-sec')) { el.remove(); return; }
    if (c.contains('kpis')) { if (!(def[3] && def[3].kpis)) el.remove(); return; }
    if (el.matches('section.panel')) { if (!keepPanel(el)) el.remove(); return; }
    if (/\bgrid(2|3|2e)?\b/.test(el.className)) {
      [...el.children].forEach(p => { if (p.matches('section, .panel') && !keepPanel(p)) p.remove(); });
      if (!el.children.length) el.remove(); else if (el.children.length === 1) c.add('grid-one');
      return;
    }
    if (cur !== first) el.remove(); // anything else belongs with the first tab
  });
  if (![...root.children].some(el => el.matches('section.panel, .panel, [class*=grid], .kpis, .pos'))) { const e = document.createElement('section'); e.className = 'panel'; e.innerHTML = `<p class="empty">Nothing here right now.</p>`; root.appendChild(e); }
  const bar = document.createElement('div'); bar.innerHTML = tabBar(page, label);
  if (barAt) barAt.after(bar.firstElementChild); else root.prepend(bar.firstElementChild);
  return tpl.innerHTML;
}
// links in the side menu under the open page
export function navSubs(page) {
  const T = tabsOf(page); if (!T) return '';
  const cur = curSub(page);
  return `<div class="nav-subs">${T.map(([id, l, , o = {}]) => { const n = o.badge ? o.badge() : 0; return `<a href="${subHref(page, id)}" class="nav-sub"${id === cur ? ' aria-current="true"' : ''}><span class="lbl">${esc(l)}</span>${n ? `<span class="badge" aria-hidden="true">${n}</span>` : ''}</a>`; }).join('')}</div>`;
}
