// Customer website · shared page state and the shop data it reads (the preview data until Firestore answers).
import { money, STARTER, STARTER_STAFF, publicBarber, isServiceStaff } from '../shared.js';

export const S = {
  info: null, loaded: false, slow: false, menuTab: 'him', painted: false, drawn: new Set(), menuLit: false, teamTab: 'senior', bkOpen: 1, bkEnter: 0, lbShown: -1, counted: false,
  slots: {}, slotsDate: '', slotsLoaded: false, unsub: null,
  bk: { group: 'him', tier: '', svc: {}, barber: '', date: '', time: '', name: '', first: '', last: '', phone: '', email: '', emailNotify: true, bm: '', bd: '', ref: '', refBusy: false, notes: '', consent: false, remember: true, guest: { on: false, mode: '', name: '', own: false, group: 'him', tier: '', svc: {}, date: '', time: '', barber: '' } },
  touched: {}, tried: false, pay: 'online',
  promo: { open: false, code: '', applied: null, err: '', busy: false },
  walkin: new URLSearchParams(location.search).get('walkin') === '1',
  q: { name: '', first: '', last: '', phone: '', bm: '', bd: '', ref: '', refBusy: false, pick: '', barber: '', err: '', busy: false, done: null },
  galTag: 'all', profile: '',
  me: null, byBarber: false, range: { slots: {}, at: 0, loading: false }, urlApplied: false,
  err: '', busy: false, last: null, lb: -1,
  wl: { open: false, window: 'any', consent: false, done: '', err: '', busy: false }
};
export const PREVIEW = { ...STARTER, barbers: STARTER_STAFF.filter(isServiceStaff).map(publicBarber) };
export const info = () => S.info || PREVIEW;
export const cur = () => info().shop.currency || '₱';
export const m = n => money(n, cur());
export const svcs = () => (info().services || []).filter(s => s.active !== false);
