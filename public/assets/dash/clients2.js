// Dashboard · Client extras:
//  - Text a group: one message to everyone due for a trim, the regulars, birthdays this week, clients not back in
//    45+ days, a tag, or everyone with a number. Shows how many get it and how many text credits it uses, asks first,
//    and sends from the server (textGroup). Clients who turned off reminder texts are skipped.
//  - Tags and preferences on each client (usual cut, preferred barber, allergies), shown at checkout.
//  - Packages: sell a bundle (e.g. 5 haircuts for the price of 4) at checkout; it's kept on the client and each visit
//    uses one. info.packages [{ id, name, serviceId, uses, price, days, active }];
//    customers/{id}.packages [{ id, pkgId, name, serviceId, total, left, price, bought, expires, saleId }].
import { esc } from '../shared.js';
import { ACT, CHG, FORM, S } from './state.js';
import { addDays, custStats, field, fmtDate, info, matchCustomer, money, newId, num, opt, patch, pol, render, round2, services, serviceStaff, staffName, today, toast } from './core.js';
import { closeModal, modalErr, openModal } from './modals.js';
import { logAct } from './access.js';
import { saveInfo } from './forms.js';
import { call } from '../fb.js';
import { dueForTrim } from './clients.js';

export const TAG_PRESETS = ['VIP', 'Regular', 'Kids', 'Senior', 'Student', 'PWD', 'Sensitive scalp', 'Allergy', 'Prefers quiet'];
export const tagsOf = c => (c && c.tags) || [];

// ---------- text a group ----------
function groups() {
  const st = custStats(), t = today(), soon = addDays(t, 7);
  const bdayIn = c => { if (!c.birthday) return false; const [m, d] = c.birthday.split('-').slice(-2); for (let i = 0; i <= 7; i++) { const x = addDays(t, i); if (x.slice(5) === `${m}-${d}`) return true; } return false; };
  const tags = [...new Set(S.customers.flatMap(tagsOf))].sort();
  return [
    ['trim', 'Due for a trim', dueForTrim(st).map(x => x.c)],
    ['regular', 'Regulars', S.customers.filter(c => (st[c.id] || {}).visits >= (pol().regularVisits || 3))],
    ['bday', 'Birthday in the next 7 days', S.customers.filter(bdayIn)],
    ['lapsed', 'Not back in 45+ days', S.customers.filter(c => (st[c.id] || {}).last && st[c.id].last < addDays(t, -45))],
    ...tags.map(tg => ['tag:' + tg, `Tagged “${tg}”`, S.customers.filter(c => tagsOf(c).includes(tg))]),
    ['all', 'Everyone with a number', S.customers],
  ].map(([k, l, list]) => [k, l, list.filter(c => c.phone && !c.noReminders)]);
  void soon;
}
const credits = msg => Math.max(1, Math.ceil(String(msg || '').length / 160));
export function groupTextModal(key) {
  const G = groups(), g = G.find(x => x[0] === key) || G.find(x => x[2].length) || G[0], shop = (info().shop || {}).name || 'REAL Barbers';
  const draft = S.gtMsg ?? `${shop}: Hi {name}! It's been a while. Book your next cut at ${location.origin.includes('localhost') ? 'our website' : (info().shop || {}).site || 'our website'} or reply to this number.`;
  openModal('Text a group', `<form class="stack" data-form="groupText">
    ${field('Send to', `<select id="gt-g" name="group" data-change="gtGroup">${G.map(([k, l, list]) => opt(k, `${l} (${list.length})`, k === g[0])).join('')}</select>`, 'gt-g')}
    ${field('Message', `<textarea id="gt-m" name="msg" rows="4" maxlength="480" data-bind="gtMsg">${esc(draft)}</textarea>`, 'gt-m')}
    <p class="hint" id="gt-info">${g[2].length} client${g[2].length === 1 ? '' : 's'} · about ${credits(draft)} credit${credits(draft) === 1 ? '' : 's'} each, ${g[2].length * credits(draft)} in all. <b>{name}</b> becomes each client’s first name. Clients who turned off reminder texts are skipped.</p>
    ${g[2].length ? `<details><summary class="small">Who gets it</summary><p class="small muted">${g[2].slice(0, 60).map(c => esc(c.name)).join(', ')}${g[2].length > 60 ? ` and ${g[2].length - 60} more` : ''}</p></details>` : ''}
    <p class="err" id="m-err" hidden></p>
    <div class="modal-f"><button type="button" class="btn btn-ghost" data-act="closeModal">Cancel</button><button class="btn btn-primary" type="submit" ${g[2].length ? '' : 'disabled'}>Send to ${g[2].length}</button></div></form>`);
}

