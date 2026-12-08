// Customer website · scroll and pointer effects: header shadow, scroll progress, pinned gallery, kinetic words,
// hero spotlight, team card tilt and the active nav link. Everything here is skipped when reduced motion is on.
import { $, esc } from '../shared.js';
import { ic } from './icons.js';

export const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function syncHeader() { const h = $('#site-head'); if (h) h.classList.toggle('scrolled', scrollY > 10); }
// Scroll progress bar under the header and a slow parallax on the hero badge
export function syncScrollFx() {
  const r = document.documentElement, max = r.scrollHeight - innerHeight;
  r.style.setProperty('--sp', max > 0 ? Math.min(1, scrollY / max).toFixed(4) : 0);
  if (reduced()) return;
  r.style.setProperty('--py', Math.min(scrollY, 900).toFixed(0));
  document.querySelectorAll('.kinetic').forEach(k => { const b = k.getBoundingClientRect(); if (b.bottom < -200 || b.top > innerHeight + 200) return; k.style.setProperty('--kp', ((innerHeight - b.top) / (innerHeight + b.height)).toFixed(4)); });
  const pin = $('.gal-pin'), tr = $('.gal-track'), bar = $('.gal-prog i');
  if (pin && tr) {
    let p;
    if (GAL.pinned) { const b = pin.getBoundingClientRect(), span = pin.offsetHeight - innerHeight; p = span > 0 ? Math.min(1, Math.max(0, -b.top / span)) : 0; tr.style.transform = `translate3d(${(-p * GAL.dist).toFixed(1)}px,0,0)`; }
    else { tr.style.transform = ''; const max = tr.scrollWidth - tr.clientWidth; p = max > 0 ? tr.scrollLeft / max : 0; }
    if (bar) bar.style.transform = `scaleX(${Math.max(0.04, p).toFixed(4)})`;
  }
}
// Gallery: on wide screens the section holds still while the photos slide sideways; on phones it's a swipe strip
export const GAL = { pinned: false, dist: 0 };
export function layoutGallery() {
  const pin = $('.gal-pin'), tr = $('.gal-track'); if (!pin || !tr) { GAL.pinned = false; return; }
  GAL.pinned = matchMedia('(min-width: 900px) and (hover: hover)').matches && !reduced();
  pin.classList.toggle('pinned', GAL.pinned);
  if (!GAL.pinned) { pin.style.height = ''; tr.onscroll = syncScrollFx; return; }
  tr.onscroll = null;
  GAL.dist = Math.max(0, tr.scrollWidth - innerWidth);
  pin.style.height = `${Math.round(innerHeight + GAL.dist)}px`;
}
// Kinetic text: big outlined words that slide sideways with the scroll
export function kinetic(a, b) {
  const row = (words, dir) => `<div class="k-row" style="--dir:${dir}">${Array.from({ length: 4 }, () => words.map((w, i) => `<span class="${i % 2 ? '' : 'o'}">${esc(w)}</span>${ic('scissors', 'k-sep')}`).join('')).join('')}</div>`;
  return `<div class="kinetic" aria-hidden="true">${row(a, -1)}${row(b, 1)}</div>`;
}
// Spotlight that follows the mouse on the hero, and a 3D tilt with glare on the team cards
let tiltEl = null;
export const untilt = el => { el.classList.remove('tilting'); ['--rx', '--ry'].forEach(v => el.style.removeProperty(v)); };
document.addEventListener('pointermove', e => {
  if (e.pointerType !== 'mouse' || reduced()) return;
  const t = e.target instanceof Element ? e.target : null, hero = t && t.closest('.hero-x'), root = document.documentElement;
  if (hero) { const b = hero.getBoundingClientRect(); root.style.setProperty('--mx', `${(e.clientX - b.left).toFixed(0)}px`); root.style.setProperty('--my', `${(e.clientY - b.top).toFixed(0)}px`); root.classList.add('spot-on'); }
  else root.classList.remove('spot-on');
  const card = t && t.closest('.member');
  if (card !== tiltEl) { if (tiltEl) untilt(tiltEl); tiltEl = card; }
  if (card) {
    const b = card.getBoundingClientRect(), x = (e.clientX - b.left) / b.width, y = (e.clientY - b.top) / b.height;
    card.classList.add('tilting');
    card.style.setProperty('--rx', `${((0.5 - y) * 9).toFixed(2)}deg`); card.style.setProperty('--ry', `${((x - 0.5) * 11).toFixed(2)}deg`);
    card.style.setProperty('--gx', `${(x * 100).toFixed(1)}%`); card.style.setProperty('--gy', `${(y * 100).toFixed(1)}%`);
  }
}, { passive: true });
document.addEventListener('pointerleave', () => { document.documentElement.classList.remove('spot-on'); if (tiltEl) { untilt(tiltEl); tiltEl = null; } });
// Highlights the nav link for the section on screen
export const NAV_IDS = ['services', 'promos', 'products', 'gallery', 'book', 'team', 'visit'];
export function syncNav() {
  let cur = '';
  for (const id of NAV_IDS) { const el = document.getElementById(id); if (el && el.getBoundingClientRect().top < innerHeight * 0.35) cur = id; }
  if (cur === 'book') cur = '';
  document.querySelectorAll('.site-nav .lnk[data-to]').forEach(b => b.classList.toggle('on', b.dataset.to === cur));
}
