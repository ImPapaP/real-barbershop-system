// Customer website · line icons drawn inline (20×20, stroke follows the text colour).
export const ICON = {
  help: '<circle cx="10" cy="10" r="7.5"/><path d="M7.8 7.8a2.3 2.3 0 114 1.5c-.9.7-1.8 1.1-1.8 2.3"/><path d="M10 14.3v.1"/>',
  star: '<path d="M10 2.5l2.3 4.8 5.2.7-3.8 3.6.9 5.2L10 14.3l-4.6 2.5.9-5.2L2.5 8l5.2-.7z" fill="currentColor" stroke="none"/>',
  pin: '<path d="M10 18s6-5.3 6-10a6 6 0 10-12 0c0 4.7 6 10 6 10z"/><circle cx="10" cy="8" r="2.2"/>',
  phone: '<path d="M4 3h3l1.5 4-2 1.3a10 10 0 005.2 5.2L13 11.5l4 1.5v3a1.5 1.5 0 01-1.6 1.5A14.5 14.5 0 012.5 4.6 1.5 1.5 0 014 3z"/>',
  clock: '<circle cx="10" cy="10" r="7.5"/><path d="M10 5.5V10l3 2"/>',
  arrow: '<path d="M4 10h12M11 5l5 5-5 5"/>',
  check: '<path d="M4.5 10.5l3.5 3.5 7.5-8"/>',
  scissors: '<circle cx="6" cy="14.5" r="2.5"/><circle cx="14" cy="14.5" r="2.5"/><path d="M7.6 12.6L15 3M12.4 12.6L5 3"/>',
  camera: '<rect x="2.5" y="2.5" width="15" height="15" rx="4.5"/><circle cx="10" cy="10" r="3.3"/><circle cx="14.6" cy="5.4" r=".6" fill="currentColor"/>',
  user: '<circle cx="10" cy="6.5" r="3.2"/><path d="M3.5 17.5a6.5 6.5 0 0113 0"/>',
  chat: '<path d="M10 2.8c-4.3 0-7.5 3-7.5 6.9 0 2.1 1 4 2.6 5.2V18l3-1.6c.6.2 1.3.2 1.9.2 4.3 0 7.5-3 7.5-6.9S14.3 2.8 10 2.8z"/><path d="M6 11.2l2.7-2.8 1.8 1.8 3-2.9" />',
  plus: '<path d="M10 4v12M4 10h12"/>',
  calendar: '<rect x="3" y="4.5" width="14" height="12.5" rx="2"/><path d="M3 8.5h14M7 2.5v4M13 2.5v4"/>',
  close: '<path d="M5 5l10 10M15 5L5 15"/>', left: '<path d="M12.5 4.5L7 10l5.5 5.5"/>', right: '<path d="M7.5 4.5L13 10l-5.5 5.5"/>'
};
export const ic = (n, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[n]}</svg>`;
