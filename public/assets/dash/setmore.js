// Dashboard · Shop setup → "Bookings from Setmore". The shop pastes each Setmore staff member's 1-way sync link
// (from either Setmore account) and picks the barber it belongs to. The server reads the links every 10 minutes and
// adds those bookings here (source 'setmore'), so the website can't double-book them. Links live in private/setmore,
// which only the owner can read: each link shows client names and times to anyone who has it.
import { esc } from '../shared.js';
import { call, db, demo } from '../fb.js';
import { ACT, FORM, S } from './state.js';
import { ago, armed, chip, info, offerUndo, put, render, schedule, toast } from './core.js';


const okUrl = u => { const s = String(u || '').trim().replace(/^webcal:\/\//i, 'https://'); try { const x = new URL(s); return x.protocol === 'https:' && (x.hostname === 'setmore.com' || x.hostname.endsWith('.setmore.com')) ? x.toString() : ''; } catch { return ''; } };
const mask = u => { try { const x = new URL(u); const tail = x.pathname.slice(-6); return `${x.hostname}/…${tail}`; } catch { return 'link saved'; } };

export function setmorePanel() {
  if (S.smCfg === undefined) { S.smCfg = null; db.doc('private/setmore').get().then(d => { S.smCfg = d.exists ? d.data() : {}; schedule(); }).catch(() => { S.smCfg = {}; schedule(); }); }
  const cfg = S.smCfg || {}, feeds = cfg.feeds || [], bars = (info().barbers || []).filter(b => b.active !== false), c = cfg.counts || {};
  const imported = S.appointments.filter(a => a.source === 'setmore' && a.status === 'booked').length;
  const state = !feeds.length ? chip({ kind: 'mute', icon: '–', label: 'Not connected' }) : cfg.lastError ? chip({ kind: 'bad', icon: '!', label: 'Check the links' }) : !cfg.lastRun ? chip({ kind: 'mute', icon: '…', label: 'Waiting for first sync' }) : chip({ kind: 'good', icon: '✓', label: 'Syncing every minute' });
  return `<section class="panel"><div class="panel-h"><h2>Bookings from Setmore</h2>${state}</div>
    <p class="muted small">While the shop still takes bookings on Setmore, paste each staff member’s Setmore calendar link here. Their Setmore bookings then show in Schedule (marked “From Setmore”) and those times can’t be booked on the website. Works with both Setmore accounts. Bookings already in Setmore (up to 6 months ahead) come in on the first sync. After that it checks every minute, so new bookings, changes and cancellations made in Setmore show here within a minute or two.</p>
    ${feeds.length ? `<div class="totals" style="font-size:14px;margin:10px 0"><div><span>Last change from Setmore</span><b>${cfg.lastChange ? ago(cfg.lastChange) : cfg.lastRun ? 'None yet' : 'Not synced yet'}</b></div><div><span>Upcoming from Setmore</span><b>${imported}</b></div>${cfg.lastRun ? `<div><span>Last run</span><b>${c.added || 0} new · ${c.updated || 0} changed · ${c.cancelled || 0} cancelled</b></div>` : ''}${cfg.lastError ? `<div><span>Problem</span><span class="err">${esc(cfg.lastError)}</span></div>` : ''}</div>
    <ul class="sm-list">${feeds.map((f, i) => `<li><b>${esc((bars.find(b => b.id === f.barberId) || { name: f.barberId }).name)}</b>${f.account ? ` <span class="chip chip-mute">${esc(f.account)}</span>` : ''}<span class="muted small">${esc(mask(f.url))}</span><button type="button" class="btn btn-sm btn-ghost" data-act="smDel" data-i="${i}">Remove</button></li>`).join('')}</ul>` : ''}
    <form class="stack" data-form="setmore">
      <div class="fgrid three"><div class="field"><label for="sm-barber">Barber</label><select id="sm-barber" name="barberId" required><option value="">Pick a barber</option>${bars.map(b => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('')}</select></div>
        <div class="field"><label for="sm-acct">Setmore account</label><select id="sm-acct" name="account"><option value="Account 1">Account 1</option><option value="Account 2">Account 2</option></select></div>
        <div class="field"><label for="sm-url">Their Setmore calendar link</label><input id="sm-url" name="url" type="url" inputmode="url" autocomplete="off" placeholder="https://…setmore.com/…" required></div></div>
      <div class="row"><button class="btn btn-primary btn-sm" type="submit">Add link</button>${feeds.length ? '<button type="button" class="btn btn-sm" data-act="smSync">Sync now</button>' : ''}</div>
      <details class="hint-box"><summary>Where do I find the link?</summary><ol class="small">
        <li>Sign in to Setmore on a computer (do this in both accounts).</li><li>Go to <b>Settings → Staff</b> (or <b>My team</b>) and pick a barber.</li>
        <li>Scroll to <b>1-way sync</b> (or <b>Calendar</b>) and tap <b>Show link</b> / <b>Get link</b>, then copy it.</li><li>Paste it here, pick the same barber, and tap <b>Add link</b>. Repeat for every barber.</li></ol>
        <p class="muted small">Keep these links private: anyone with one can see that barber’s Setmore bookings. Only the owner can see them here.</p></details>
    </form></section>`;
}

Object.assign(FORM, {
  async setmore(f) {
    const fd = new FormData(f), url = okUrl(fd.get('url')), barberId = String(fd.get('barberId') || ''), account = String(fd.get('account') || '');
    if (!barberId) return toast('Pick the barber this link belongs to.', 'bad');
    if (!url) return toast('That doesn’t look like a Setmore calendar link. It should start with https:// and be on setmore.com.', 'bad');
    const cfg = S.smCfg || {}, feeds = (cfg.feeds || []).filter(x => x.url !== url);
    if (await put('private', 'setmore', { ...cfg, feeds: [...feeds, { url, barberId, account }], lastError: '' })) { S.smCfg = undefined; toast('Link saved. Tap “Sync now” to pull the bookings.'); render(); }
  },
});
Object.assign(ACT, {
  async smDel(el) {
    if (!armed(el)) return;
    const cfg = S.smCfg || {}, feeds = [...(cfg.feeds || [])]; feeds.splice(+el.dataset.i, 1);
    if (await put('private', 'setmore', { ...cfg, feeds })) { offerUndo(async () => { await put('private', 'setmore', cfg); S.smCfg = undefined; render(); }); S.smCfg = undefined; toast('Link removed. Bookings already pulled stay; new ones won’t come in.'); render(); }
  },
  async smSync(el) {
    el.disabled = true; el.innerHTML = '<span class="spinner"></span> Syncing…';
    try {
      const r = await call('syncSetmoreNow', {});
      toast(r.reason === 'no-feeds' ? 'Add a Setmore link first.' : `${r.added || 0} new, ${r.updated || 0} changed, ${r.cancelled || 0} cancelled${r.failed ? ` · ${r.failed} link${r.failed === 1 ? '' : 's'} didn’t work` : ''}`, r.failed ? 'bad' : undefined);
    } catch (e) { toast(e.message || (demo ? 'The demo can’t reach Setmore.' : 'Couldn’t reach Setmore.'), 'bad'); }
    S.smCfg = undefined; render();
  },
});