// ---------- preferences shown at checkout ----------
export function prefsHint(c) {
  if (!c) return '';
  const p = c.prefs || {}, bits = [p.cut && `Usual: <b>${esc(p.cut)}</b>`, p.barber && `Prefers <b>${esc(staffName(p.barber) || p.barber)}</b>`, tagsOf(c).length && tagsOf(c).map(t => `<span class="tag">${esc(t)}</span>`).join(' ')].filter(Boolean);
  const warn = p.allergy ? `<p class="hint bad-hint"><b>Allergy / sensitivity:</b> ${esc(p.allergy)}</p>` : '';
  return (bits.length ? `<p class="hint prefs">${bits.join(' · ')}</p>` : '') + warn;
}
export function prefsFields(c) {
  const p = (c && c.prefs) || {}, tags = tagsOf(c);
  return `<fieldset class="field"><legend>Preferences and tags</legend>
    <div class="fgrid">${field('Usual cut or style', `<input id="m-pcut" name="prefCut" maxlength="80" value="${esc(p.cut || '')}" placeholder="e.g. Mid fade, #2 on the sides">`, 'm-pcut')}${field('Preferred barber', `<select id="m-pbar" name="prefBarber">${opt('', 'No preference', !p.barber)}${serviceStaff().map(b => opt(b.id, b.name, b.id === p.barber)).join('')}</select>`, 'm-pbar')}</div>
    ${field('Allergies or sensitivities (shown in red at checkout)', `<input id="m-pall" name="prefAllergy" maxlength="120" value="${esc(p.allergy || '')}" placeholder="e.g. Allergic to hair dye (PPD)">`, 'm-pall')}
    <div class="checks tag-checks" role="group" aria-label="Tags">${[...new Set([...TAG_PRESETS, ...tags])].map(t => `<label class="check"><input type="checkbox" name="tag" value="${esc(t)}" ${tags.includes(t) ? 'checked' : ''}> ${esc(t)}</label>`).join('')}</div>
    ${field('Other tags (comma-separated)', `<input id="m-ptags" name="tagsMore" maxlength="80" placeholder="e.g. Basketball team, Office near mall">`, 'm-ptags')}</fieldset>`;
}
export function readPrefs(fd) {
  const more = String(fd.get('tagsMore') || '').split(',').map(x => x.trim()).filter(Boolean);
  return { prefs: { cut: String(fd.get('prefCut') || '').trim().slice(0, 80), barber: String(fd.get('prefBarber') || ''), allergy: String(fd.get('prefAllergy') || '').trim().slice(0, 120) }, tags: [...new Set([...fd.getAll('tag').map(String), ...more])].slice(0, 12).map(x => x.slice(0, 24)) };
}

