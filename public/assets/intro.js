// Loading screen on every page (website, booking, account, receipt, legal pages, time clock and dashboard).
//  - First page of a visit: a pair of scissors snips across the screen, then the REAL Barbers logo stamps in,
//    and the two halves open like a cut.
//  - Every page after that: the same logo animation, shorter.
// Loaded as a plain script right after <body>, so it covers the page before anything else draws. A page can end it
// early with window.rbIntroDone() once its content is ready; otherwise it ends when the page has loaded.
// Turned off with sessionStorage 'rb-intro-skip' (the browser tests) and shortened for "reduce motion".
(function () {
  var d = document.documentElement, ss = {};
  try { ss.seen = sessionStorage.getItem('rb-intro'); ss.skip = sessionStorage.getItem('rb-intro-skip'); } catch (e) {}
  if (ss.skip || window.rbIntroRan) { window.rbIntroDone = function () {}; return; }
  window.rbIntroRan = true;
  var me = document.currentScript, logo = me ? me.src.replace(/intro\.js.*$/, 'logo-192.png') : 'assets/logo-192.png';
  var first = !ss.seen, rm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var letters = 'REAL BARBERS'.split('').map(function (ch, i) { return ch === ' ' ? '<span class="gap"></span>' : '<span' + (i === 1 ? ' class="mirror"' : '') + ' style="--i:' + (i > 4 ? i - 1 : i) + '">' + ch + '</span>'; }).join('');
  var scissors = '<svg class="scissors" viewBox="0 0 140 70" aria-hidden="true"><g class="blade b1"><path d="M58 30 Q100 28 138 34 Q102 38 58 39 Z"/><circle cx="24" cy="18" r="11"/><path d="M33 24 L60 31 L58 37 L30 29 Z"/></g><g class="blade b2"><path d="M58 40 Q100 42 138 36 Q102 32 58 31 Z"/><circle cx="24" cy="52" r="11"/><path d="M33 46 L60 39 L58 33 L30 41 Z"/></g><circle class="pivot" cx="62" cy="35" r="3.4"/></svg>';
  var el = document.createElement('div');
  el.id = 'intro'; el.className = 'intro ' + (first ? 'first' : 'quick') + (rm ? ' rm' : ''); el.setAttribute('aria-hidden', 'true');
  el.innerHTML = '<div class="intro-half top"></div><div class="intro-half bot"></div>' + (first && !rm ? '<div class="intro-cut"><div class="intro-snip"><i class="cut-trail"></i>' + scissors + '</div><i class="cut-glow"></i></div>' : '') +
    '<div class="intro-in"><div class="intro-badge"><svg class="intro-ring" viewBox="0 0 120 120"><circle cx="60" cy="60" r="56"/></svg><img src="' + logo + '" alt="" width="104" height="104"></div>' +
    '<div class="intro-word">' + letters + '</div><p class="intro-tag">Best looks realized</p><div class="intro-bar"><i></i></div></div>';
  (document.body || d).insertBefore(el, (document.body || d).firstChild);
  d.classList.add('intro-on');
  var t0 = Date.now(), MIN = rm ? 350 : first ? 3300 : 1100, done = false, ready = false;
  function go() {
    if (done) return; done = true;
    setTimeout(function () {
      el.classList.add('out'); d.classList.remove('intro-on'); document.dispatchEvent(new Event('rb:introend'));
      try { sessionStorage.setItem('rb-intro', '1'); } catch (e) {}
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, rm ? 250 : 1100);
    }, Math.max(0, MIN - (Date.now() - t0)));
  }
  window.rbIntroDone = go;
  // pages that don't say when they're ready end it once everything has loaded; never longer than 7 seconds
  window.addEventListener('load', function () { ready = true; setTimeout(go, first ? 0 : 150); });
  setTimeout(go, 7000);
  // coming back with the browser's Back button shows the page as it was, without the screen
  window.addEventListener('pageshow', function (e) { if (e.persisted && el.parentNode) { el.parentNode.removeChild(el); d.classList.remove('intro-on'); } });
})();
