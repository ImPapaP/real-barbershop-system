// Dashboard · Staff → "Set break times": one break for a whole group (senior barbers, junior barbers, everyone who
// takes bookings) on every day they work. Saved per person as staff.breaks = { weekday: [start, end] } — the same
// field as Staff → Edit → Weekly schedule, so it can still be changed one person at a time there.
import { esc, isJunior, toMin } from '../shared.js';
import { ACT, FORM } from './state.js';
import { offerUndo, patch, serviceStaff, toast } from './core.js';
import { closeModal, mFoot, modalErr, openModal } from './modals.js';
import { syncPublicBarbers } from './forms.js';
import { logAct } from './access.js';

const T = b => String(b.title || '');
const GROUPS = { senior: ['Senior barbers', b => /senior/i.test(T(b)) || ((b.role || 'barber') === 'barber' && !isJunior(b) && !/junior/i.test(T(b)))], junior: ['Junior barbers', b => /junior/i.test(T(b)) || (isJunior(b) && !/senior/i.test(T(b)))], all: ['Everyone who takes bookings', () => true] };
const who = g => serviceStaff().filter(b => b.active !== false && GROUPS[g][1](b));

ACT.breaksOpen = () => openModal('Set break times', `<form class="stack" data-form="breaksAll">
  <div class="field"><label for="br-g">Who</label><select id="br-g" name="group">${Object.entries(GROUPS).map(([k, [l]]) => `<option value="${k}">${esc(l)} (${who(k).length})</option>`).join('')}</select></div>
  <div class="fgrid"><div class="field"><label for="br-s">Break starts</label><input type="time" id="br-s" name="start" value="13:00" required></div><div class="field"><label for="br-e">Break ends</label><input type="time" id="br-e" name="end" value="14:00" required></div></div>
  <label class="row small"><input type="checkbox" name="clear"> Remove their breaks instead</label>
  <p class="muted small">Applied on every day each person works. No online bookings start during the break or run into it. Days where the break falls outside their shift are skipped.</p>
  <p class="err" id="m-err" hidden></p>${mFoot('Apply')}</form>`);

Object.assign(FORM, {
  async breaksAll(f) {
    const fd = new FormData(f), g = String(fd.get('group') || 'senior'), s = String(fd.get('start') || ''), e = String(fd.get('end') || ''), clear = fd.has('clear');
    if (!clear && (!s || !e || toMin(e) <= toMin(s))) return modalErr(f, 'The break must end after it starts.');
    const list = who(g); if (!list.length) return modalErr(f, 'Nobody in that group.');
    const before = list.map(b => [b.id, b.breaks || {}]); let n = 0, skipped = 0;
    for (const b of list) {
      const breaks = {};
      const sh0 = b.shifts && Object.keys(b.shifts).length ? b.shifts : Object.fromEntries((b.days || []).map(d => [d, ['00:00', '23:59']])); // older records: working days only
      if (!clear) for (const [d, sh] of Object.entries(sh0)) { if (!sh || !sh[0] || !sh[1]) continue; if (toMin(s) >= toMin(sh[0]) && toMin(e) <= toMin(sh[1])) breaks[d] = [s, e]; else skipped++; }
      if (await patch('staff', b.id, { breaks })) n++;
    }
    offerUndo(async () => { for (const [id, br] of before) await patch('staff', id, { breaks: br }); setTimeout(syncPublicBarbers, 300); });
    logAct('staff', clear ? `Removed breaks for ${GROUPS[g][0].toLowerCase()}` : `Set a ${s}–${e} break for ${GROUPS[g][0].toLowerCase()}`);
    closeModal(); toast(clear ? `Breaks removed for ${n} people` : `Break ${s}–${e} set for ${n} people${skipped ? ` (${skipped} day${skipped === 1 ? '' : 's'} skipped, outside the shift)` : ''}`); setTimeout(syncPublicBarbers, 400);
  },
});