// ---------- packages ----------
export const packages = () => (info().packages || []).filter(p => p.active !== false);
export const creditsOf = c => ((c && c.packages) || []).filter(k => k.left > 0 && (!k.expires || k.expires >= today()));
export function packagesPanel() {
  const list = info().packages || [];
  return `<section class="panel"><div class="panel-h"><h2>Packages</h2><button class="btn btn-sm btn-primary" data-act="pkgNew">+ Package</button></div>
    <p class="muted small" style="max-width:72ch">Sell a bundle at checkout (for example 5 haircuts for the price of 4). It’s saved on the client, and each visit uses one: tap “Use package” on their ticket. The barber still gets commission on each visit, worked out from the package price.</p>
    ${list.length ? `<div class="tbl-wrap"><table class="tbl"><caption class="sr">Packages</caption><thead><tr><th>Package</th><th>Service</th><th class="r">Visits</th><th class="r">Price</th><th>Valid for</th><th></th></tr></thead><tbody>
      ${list.map(p => { const sv = services().find(s => s.id === p.serviceId); return `<tr><td><b>${esc(p.name)}</b>${p.active === false ? ' <span class="muted small">(off)</span>' : ''}</td><td>${esc(sv ? sv.name : '—')}</td><td class="r">${p.uses}</td><td class="r">${money(p.price)}<div class="muted small">${money(p.price / p.uses)} a visit${sv ? ` (save ${money(Math.max(0, sv.price * p.uses - p.price))})` : ''}</div></td><td class="small">${p.days ? `${p.days} days` : 'No expiry'}</td><td><div class="acts"><button class="btn btn-sm btn-ghost" data-act="pkgEdit" data-id="${esc(p.id)}">Edit</button></div></td></tr>`; }).join('')}</tbody></table></div>`
      : '<p class="empty">No packages yet.</p>'}</section>`;
}
function pkgModal(p) {
  const c = p || { uses: 5, days: 180 };
  openModal(p ? 'Edit package' : 'New package', `<form class="stack" data-form="pkgSave" data-id="${esc(c.id || '')}">
    <div class="fgrid">${field('Name', `<input id="pk-n" name="name" required maxlength="50" value="${esc(c.name || '')}" placeholder="e.g. Haircut 5-pack">`, 'pk-n')}${field('Service it covers', `<select id="pk-s" name="serviceId">${services().filter(s => s.active !== false).map(s => opt(s.id, `${s.name} (${money(s.price)})`, s.id === c.serviceId)).join('')}</select>`, 'pk-s')}</div>
    <div class="fgrid three">${field('Visits', `<input id="pk-u" name="uses" type="number" min="2" max="50" value="${esc(c.uses)}">`, 'pk-u')}${field('Price (₱)', `<input id="pk-p" name="price" inputmode="decimal" value="${esc(c.price ?? '')}" required>`, 'pk-p')}${field('Valid for (days, 0 = no expiry)', `<input id="pk-d" name="days" type="number" min="0" max="730" value="${esc(c.days ?? 180)}">`, 'pk-d')}</div>
    <label class="check"><input type="checkbox" name="active" ${c.active === false ? '' : 'checked'}> Can be sold at checkout</label>
    <p class="err" id="m-err" hidden></p><div class="modal-f"><button type="button" class="btn btn-ghost" data-act="closeModal">Cancel</button><button class="btn btn-primary" type="submit">Save</button></div></form>`);
}
// checkout: sell a package (a ticket line) or use one the client has
export function pkgTiles() {
  const list = packages(); if (!list.length) return '';
  return `<p class="eyebrow" style="margin:6px 0 8px">Packages</p><div class="tiles" style="margin-bottom:12px">${list.map(p => `<button type="button" class="tile" data-act="pkgSell" data-id="${esc(p.id)}"><b>${esc(p.name)}</b><small>${p.uses} visits${p.days ? ` · ${p.days} days` : ''}</small><span>${money(p.price)}</span></button>`).join('')}</div>`;
}
export function pkgUseHint(c, p) {
  const cr = creditsOf(c); if (!cr.length) return '';
  return `<div class="hint pkg-hint">${cr.map(k => { const used = (p.lines || []).some(l => l.pkgUse === k.id); return `<span><b>${esc(k.name)}</b>: ${k.left} of ${k.total} left${k.expires ? `, until ${esc(fmtDate(k.expires))}` : ''}</span>${used ? ' <span class="muted small">(used on this ticket)</span>' : ` <button type="button" class="btn btn-sm" data-act="pkgUse" data-id="${esc(k.id)}">Use package</button>`}`; }).join('<br>')}</div>`;
}
// after a sale is saved: add sold packages to the client, take one visit off used ones
export async function pkgAfterSale(customerId, lines, saleId) {
  const sold = lines.filter(l => l.pkgSell), used = lines.filter(l => l.pkgUse); if (!customerId || (!sold.length && !used.length)) return;
  const c = S.customers.find(x => x.id === customerId) || { packages: [] };
  let list = [...(c.packages || [])];
  list = list.map(k => { const n = used.filter(l => l.pkgUse === k.id).reduce((t, l) => t + (l.qty || 1), 0); return n ? { ...k, left: Math.max(0, k.left - n) } : k; });
  for (const l of sold) for (let i = 0; i < (l.qty || 1); i++) { const p = (info().packages || []).find(x => x.id === l.pkgSell); if (!p) continue; list.push({ id: newId(), pkgId: p.id, name: p.name, serviceId: p.serviceId, total: p.uses, left: p.uses, price: p.price, bought: today(), expires: p.days ? addDays(today(), p.days) : '', saleId }); }
  await patch('customers', customerId, { packages: list });
}
export const clientPackages = c => ((c && c.packages) || []).length ? `<div><p class="eyebrow" style="margin-bottom:6px">Packages</p><ul class="list">${c.packages.map(k => `<li><span class="grow"><b>${esc(k.name)}</b><span class="sub" style="display:block">Bought ${esc(fmtDate(k.bought))}${k.expires ? ` · until ${esc(fmtDate(k.expires))}` : ''}</span></span><b>${k.left} of ${k.total} left</b></li>`).join('')}</ul></div>` : '';

