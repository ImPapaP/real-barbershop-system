// Setmore → R3AL Barbers, one way. Each Setmore staff member has a private calendar link (Settings → Staff → 1-way sync).
// The shop pastes those links in Shop setup and picks which barber each belongs to; a scheduled job reads them and keeps
// matching appointments here (source 'setmore'), so those times are blocked for online booking and show on the dashboard.
// Pure functions only: fetching and Firestore writes live in index.js.

// Only Setmore's servers or a Google Calendar iCal address, over https (the links are pasted by the shop, so never fetch anything else).
export function cleanFeedUrl(raw) {
  let s = String(raw || '').trim().replace(/^webcal:\/\//i, 'https://');
  if (!s) return '';
  let u; try { u = new URL(s); } catch { return ''; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return '';
  const h = u.hostname.toLowerCase();
  // Setmore's own feed, or the private iCal address of a Google Calendar that Setmore fills ("Connect with Google")
  const setmore = h === 'setmore.com' || h.endsWith('.setmore.com');
  const google = h === 'calendar.google.com' && /^\/calendar\/ical\/[^/]+\/(private-[^/]+|public)\/basic\.ics$/.test(u.pathname);
  if (!setmore && !google) return '';
  return u.toString();
}

// iCalendar text → events. Handles folded lines, escaped text, UTC (Z), TZID and all-day dates.
export function parseIcs(text) {
  const src = String(text || '');
  if (!/BEGIN:VCALENDAR/i.test(src)) return null; // not a calendar (login page, error…): caller must not treat as "no bookings"
  const lines = src.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  const out = []; let ev = null;
  for (const line of lines) {
    if (/^BEGIN:VEVENT/i.test(line)) { ev = {}; continue; }
    if (/^END:VEVENT/i.test(line)) { if (ev) out.push(ev); ev = null; continue; }
    if (!ev) continue;
    const i = line.indexOf(':'); if (i < 0) continue;
    const head = line.slice(0, i), val = line.slice(i + 1), [name, ...params] = head.split(';');
    const p = Object.fromEntries(params.map(x => { const j = x.indexOf('='); return [x.slice(0, j).toUpperCase(), x.slice(j + 1).replace(/^"|"$/g, '')]; }));
    const key = name.toUpperCase();
    if (key === 'DTSTART' || key === 'DTEND') ev[key] = { v: val.trim(), tz: p.TZID || '', date: p.VALUE === 'DATE' || /^\d{8}$/.test(val.trim()) };
    else if (['UID', 'SUMMARY', 'DESCRIPTION', 'STATUS', 'LOCATION'].includes(key)) ev[key] = unescapeText(val);
  }
  return out;
}
const unescapeText = s => String(s).replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1').trim();

// Philippines has no daylight saving: UTC+8 all year. Returns {date:'YYYY-MM-DD', time:'HH:MM', at:ms} in PH time.
const PH_OFFSET = 8 * 3600e3;
const PH_ZONES = /manila|singapore|hong_kong|taipei|kuala_lumpur|shanghai|perth|brunei|makassar|\+08|gmt\+8/i;
export function phTime(dt) {
  if (!dt || dt.date) return null; // all-day items (holidays, time off) aren't appointments
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/.exec(dt.v); if (!m) return null;
  const [, y, mo, d, h, mi, , z] = m;
  let at;
  if (z) at = Date.UTC(+y, +mo - 1, +d, +h, +mi);
  else if (!dt.tz || PH_ZONES.test(dt.tz)) at = Date.UTC(+y, +mo - 1, +d, +h, +mi) - PH_OFFSET; // local shop time
  else return null; // a far-away time zone we can't convert without a zone table: skip rather than guess
  const ph = new Date(at + PH_OFFSET), z2 = n => String(n).padStart(2, '0');
  return { date: `${ph.getUTCFullYear()}-${z2(ph.getUTCMonth() + 1)}-${z2(ph.getUTCDate())}`, time: `${z2(ph.getUTCHours())}:${z2(ph.getUTCMinutes())}`, at };
}

const PHONE_RX = /(\+?63|0)\s*9\d{2}[\s-]*\d{3}[\s-]*\d{4}/;
const EMAIL_RX = /[^\s<>@]+@[^\s<>@]+\.[a-z]{2,}/i;
const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// One calendar event → the fields of our appointment. Setmore titles look like "Service - Client" or "Client - Service";
// we match service names from the shop's list and treat the rest as the client's name.
export function toAppointment(ev, { barberId, services = [], step = 15, account = '' } = {}) {
  if (!ev || !ev.UID) return null;
  const start = phTime(ev.DTSTART); if (!start) return null;
  const end = phTime(ev.DTEND);
  let mins = end ? Math.round((end.at - start.at) / 60e3) : 0;
  if (!(mins > 0) || mins > 12 * 60) mins = 0;
  const title = String(ev.SUMMARY || '').trim(), desc = String(ev.DESCRIPTION || '');
  const hay = norm(title + ' ' + desc);
  const found = services.filter(s => s && s.name && s.active !== false && norm(s.name).length >= 3 && (' ' + hay + ' ').includes(' ' + norm(s.name) + ' '))
    .sort((a, b) => norm(b.name).length - norm(a.name).length);
  // keep the longest names and drop ones that are part of a longer match ("Haircut" inside "Signature Haircut")
  const picked = found.filter((s, i) => !found.slice(0, i).some(t => norm(t.name).includes(norm(s.name))));
  let name = title;
  for (const s of picked) name = name.replace(new RegExp(s.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), ' ');
  name = name.replace(/\b(appointment|booking)\b/gi, ' ').replace(/\s+(for|with)\s*$/i, ' ').replace(/^\s*(for|with)\s+/i, ' ').replace(/^[\s\-–—:|,·/]+|[\s\-–—:|,·/]+$/g, '').replace(/\s*[\-–—|·/]\s*[\-–—|·/]\s*/g, ' - ').replace(/\s{2,}/g, ' ').trim();
  const phoneM = PHONE_RX.exec(desc) || PHONE_RX.exec(title), emailM = EMAIL_RX.exec(desc);
  if (!mins) mins = picked.reduce((t, s) => t + (Number(s.mins) || 0), 0) || 30;
  mins = Math.max(step, Math.ceil(mins / step) * step);
  const status = /cancel/i.test(ev.STATUS || '') ? 'cancelled' : 'booked';
  return {
    source: 'setmore', extId: ev.UID, extAccount: account, status, barberId, date: start.date, time: start.time, startAt: start.at, mins,
    name: (name || title || 'Setmore booking').slice(0, 80), phone: phoneM ? phoneM[0].replace(/[\s-]/g, '') : '', email: emailM ? emailM[0].toLowerCase() : '',
    serviceIds: picked.map(s => s.id), notes: desc.slice(0, 500), extTitle: title.slice(0, 160),
  };
}

// Firestore-safe id for an event: same UID (and barber) → same appointment, so re-syncing updates instead of doubling.
export function extDocId(uid, barberId) {
  let h1 = 0x811c9dc5, h2 = 0x01000193; const s = `${barberId}|${uid}`;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619) >>> 0; h2 = Math.imul(h2 + c, 2246822519) >>> 0; }
  return 'sm_' + h1.toString(36) + h2.toString(36);
}

// What to write for one imported event, given what we already have. Never touches bookings the shop has already
// checked in, finished or marked no-show; only keeps time, barber and details in step while it is still upcoming.
const MOVABLE = ['booked', 'cancelled'];
export function planUpsert(want, have) {
  if (!have) return want.status === 'cancelled' ? null : { op: 'create', data: want };
  if (have.source !== 'setmore' || !MOVABLE.includes(have.status || 'booked')) return null;
  const keys = ['status', 'barberId', 'date', 'time', 'startAt', 'mins', 'name', 'phone', 'email', 'serviceIds', 'notes', 'extTitle'];
  const upd = {};
  for (const k of keys) if (JSON.stringify(have[k] ?? null) !== JSON.stringify(want[k] ?? null)) upd[k] = want[k];
  return Object.keys(upd).length ? { op: 'update', data: upd } : null;
}
