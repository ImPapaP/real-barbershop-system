import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanFeedUrl, parseIcs, toAppointment, extDocId, planUpsert, phTime } from '../src/setmore.js';

const ICS = ['BEGIN:VCALENDAR', 'VERSION:2.0',
  'BEGIN:VEVENT', 'UID:abc-1@setmore', 'DTSTART:20270105T030000Z', 'DTEND:20270105T034500Z', 'SUMMARY:Signature Haircut - Marco Reyes', 'DESCRIPTION:Customer phone: 0917 123 4567\\nEmail: marco@example.com', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:abc-2@setmore', 'DTSTART;TZID=Asia/Manila:20270106T143000', 'DTEND;TZID=Asia/Manila:20270106T150000', 'SUMMARY:Juan Dela Cruz - Beard Trim', 'STATUS:CANCELLED', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:hol', 'DTSTART;VALUE=DATE:20270101', 'SUMMARY:Holiday', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:long', 'DTSTART:20270107T020000Z', 'DTEND:20270107T023000Z', 'SUMMARY:Pedro with a very long na', ' me - Haircut', 'END:VEVENT',
  'END:VCALENDAR'].join('\r\n');
const services = [{ id: 'sig', name: 'Signature Haircut', mins: 45 }, { id: 'cut', name: 'Haircut', mins: 30 }, { id: 'beard', name: 'Beard Trim', mins: 20 }];

test('only https Setmore links are accepted', () => {
  assert.equal(cleanFeedUrl('webcal://go.setmore.com/cal/abc.ics'), 'https://go.setmore.com/cal/abc.ics');
  assert.equal(cleanFeedUrl('https://setmore.com/x'), 'https://setmore.com/x');
  assert.equal(cleanFeedUrl('http://go.setmore.com/x'), '');
  assert.equal(cleanFeedUrl('https://evil.com/setmore.com'), '');
  assert.equal(cleanFeedUrl('https://setmore.com.evil.com/x'), '');
  assert.equal(cleanFeedUrl('https://go.setmore.com:8443/x'), '');
  assert.equal(cleanFeedUrl('not a link'), '');
  assert.equal(cleanFeedUrl('https://calendar.google.com/calendar/ical/abc%40group.calendar.google.com/private-0123abcd/basic.ics'), 'https://calendar.google.com/calendar/ical/abc%40group.calendar.google.com/private-0123abcd/basic.ics');
  assert.equal(cleanFeedUrl('https://calendar.google.com/calendar/u/0/r'), '');
  assert.equal(cleanFeedUrl('https://evil.google.com/calendar/ical/x/private-1/basic.ics'), '');
});
test('a page that is not a calendar is not read as "no bookings"', () => {
  assert.equal(parseIcs('<html>Sign in</html>'), null);
  assert.deepEqual(parseIcs('BEGIN:VCALENDAR\r\nEND:VCALENDAR'), []);
});
test('times become shop time (UTC+8)', () => {
  assert.deepEqual(phTime({ v: '20270105T030000Z' }), { date: '2027-01-05', time: '11:00', at: Date.UTC(2027, 0, 5, 3, 0) });
  assert.equal(phTime({ v: '20270106T143000', tz: 'Asia/Manila' }).time, '14:30');
  assert.equal(phTime({ v: '20270106T233000Z' }).date, '2027-01-07');
  assert.equal(phTime({ v: '20270101', date: true }), null);
  assert.equal(phTime({ v: '20270106T143000', tz: 'America/New_York' }), null);
});
test('events become appointments with services, client, phone and length', () => {
  const ev = parseIcs(ICS);
  assert.equal(ev.length, 4);
  const a = toAppointment(ev[0], { barberId: 'lyndon', services, step: 15 });
  assert.equal(a.date, '2027-01-05'); assert.equal(a.time, '11:00'); assert.equal(a.mins, 45);
  assert.deepEqual(a.serviceIds, ['sig']); assert.equal(a.name, 'Marco Reyes');
  assert.equal(a.phone, '09171234567'); assert.equal(a.email, 'marco@example.com'); assert.equal(a.status, 'booked'); assert.equal(a.source, 'setmore');
  const b = toAppointment(ev[1], { barberId: 'lyndon', services });
  assert.equal(b.status, 'cancelled'); assert.equal(b.name, 'Juan Dela Cruz'); assert.deepEqual(b.serviceIds, ['beard']);
  assert.equal(toAppointment(ev[2], { barberId: 'x', services }), null); // all-day
  const c = toAppointment(ev[3], { barberId: 'x', services });
  assert.equal(c.name, 'Pedro with a very long name'); assert.deepEqual(c.serviceIds, ['cut']);
});
test('Setmore titles like "Jericho David for Deluxe Haircut"', () => {
  const sv = [{ id: 'dlx', name: 'Deluxe Haircut', mins: 60 }];
  const a = toAppointment({ UID: 'x', DTSTART: { v: '20270104T020000Z' }, DTEND: { v: '20270104T030000Z' }, SUMMARY: 'Jericho David for Deluxe Haircut' }, { barberId: 'l', services: sv });
  assert.equal(a.name, 'Jericho David'); assert.deepEqual(a.serviceIds, ['dlx']); assert.equal(a.time, '10:00'); assert.equal(a.mins, 60);
  const b = toAppointment({ UID: 'y', DTSTART: { v: '20270104T020000Z' }, SUMMARY: 'Kryss john paul for Deluxe Haircut' }, { barberId: 'l', services: sv });
  assert.equal(b.name, 'Kryss john paul');
});
test('same event → same id; different barber → different id', () => {
  assert.equal(extDocId('abc', 'lyndon'), extDocId('abc', 'lyndon'));
  assert.notEqual(extDocId('abc', 'lyndon'), extDocId('abc', 'jp'));
  assert.match(extDocId('abc', 'lyndon'), /^sm_[a-z0-9]+$/);
});
test('re-syncing updates only what changed and never touches finished or checked-in bookings', () => {
  const want = { source: 'setmore', status: 'booked', barberId: 'l', date: '2027-01-05', time: '11:00', startAt: 1, mins: 45, name: 'A', phone: '', email: '', serviceIds: [], notes: '', extTitle: 'A' };
  assert.equal(planUpsert(want, null).op, 'create');
  assert.equal(planUpsert({ ...want, status: 'cancelled' }, null), null);
  assert.equal(planUpsert(want, { ...want }), null);
  assert.deepEqual(planUpsert({ ...want, time: '12:00' }, { ...want }), { op: 'update', data: { time: '12:00' } });
  assert.equal(planUpsert({ ...want, time: '12:00' }, { ...want, status: 'done' }), null);
  assert.equal(planUpsert(want, { ...want, source: 'online' }), null);
});