Object.assign(ACT, {
  groupText() { S.gtMsg = undefined; groupTextModal(); },
  pkgNew() { pkgModal(null); },
  pkgEdit(el) { const p = (info().packages || []).find(x => x.id === el.dataset.id); if (p) pkgModal(p); },
  pkgSell(el) {
    const p = (info().packages || []).find(x => x.id === el.dataset.id); if (!p || !S.pos) return;
    S.pos.lines.push({ kind: 'product', ref: 'pkg:' + p.id, pkgSell: p.id, name: `Package: ${p.name}`, price: p.price, qty: 1 }); render();
    if (!S.pos.name.trim()) toast('Add the client’s name, so the package is saved to them.', 'warn');
  },
  pkgUse(el) {
    const p = S.pos; if (!p) return; const cust = matchCustomer(p.name, p.phone), k = creditsOf(cust).find(x => x.id === el.dataset.id); if (!k) return;
    const sv = services().find(s => s.id === k.serviceId); if (!sv) return;
    const ex = p.lines.find(l => l.kind === 'service' && l.ref === sv.id && !l.pkgUse), perVisit = round2(k.price / k.total);
    if (ex) Object.assign(ex, { price: 0, commBase: perVisit, pkgUse: k.id, name: `${sv.name} (package)` });
    else p.lines.push({ kind: 'service', ref: sv.id, name: `${sv.name} (package)`, price: 0, commBase: perVisit, qty: 1, pkgUse: k.id });
    render(); toast(`Using 1 visit from ${k.name}`);
  },
});
Object.assign(CHG, { gtGroup(el) { const m = document.getElementById('gt-m'); if (m) S.gtMsg = m.value; groupTextModal(el.value); } });
Object.assign(FORM, {
  async groupText(f) {
    const fd = new FormData(f), key = String(fd.get('group')), msg = String(fd.get('msg') || '').trim();
    const g = groups().find(x => x[0] === key); if (!g || !g[2].length) return modalErr(f, 'Nobody to send to.');
    if (msg.length < 10) return modalErr(f, 'Write the message.');
    const btn = f.querySelector('button[type=submit]');
    if (!btn.dataset.ok) { btn.dataset.ok = '1'; btn.textContent = `Yes, send ${g[2].length} texts (${g[2].length * credits(msg)} credits)`; btn.classList.add('btn-danger-solid'); return; }
    btn.disabled = true; btn.textContent = 'Sending…';
    try { const r = await call('textGroup', { customerIds: g[2].map(c => c.id), message: msg, group: g[1] }); logAct('visit', `Texted ${r.sent || 0} clients (${g[1]})`); closeModal(); toast(`${r.sent || 0} texts sent${r.skipped ? `, ${r.skipped} skipped` : ''}${r.demo ? ' (demo: not really sent)' : ''}`); S.gtMsg = undefined; }
    catch (e) { modalErr(f, e.message || 'Couldn’t send. Try again.'); btn.disabled = false; btn.textContent = `Send to ${g[2].length}`; delete btn.dataset.ok; }
  },
  async pkgSave(f) {
    const fd = new FormData(f), name = String(fd.get('name') || '').trim(), uses = Math.round(num(fd.get('uses'))), price = num(fd.get('price'));
    if (!name) return modalErr(f, 'Name the package.'); if (!(uses >= 2)) return modalErr(f, 'A package needs at least 2 visits.'); if (!(price > 0)) return modalErr(f, 'Enter the price.');
    const rec = { id: f.dataset.id || newId(), name: name.slice(0, 50), serviceId: String(fd.get('serviceId')), uses, price: round2(price), days: Math.max(0, Math.round(num(fd.get('days')))), active: fd.has('active') };
    const list = [...(info().packages || []).filter(p => p.id !== rec.id), rec];
    if (await saveInfo({ packages: list })) { logAct('price', `${f.dataset.id ? 'Changed' : 'Added'} the package “${rec.name}”: ${rec.uses} visits for ${money(rec.price)}`); closeModal(); toast('Package saved'); }
  },
});
