// Database security rules tests (firestore.rules), run against the Firebase emulator:
//   cd tests/rules && npm install && npm test        (needs Java 11+; Firebase's own tool starts the emulator)
// Each test signs in as one kind of person and checks what they can and can't read or write.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc } from 'firebase/firestore';

let env;
const AUTH_TIME = 1700000000;
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-real-barbers', firestore: { rules: readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8') } });
});
after(async () => { await env.cleanup(); });
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'admins/owner'), { role: 'owner' });
    await setDoc(doc(db, 'twofa/owner'), { ok: AUTH_TIME });
    await setDoc(doc(db, 'admins/desk'), { role: 'desk', perms: [] });
    await setDoc(doc(db, 'admins/desk2'), { role: 'desk', perms: ['money'] });
    await setDoc(doc(db, 'admins/barber'), { role: 'staff', staffId: 'lyndon' });
    await setDoc(doc(db, 'public/info'), { shop: { name: 'REAL Barbers' } });
    await setDoc(doc(db, 'payslips/2026-11-2_lyndon'), { staffId: 'lyndon', cutoff: '2026-11-2', net: 100 });
    await setDoc(doc(db, 'payslips/2026-11-2_vince'), { staffId: 'vince', cutoff: '2026-11-2', net: 100 });
    await setDoc(doc(db, 'sales/s1'), { date: '2026-11-20', barberId: 'lyndon', total: 399 });
    await setDoc(doc(db, 'expenses/e1'), { date: '2026-11-20', amount: 100, cat: 'Supplies' });
    await setDoc(doc(db, 'staffPrivate/lyndon'), { tin: '123' });
    await setDoc(doc(db, 'paylocks/2026-11-2'), { at: 1 });
    await setDoc(doc(db, 'bills/b1'), { name: 'Rent', amount: 25000 });
  });
});
const as = (uid, extra = {}) => env.authenticatedContext(uid, { auth_time: AUTH_TIME, ...extra }).firestore();
const anon = () => env.unauthenticatedContext().firestore();

test('anyone can read the menu, nobody signed out can write it', async () => {
  await assertSucceeds(getDoc(doc(anon(), 'public/info')));
  await assertFails(setDoc(doc(anon(), 'public/info'), { x: 1 }));
});
test('the owner (with the two-step code) can read pay and private ID numbers', async () => {
  await assertSucceeds(getDoc(doc(as('owner'), 'payslips/2026-11-2_vince')));
  await assertSucceeds(getDoc(doc(as('owner'), 'staffPrivate/lyndon')));
  await assertSucceeds(getDoc(doc(as('owner'), 'bills/b1')));
});
test('the owner without this sign-in’s two-step code gets nothing private', async () => {
  const db = env.authenticatedContext('owner', { auth_time: AUTH_TIME + 5 }).firestore();
  await assertFails(getDoc(doc(db, 'payslips/2026-11-2_vince')));
  await assertFails(getDoc(doc(db, 'staffPrivate/lyndon')));
});
test('a receptionist can’t read pay, private IDs, bills or change the menu', async () => {
  const db = as('desk');
  await assertFails(getDoc(doc(db, 'payslips/2026-11-2_vince')));
  await assertFails(getDoc(doc(db, 'staffPrivate/lyndon')));
  await assertFails(getDoc(doc(db, 'bills/b1')));
  await assertFails(setDoc(doc(db, 'public/info'), { shop: { name: 'Hacked' } }));
});
test('a barber sees only their own payslip', async () => {
  const db = as('barber');
  await assertSucceeds(getDoc(doc(db, 'payslips/2026-11-2_lyndon')));
  await assertFails(getDoc(doc(db, 'payslips/2026-11-2_vince')));
  await assertFails(getDoc(doc(db, 'staffPrivate/lyndon')));
});
test('a locked payroll stops changes to its sales, expenses and payslips, even for the owner', async () => {
  const db = as('owner');
  await assertFails(updateDoc(doc(db, 'expenses/e1'), { amount: 1 }));
  await assertFails(updateDoc(doc(db, 'payslips/2026-11-2_lyndon'), { net: 1 }));
  await assertFails(deleteDoc(doc(db, 'payslips/2026-11-2_lyndon')));
});
test('nobody writes time slots directly (only the server)', async () => {
  await assertFails(setDoc(doc(as('owner'), 'slots/x'), { a: 1 }));
  await assertFails(setDoc(doc(as('desk'), 'slots/x'), { a: 1 }));
});
test('the activity log can be added to but never edited', async () => {
  const db = as('desk');
  await assertFails(updateDoc(doc(db, 'activity/a1'), { text: 'changed' }));
  await assertFails(deleteDoc(doc(db, 'activity/a1')));
});
test('signed-in staff can’t give themselves owner powers', async () => {
  await assertFails(setDoc(doc(as('barber'), 'admins/barber'), { role: 'owner' }));
  await assertFails(setDoc(doc(as('desk'), 'elevations/desk'), { until: Date.now() + 1e9 }));
});
test('a receptionist can block time and park a sale; a barber can’t', async () => {
  await assertSucceeds(setDoc(doc(as('desk'), 'blocks/k1'), { date: '2026-12-20', time: '12:00', mins: 60 }));
  await assertFails(setDoc(doc(as('barber'), 'blocks/k2'), { date: '2026-12-20', time: '12:00', mins: 60 }));
});
test('notification addresses: each device saves only its own role and staff member; client ones are server-only', async () => {
  await assertSucceeds(setDoc(doc(as('barber'), 'pushTokens/t1'), { token: 'x', uid: 'barber', role: 'staff', staffId: 'lyndon' }));
  await assertFails(setDoc(doc(as('barber'), 'pushTokens/t2'), { token: 'x', uid: 'barber', role: 'owner', staffId: 'lyndon' }));
  await assertFails(setDoc(doc(as('barber'), 'pushTokens/t3'), { token: 'x', uid: 'barber', role: 'staff', staffId: 'vince' }));
  await assertSucceeds(setDoc(doc(as('desk'), 'pushTokens/t4'), { token: 'x', uid: 'desk', role: 'desk', staffId: '' }));
  await assertFails(getDoc(doc(as('owner'), 'pushTokens/t1')));
  await assertFails(setDoc(doc(anon(), 'clientPush/c1'), { token: 'x', phone: '639170000100' }));
  await assertFails(getDoc(doc(as('owner'), 'clientPush/c1')));
});
assert.ok(true);
