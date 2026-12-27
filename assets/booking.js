// "Your booking" page, opened from the confirmation email or after paying on PayMongo.
// Shows the booking status and lets the customer reschedule or cancel within the policy.
import { db, call, demoBar, resetDemo } from './fb.js';
import { clientPushOn, disableClientPush, enableClientPush, installCard, isIOS, netBanner, pushSupported, registerSW, standalone } from './pwa.js';
import { worksOn, celebrate, $, esc, money, priceLabel, fmtTime, fmtDate, DAYS, MONTHS, dowOf, sum, policyOf, availableTimes, bookableDates, timeChips, STARTER, icsFor, brand, LOGO_LG, resizeImage, phNow, monthGrid, shiftMonth, BACK_IC, receiptHTML, loyaltyState, loyaltyStamps, loyaltySummary } from './shared.js';

const q = new URLSearchParams(location.search);
const ID = q.get('id') || '', TOKEN = q.get('t') || '';
const S = {
  b: null, info: null, err: '', loading: true, rc: null, rcFor: '', ref: { busy: false, preview: '', err: '' }, polls: 0, mode: 'view', busy: false,
  rs: { date: '', time: '', barber: '' }, slots: {}, slotsDate: '', slotsLoaded: false, unsub: null,
  justPaid: q.get('paid') === '1' || q.get('booked') === '1', paymentCancelled: q.get('cancelled') === '1',
  proof: { file: null, preview: '', ref: '', err: '', busy: false }, late: { busy: false, err: '' }, rate: { stars: 0, text: '', busy: false, err: '' }
};
const info = () => S.info || STARTER;
const m = n => money(n, info().shop.currency || '₱');

function render() { const a = document.activeElement, id = a && a.id; $('#app').innerHTML = shell(body()); if (id) document.getElementById(id)?.focus({ preventScroll: true });
  // first view of a just-confirmed booking gets a little celebration (once per booking)
  if (S.b && S.b.status === 'booked' && S.justPaid) { const k = 'rb-cel-' + ID; let seen = false; try { seen = !!sessionStorage.getItem(k); sessionStorage.setItem(k, '1'); } catch (_) {} if (!seen) setTimeout(() => celebrate(document.querySelector('.success-mark')), 250); }
}
function shell(inner) {
  const shop = info().shop;
  return `${demoBar('')}<header class="site-head"><div class="wrap head-in"><a class="wordmark" href="./">${brand(shop.wordmark || shop.name)}</a><nav class="site-nav"><a class="lnk acct-lnk" href="account.html" aria-label="My visits"><svg class="ic" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="10" cy="6.5" r="3.2"/><path d="M3.5 17.5a6.5 6.5 0 0113 0"/></svg><span>My visits</span></a><a class="btn btn-sm" href="./#book">Book again</a></nav></div></header>
  <main class="sec"><div class="wrap" style="max-width:760px;display:grid;gap:18px"><a class="pop-back page-back-link" href="./">${BACK_IC}<span>Back to the website</span></a>${inner}</div></main>
  <footer class="site-foot"><div class="wrap"><span>${esc(shop.name)} · ${esc(shop.phone)}</span><span>${esc(shop.address)}</span></div></footer>`;
}
const chipHTML = (kind, icon, label) => `<span class="chip chip-${kind}"><b aria-hidden="true">${icon}</b>${esc(label)}</span>`;

function details(b) {
  // an add-on for the same client (e.g. nails with a hair visit) is paid together at the shop
  const addOns = (b.guests || []).filter(g => g.addOn && !['cancelled', 'expired'].includes(g.status)).flatMap(g => g.prices || []);
  const total = sum(b.services, s => s.price) + sum(addOns, s => s.price), from = [...b.services, ...addOns].some(s => s.priceFrom);
  return `<section class="ticket-card"><div class="tc-top"><b>${fmtDate(b.date)} · ${fmtTime(b.time)}</b><span class="code" aria-label="Booking code">${esc(b.code)}</span></div>
    <div class="tc-body totals" style="font-family:var(--f-body);font-size:15px;gap:10px">
      <div><span class="muted">When</span><b>${fmtDate(b.date, true)}, ${fmtTime(b.time)}</b></div>
      <div><span class="muted">${b.services.some(s => /hair and makeup|balayage|rebond/i.test(s.name)) ? 'Stylist' : 'Barber'}</span><b>${esc(b.barberName || 'Any available · the shop will assign')}</b></div>
      <div><span class="muted">Services</span><b style="text-align:right">${b.services.map(s => `${esc(s.name)} · ${esc(priceLabel(s, info().shop.currency || '₱'))}`).join('<br>')}</b></div>
      ${addOns.length ? `<div><span class="muted">Also in this visit</span><b style="text-align:right">${addOns.map(s => `${esc(s.name)} · ${esc(priceLabel(s, info().shop.currency || '₱'))}`).join('<br>')}</b></div>` : ''}
      <div><span class="muted">Deposit</span><b>${b.deposit.status === 'paid' ? `${m(b.deposit.amount)} paid${b.deposit.method ? ' via ' + esc(methodName(b.deposit.method)) : ''}` : b.deposit.status === 'kept' ? `${m(b.deposit.amount)} kept` : b.deposit.status === 'refunded' ? 'Refunded' : b.deposit.status === 'none' ? 'None needed · pay at the shop' : b.deposit.status === 'refund_due' ? `${m(b.deposit.amount)} · being sent back` : b.proof && b.proof.status === 'review' ? 'GCash screenshot sent · checking' : 'Not paid'}</b></div>
    </div>
    ${b.promo ? `<div class="tc-body totals" style="font-family:var(--f-body);font-size:15px;padding-top:0"><div><span class="muted">Promo ${esc(b.promo.code)}</span><b>−${m(b.promo.off)} at the shop</b></div></div>` : ''}
    ${['paid', 'none'].includes(b.deposit.status) && !['cancelled', 'expired', 'done', 'noshow'].includes(b.status) ? `<div class="tc-cut" aria-hidden="true"></div><div class="tc-body totals" style="font-family:var(--f-body)"><div><span>Pay at the shop</span><b style="font:800 26px/1 var(--f-display)">${from ? 'from ' : ''}${m(Math.max(0, total - (b.promo ? b.promo.off : 0) - (b.deposit.status === 'paid' ? b.deposit.amount || 0 : 0)))}</b></div></div>` : ''}
    </section>`;
}
// A second person booked in the same go (book for two): shown on the main booking, with their own link.
function guestsCard(b) {
  const gs = b.guests || []; if (!gs.length) return '';
  const word = { booked: 'Confirmed', pending_payment: 'Waiting for deposit', cancelled: 'Cancelled', expired: 'Not confirmed', needs_attention: 'We’ll call you', done: 'Completed', noshow: 'Missed' };
  const self = g => String(g.name).trim().toLowerCase() === String(b.name).trim().toLowerCase(); // same client, another kind of service (e.g. nails)
  return `<section class="panel"><div class="panel-h"><h2>${gs.every(self) ? 'Also in your visit' : 'Also booked'}</h2></div>${gs.map(g => `<div class="row" style="justify-content:space-between;gap:10px;flex-wrap:wrap">
    <div><b>${self(g) ? esc((g.services || []).join(' + ') || 'Your other service') : esc(g.name)}</b><div class="muted small">${(g.services || []).length && !self(g) ? esc(g.services.join(' + ')) + '<br>' : ''}${fmtDate(g.date)}, ${fmtTime(g.time)} with ${esc(g.barberName || 'a barber')} · ${esc(word[g.status] || g.status)}</div></div>
    <a class="btn btn-sm" href="booking.html?id=${encodeURIComponent(g.id)}&t=${encodeURIComponent(g.token)}">${self(g) ? 'Open' : 'Their booking'}</a></div>`).join('')}</section>`;
}
function loyaltyCard(b) {
  const L = b.loyalty; if (!L || !L.every) return '';
  const st = loyaltyState(L, L.visits);
  return `<section class="loyalty"><div><p class="eyebrow">Loyalty card</p><h2>${st.next ? esc(st.line) : `${st.k} of ${L.every} visits`}</h2><p class="muted small">${st.next ? 'Show this page at checkout.' : esc(st.line) + '.'} ${esc(loyaltySummary(L).replace(/^v/, 'V'))}. Visits count once you’ve paid at the shop.</p></div>
    <div class="stamps" aria-hidden="true">${loyaltyStamps(L, st.k)}</div></section>`;
}
const methodName = k => ({ gcash: 'GCash', paymaya: 'Maya', card: 'card', qrph: 'QR Ph', grab_pay: 'GrabPay' }[k] || k);
// ---------- pay by InstaPay QR (GCash, Maya or any bank app), then upload the screenshot ----------
// The shop uploads only the QR (Shop setup); the branded frame around it is drawn here, so a new QR is just a new upload.
function qrFrame(g, amt, ppl) {
  const sh = info().shop || {};
  return `<figure class="qr-frame" aria-label="InstaPay QR code for the down payment">
    <div class="qf-head"><img src="assets/logo-192.png" alt="" width="64" height="64"><b>${esc(sh.wordmark || 'R3AL BARBERS')}</b><span>${esc([sh.city || 'Antipolo', sh.tagline || 'Best looks realized.'].filter(Boolean).join(' · '))}</span><i aria-hidden="true"></i></div>
    <div class="qf-card"><p class="qf-title">Scan to pay your <em>down payment</em></p><p class="qf-amt">${m(amt)}${ppl > 1 ? ' <small>for 2 people</small>' : ''}</p>
      <img class="qf-qr" src="${esc(g.qr)}" alt="InstaPay QR code" loading="eager">
      ${g.name ? `<p class="qf-name">${esc(g.name)}</p>` : ''}<p class="qf-sub"><span class="qf-ip">InstaPay</span> QR Ph · GCash, Maya or any bank app</p></div>
    <figcaption>On this phone? <a href="${esc(g.qr)}" target="_blank" rel="noopener" download="real-barbers-qr.png">Save the QR</a>, then choose <b>Upload QR</b> in your app.</figcaption></figure>`;
}
function gcashPay(b) {
  const pol = b.policy, ppl = 1 + (b.guests || []).length, amt = pol.deposit * ppl, P = S.proof, g = b.gcash || {};
  if (b.proof && b.proof.status === 'review') return `<div class="status-hero">${chipHTML('info', '◷', 'Checking your payment')}<h1>Got your screenshot</h1>
    <p class="muted">We’re matching it with our GCash. You’ll get a text and email once your booking is confirmed, usually within the hour during shop hours. Your slot${ppl > 1 ? 's stay' : ' stays'} reserved meanwhile.</p></div>${details(b)}${guestsCard(b)}`;
  const left = Math.max(0, Math.ceil((b.holdUntil - Date.now()) / 60000));
  if (!left) return `<div class="status-hero">${chipHTML('mute', '–', 'Not confirmed')}<h1>Your hold ran out</h1><p class="muted">The screenshot didn’t arrive within the time limit, so the slot was released. Already paid? Call <b>${esc(info().shop.phone)}</b> and we’ll sort it out.</p><a class="btn btn-accent btn-lg" href="${esc(b.rebook || './#book')}">Book again</a></div>`;
  return `<div class="status-hero">${chipHTML('warn', '●', 'Waiting for deposit')}<h1>Pay the down payment</h1><p class="muted">Your slot${ppl > 1 ? 's are' : ' is'} held for ${left} more minute${left === 1 ? '' : 's'}. Pay ${m(amt)} by InstaPay QR, then upload the screenshot here.</p></div>
    <section class="panel gcash-steps">
      ${g.qr ? qrFrame(g, amt, ppl) : ''}
      <ol class="steps-ol">
        <li><span>${g.qr ? `Open <b>GCash, Maya or your bank app</b>, tap <b>Scan QR</b> (or <b>Upload QR</b> if you saved it) and pay <b class="big">${m(amt)}</b>${ppl > 1 ? ' (2 people)' : ''}.` : `Pay <b class="big">${m(amt)}</b>${ppl > 1 ? ' (2 people)' : ''} by GCash or InstaPay to the number below.`}
          ${g.number ? `<small class="alt-pay">${g.qr ? 'No QR scanner? ' : ''}Send to <b>${esc(g.number)}</b>${g.name ? ` · ${esc(g.name)}` : ''} (GCash, or InstaPay from Maya or any bank) <button type="button" class="btn btn-sm btn-ghost" data-act="copy" data-text="${esc(String(g.number).replace(/\s/g, ''))}">Copy number</button></small>` : ''}</span></li>
        <li><span>Take a screenshot of the receipt that shows the amount and reference number.</span></li>
        <li><span>Upload it below. We confirm it and text you.</span></li>
      </ol>
      <label class="drop${P.preview ? ' has' : ''}" for="proof-file">${P.preview ? `<img src="${P.preview}" alt="Your screenshot">` : '<b>Choose screenshot</b><small>JPG or PNG from your gallery</small>'}<input id="proof-file" type="file" accept="image/*" hidden></label>
      <div class="field"><label for="proof-ref">Reference number (optional)</label><input id="proof-ref" inputmode="numeric" value="${esc(P.ref)}" placeholder="e.g. 5012 345 678" maxlength="20"></div>
      ${P.err ? `<p class="err" role="alert">${esc(P.err)}</p>` : ''}
      <button type="button" class="btn btn-accent btn-lg" data-act="sendProof" ${P.file && !P.busy ? '' : 'disabled'}>${P.busy ? '<span class="spinner"></span> Uploading…' : 'Upload screenshot'}</button>
      <p class="muted small">Wrong amount or no screenshot means the booking isn’t confirmed. Questions? Call ${esc(info().shop.phone)}.</p>
    </section>${details(b)}${guestsCard(b)}`;
}
// ---------- on the day: live queue and "running late" ----------
function todayCards(b) {
  if (b.date !== phNow().date) return '';
  const Q = b.queue, pol = b.policy, mins = Math.round((b.startAt - Date.now()) / 60000);
  const queue = Q ? `<section class="panel live"><div class="panel-h"><h2>${Q.ahead ? `${Q.ahead} ahead of you` : 'You’re next'}</h2><span class="live-dot">Live</span></div>
    <p class="muted small">${Q.ahead ? `${esc(b.barberName || 'Your barber')} has ${Q.ahead} client${Q.ahead === 1 ? '' : 's'} before you today${Q.inChair ? ', one in the chair now' : ''}.` : `${esc(b.barberName || 'Your barber')} has no one else booked before you.`} Updated ${new Date(Q.at).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' })}.</p></section>` : '';
  const canLate = mins <= 180 && mins > -30;
  const late = !canLate ? '' : b.late ? `<section class="panel"><div class="panel-h"><h2>We know you’re running late</h2></div><p class="muted small">You told us about ${b.late.mins} minutes. If you’re ${pol.lateMinutes} minutes late or more, your slot may go to a walk-in. We’ll fit you in at the next free time if we can.</p></section>`
    : `<section class="panel"><div class="panel-h"><h2>Running late?</h2></div><p class="muted small" style="margin-bottom:10px">Let us know so we can plan. ${(b.deposit && b.deposit.status === 'none') ? `If you’re ${pol.lateMinutes} minutes late or more, your slot may go to a walk-in and we’ll fit you in at the next free time.` : `You have ${pol.lateMinutes} minutes. After that, the down payment is kept and the full price is still due.`}</p>
      <div class="row">${[5, 10, 15].map(n => `<button type="button" class="btn" data-act="late" data-v="${n}" ${S.late.busy ? 'disabled' : ''}>${n} min late</button>`).join('')}</div>${S.late.err ? `<p class="err">${esc(S.late.err)}</p>` : ''}</section>`;
  return queue + late;
}
const addMin = (t, n) => { const [h, mm] = t.split(':').map(Number), x = h * 60 + mm + n; return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };
// ---------- after the visit: rate it, see the cut ----------
// Reference photo: show the barber the cut you want (only the shop sees it)
function refCard(b) {
  if (!['booked', 'pending_payment', 'waiting'].includes(b.status)) return '';
  const R = S.ref, has = !!b.refPhoto;
  return `<section class="ticket ref-card"><div class="row" style="justify-content:space-between;align-items:flex-start"><div><h2>Photo of the cut you want</h2><p class="muted small">${has ? 'Sent. Your barber sees it before your visit.' : 'Optional. Add a picture or screenshot of a cut you like.'}</p></div>${has ? '<span class="chip chip-good"><b aria-hidden="true">✓</b>Sent</span>' : ''}</div>
    ${R.preview ? `<img class="ref-img" src="${R.preview}" alt="Your reference photo">` : ''}
    ${R.err ? `<p class="err">${esc(R.err)}</p>` : ''}
    <div class="row"><label class="btn btn-sm${has ? '' : ' btn-accent'}">${R.busy ? '<span class="spinner"></span> Sending…' : has ? 'Replace photo' : 'Add a photo'}<input type="file" id="ref-file" accept="image/*" hidden ${R.busy ? 'disabled' : ''}></label>${has ? '<button type="button" class="btn btn-sm btn-ghost" data-act="refRemove">Remove</button>' : ''}</div></section>`;
}
// The receipt from checkout, shown right on the booking page (and as its own page to keep)
function receiptCard(b) {
  if (!b.receipt) return '';
  const key = b.receipt.id;
  if (S.rcFor !== key) { S.rcFor = key; S.rc = null; call('getReceipt', b.receipt).then(r => { S.rc = r; render(); }).catch(() => { S.rc = 'err'; render(); }); }
  const link = `receipt.html?id=${encodeURIComponent(b.receipt.id)}&t=${encodeURIComponent(b.receipt.t)}`;
  return `<section class="ticket rc-card"><div class="row" style="justify-content:space-between"><h2>Your receipt</h2><a class="link-btn" href="${esc(link)}">Open receipt</a></div>
    ${S.rc === null ? '<p class="muted small"><span class="spinner"></span> Loading…</p>' : S.rc === 'err' ? `<p class="muted small">Couldn’t load it right now. <a href="${esc(link)}">Open the receipt page</a>.</p>` : receiptHTML(S.rc, info().shop.currency || '₱')}</section>`;
}
function rateCard(b) {
  const shop = info().shop;
  if (b.rating) return `<section class="panel"><div class="panel-h"><h2>Thanks for the rating!</h2><span class="stars" aria-label="${b.rating.stars} stars">${'★'.repeat(b.rating.stars)}<span>${'★'.repeat(5 - b.rating.stars)}</span></span></div>
    ${b.rating.text ? `<p class="muted">“${esc(b.rating.text)}”</p>` : ''}${b.rating.stars >= 4 && shop.googleUrl ? `<p class="small" style="margin-top:10px">Would you post it on ${esc(shop.ratingSource || 'Google')} too? It helps other people find us. </p><a class="btn btn-accent" href="${esc(shop.googleUrl)}" target="_blank" rel="noopener" style="margin-top:8px">★ Leave a review</a>` : ''}</section>`;
  const R = S.rate;
  return `<section class="panel rate"><div class="panel-h"><h2>How was your cut?</h2></div>
    <div class="rate-stars" role="radiogroup" aria-label="Your rating">${[1, 2, 3, 4, 5].map(n => `<button type="button" role="radio" data-act="rateStar" data-v="${n}" aria-checked="${R.stars === n}" aria-label="${n} star${n > 1 ? 's' : ''}" class="${n <= R.stars ? 'on' : ''}">★</button>`).join('')}</div>
    <div class="field"><label for="rate-text">Anything to tell ${esc(b.barberName || 'us')}? (optional)</label><textarea id="rate-text" rows="2" maxlength="400" placeholder="What you liked, what we can do better">${esc(R.text)}</textarea></div>
    ${R.err ? `<p class="err">${esc(R.err)}</p>` : ''}<button type="button" class="btn btn-accent" data-act="sendRate" ${R.stars && !R.busy ? '' : 'disabled'}>${R.busy ? '<span class="spinner"></span>' : 'Send rating'}</button>
    <p class="muted small" style="margin-top:8px">The shop may show good ratings on the website with your first name.</p></section>`;
}
const cutCard = b => b.cutPhoto ? `<section class="panel"><div class="panel-h"><h2>Your cut</h2></div><img class="cut-photo" src="${b.cutPhoto}" alt="Photo of your haircut"><p class="muted small" style="margin-top:8px">Show this next time to get the same cut.</p></section>` : '';
// ---------- walk-in ticket (joined from the QR poster) ----------
// Phone notifications for this booking (and the client's later ones on this phone)
function pushCard(b, walkin) {
  const on = clientPushOn(), ios = isIOS() && !standalone() && !pushSupported();
  return `<section class="panel push-card"><div class="row" style="justify-content:space-between;flex-wrap:nowrap;gap:12px"><div><h2 style="margin:0">${on ? 'Notifications on' : 'Get notified on this phone'}</h2>
    <p class="muted small" style="margin:4px 0 0">${walkin ? 'We’ll tell you when you’re next, so you can step out while you wait.' : 'Your confirmation, a reminder the day before and 2 hours before, and any change to your booking.'}${ios ? ' On iPhone, add REAL Barbers to your Home Screen first.' : ''}</p>${S.push && S.push.err ? `<p class="err small">${esc(S.push.err)}</p>` : ''}</div>
    ${on ? '<button class="btn btn-sm btn-ghost" data-act="pushOff">Turn off</button>' : `<button class="btn btn-sm btn-primary" data-act="pushOn" ${S.push && S.push.busy ? 'disabled' : ''}>${S.push && S.push.busy ? '<span class="spinner"></span>' : ios ? 'How to' : 'Turn on'}</button>`}</div></section>`;
}
function walkinView(b) {
  const Q = b.queue;
  if (b.status === 'inchair') return `<div class="status-hero">${chipHTML('good', '✂', 'In the chair')}<h1>You’re up, ${esc(String(b.name).split(' ')[0])}</h1><p class="muted">Enjoy your cut.</p></div>`;
  if (b.status !== 'waiting') return `<div class="status-hero">${chipHTML('mute', '–', b.status === 'done' ? 'Completed' : 'Not in the queue')}<h1>${b.status === 'done' ? 'Thanks for visiting' : 'You’re no longer in the queue'}</h1><a class="btn btn-accent" href="./#book">Book your next cut</a></div>${b.status === 'done' ? receiptCard(b) + rateCard(b) + cutCard(b) + loyaltyCard(b) : ''}`;
  return `<div class="status-hero walkin-ticket"><p class="eyebrow">Walk-in queue · ${fmtDate(b.date)}</p><div class="qbig" aria-label="Queue number">#${esc(Q ? Q.queueNo : '')}</div>
    <h1>${Q && Q.ahead ? `${Q.ahead} ahead of you` : 'You’re next'}</h1><p class="muted">Stay close to the shop. We’ll call your name. This page updates by itself.</p><span class="live-dot">Live</span></div>${pushCard(b, true)}${refCard(b)}`;
}

function body() {
  if (!ID || !TOKEN) return `<div class="status-hero"><h1>Booking not found</h1><p class="muted">Open the link from your confirmation email.</p></div>`;
  if (S.loading) return `<div class="center"><div><span class="spinner"></span><p class="muted">Loading your booking…</p></div></div>`;
  if (!S.b) return `<div class="status-hero"><h1>Booking not found</h1><p class="muted">${esc(S.err || 'Check the link in your email, or call the shop.')}</p></div>`;
  const b = S.b, pol = b.policy;
  if (S.mode === 'reschedule') return rescheduleView(b);
  if (b.source === 'walk-in' || (b.queue && b.queue.walkin)) return walkinView(b);
  if (S.mode === 'cancel') return `<div class="status-hero"><h1>Cancel this booking?</h1><p class="muted">${(b.deposit && b.deposit.status === 'none') ? 'There’s no down payment on this booking.' : (b.startAt || 0) - Date.now() >= (pol.cancelHours || 48) * 3600e3 ? `It’s more than ${pol.cancelHours || 48} hours away, so we’ll send your ${m(b.deposit.amount || pol.deposit)} down payment back.` : `It’s less than ${pol.cancelHours || 48} hours away, so your ${m(b.deposit.amount || pol.deposit)} down payment isn’t refunded.`}${b.canReschedule ? ' You can move the booking to another time instead.' : ''}</p></div>
    ${details(b)}${S.err ? `<p class="err">${esc(S.err)}</p>` : ''}
    <div class="row"><button class="btn btn-danger" data-act="doCancel" ${S.busy ? 'disabled' : ''}>${S.busy ? '<span class="spinner"></span> Cancelling…' : 'Yes, cancel my booking'}</button>${b.canReschedule ? '<button class="btn" data-act="mode" data-v="reschedule">Reschedule instead</button>' : ''}<button class="btn btn-ghost" data-act="mode" data-v="view">Keep my booking</button></div>`;

  switch (b.status) {
    case 'pending_payment': {
      if (b.payMethod === 'gcash') return gcashPay(b);
      if (S.justPaid && S.polls < 20) return `<div class="status-hero">${chipHTML('info', '◷', 'Confirming payment')}<h1>Almost done</h1><p class="muted"><span class="spinner"></span> We’re confirming your payment with PayMongo. This usually takes a few seconds.</p></div>${details(b)}`;
      const left = Math.max(0, Math.ceil((b.holdUntil - Date.now()) / 60000));
      const ppl = 1 + (b.guests || []).length;
      return `<div class="status-hero">${chipHTML('warn', '●', 'Waiting for deposit')}<h1>${S.paymentCancelled ? 'Payment not finished' : 'Finish your booking'}</h1>
        <p class="muted">Your slot${ppl > 1 ? 's are' : ' is'} held for ${left} more minute${left === 1 ? '' : 's'}. Pay the ${m(pol.deposit * ppl)} deposit${ppl > 1 ? 's for 2 people' : ''} to confirm.</p>
        ${b.checkoutUrl ? `<a class="btn btn-accent btn-lg" href="${esc(b.checkoutUrl)}">Pay ${m(pol.deposit * ppl)} deposit${ppl > 1 ? 's' : ''}</a>` : ''}</div>${details(b)}${guestsCard(b)}`;
    }
    case 'booked': return `<div class="status-hero">${S.justPaid ? '<span class="success-mark" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>' : chipHTML('good', '✓', 'Confirmed')}<h1>${S.justPaid ? 'You’re booked!' : 'See you ' + fmtDate(b.date)}</h1>
        <p class="muted">${fmtTime(b.time)} with ${esc(b.barberName || 'your barber')}. Please arrive on time: ${(b.deposit && b.deposit.status === 'none') ? `if you’re ${pol.lateMinutes} minutes late or more, your slot may go to a walk-in.` : `you have ${pol.lateMinutes} minutes; after that the down payment is kept and the full price is still due.`}</p></div>
        ${todayCards(b)}
        ${pushCard(b)}
        ${refCard(b)}
        ${details(b)}
        ${guestsCard(b)}
        ${loyaltyCard(b)}
        <div class="actions-row"><button class="btn btn-primary" data-act="ics">Add to calendar</button><a class="btn" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(info().shop.name + ' ' + info().shop.address)}" target="_blank" rel="noopener">Get directions</a><button class="btn btn-ghost" data-act="copyCode">Copy booking code</button></div>
        <section class="panel"><div class="panel-h"><h2>Need to change it?</h2></div>
          <p class="muted small" style="margin-bottom:12px">${b.canReschedule ? `You can reschedule online up to ${pol.rescheduleHours} hours before your appointment.` : `Online rescheduling closes ${pol.rescheduleHours} hours before your appointment. Call the shop if you need help.`}</p>
          <div class="row">${b.canReschedule ? '<button class="btn btn-primary" data-act="mode" data-v="reschedule">Reschedule</button>' : ''}${b.canCancel ? '<button class="btn btn-danger" data-act="mode" data-v="cancel">Cancel booking</button>' : ''}<span class="muted small">Shop: <b>${esc(info().shop.phone)}</b></span></div>${b.callToCancel ? `<p class="muted small call-cancel">Your appointment is less than ${(b.policy && b.policy.cancelCutoffHours) ?? 2} hours away. To cancel or change it, call <b>${esc(info().shop.phone)}</b>.</p>` : ''}</section>`;
    case 'expired': return `<div class="status-hero">${chipHTML('mute', '–', 'Not confirmed')}<h1>Your hold ran out</h1><p class="muted">The deposit wasn’t paid within ${pol.holdMinutes} minutes, so the slot was released. No money was taken.</p><a class="btn btn-accent btn-lg" href="${esc(b.rebook || './#book')}">Book again</a></div>`;
    case 'cancelled': return `<div class="status-hero">${chipHTML('mute', '–', 'Cancelled')}<h1>${b.proof && b.proof.status === 'rejected' ? 'We couldn’t confirm your payment' : 'Booking cancelled'}</h1><p class="muted">${b.proof && b.proof.status === 'rejected' ? `We couldn’t match your GCash screenshot to a payment, so this booking for ${fmtDate(b.date)}, ${fmtTime(b.time)} isn’t confirmed. If you did pay, call <b>${esc(info().shop.phone)}</b> and we’ll fix it.` : `This booking for ${fmtDate(b.date)}, ${fmtTime(b.time)} is cancelled.${b.deposit && b.deposit.status === 'refund_due' ? ` We’ll send your ${m(b.deposit.amount)} down payment back.` : ''}`}</p><a class="btn btn-accent" href="${esc(b.rebook || './#book')}">Make a new booking</a></div>${details(b)}`;
    case 'needs_attention': return `<div class="status-hero">${chipHTML('warn', '!', 'We’ll call you')}<h1>We got your deposit</h1><p class="muted">Someone confirmed the same time while you were paying. The shop will call you to pick a new time or refund your deposit. You can also call <b>${esc(info().shop.phone)}</b>.</p></div>${details(b)}`;
    case 'done': return `<div class="status-hero">${chipHTML('good', '✓', 'Completed')}<h1>Thanks for visiting</h1><p class="muted">See you on your next cut.</p><a class="btn btn-accent" href="${esc(b.rebook || './#book')}">Book the same again</a><p class="muted small" style="margin-top:8px">Same service and barber, you just pick the day.</p></div>${receiptCard(b)}${rateCard(b)}${cutCard(b)}${loyaltyCard(b)}`;
    case 'noshow': return `<div class="status-hero">${chipHTML('bad', '✕', 'Missed')}<h1>We missed you</h1><p class="muted">${b.gaveToWalkin ? `You were more than ${b.policy.lateMinutes} minutes late, so your slot went to a walk-in${(b.deposit && b.deposit.status === 'none') ? '' : ' and the deposit was kept'}, per the booking policy. Still on your way? Call <b>${esc(info().shop.phone)}</b> and we’ll fit you in if we can.` : ((b.deposit && b.deposit.status === 'none') ? 'This appointment was marked as missed.' : 'This appointment was marked as missed and the deposit was kept, per the booking policy.')}</p><a class="btn btn-accent" href="${esc(b.rebook || './#book')}">Book again</a></div>`;
    default: return `<div class="status-hero">${chipHTML('info', '◷', 'In progress')}<h1>${fmtDate(b.date)}, ${fmtTime(b.time)}</h1></div>${details(b)}`;
  }
}

function rescheduleView(b) {
  const I = info(), r = S.rs, services = (I.services || []).filter(s => b.serviceIds.includes(s.id));
  const group = (services[0] && services[0].group) || 'him';
  const bars = (I.barbers || []).filter(x => (x.groups || ['him']).includes(group));
  const times = r.date ? availableTimes(I, { services, date: r.date, barberId: r.barber, ignoreBookingId: b.id }, S.slots) : [];
  return `<div class="status-hero"><h1>Pick a new time</h1><p class="muted">Currently ${fmtDate(b.date)}, ${fmtTime(b.time)}${b.barberName ? ` with ${esc(b.barberName)}` : ''}. Your deposit carries over.</p></div>
  <section class="step"><div class="step-h"><span class="n">1</span><h3>${group === 'her' ? 'Stylist' : 'Barber'}</h3></div>
    <div class="pick"><button type="button" class="pickcard" data-act="rsBarber" data-id="" aria-pressed="${!r.barber}"><b>Any available</b></button>${bars.map(x => `<button type="button" class="pickcard" data-act="rsBarber" data-id="${esc(x.id)}" aria-pressed="${r.barber === x.id}"><b>${esc(x.name)}</b><small>${esc(x.title || '')}</small></button>`).join('')}</div></section>
  <section class="step"><div class="step-h"><span class="n">2</span><h3>Date and time</h3>${r.date && r.time ? `<span class="done">${fmtDate(r.date)}, ${fmtTime(r.time)}</span>` : ''}</div>
    ${monthGrid({ dates: bookableDates(I).map(d => ({ ...d, off: !!(r.barber && !worksOn(bars.find(y => y.id === r.barber), d.date, I)) })), selected: r.date, act: 'rsDate', month: r.calM, navAct: 'rsCal' })}
    ${r.date ? (S.slotsLoaded ? timeChips(times, r.time, 'rsTime') : '<p class="muted small"><span class="spinner"></span> Checking free times…</p>') : '<p class="muted small">Pick a date.</p>'}</section>
  ${S.err ? `<p class="err" role="alert">${esc(S.err)}</p>` : ''}
  <div class="row"><button class="btn btn-primary btn-lg" data-act="doReschedule" ${r.date && r.time && !S.busy ? '' : 'disabled'}>${S.busy ? '<span class="spinner"></span> Moving…' : 'Move my booking'}</button><button class="btn btn-ghost" data-act="mode" data-v="view">Back</button></div>`;
}

function watchSlots() {
  const d = S.rs.date; if (!d || d === S.slotsDate) return;
  if (S.unsub) S.unsub();
  S.slotsDate = d; S.slots = {}; S.slotsLoaded = false;
  S.unsub = db.collection('slots').where('date', '==', d).onSnapshot(s => { S.slots = Object.fromEntries(s.docs.map(x => [x.id, x.data()])); S.slotsLoaded = true; render(); }, () => { S.slotsLoaded = true; render(); });
}

async function load() {
  try {
    const [b, inf] = await Promise.all([call('getBooking', { id: ID, token: TOKEN }), db.doc('public/info').get()]);
    S.b = b; S.info = inf.exists ? inf.data() : null; S.err = '';
  } catch (e) { S.err = e.message; }
  S.loading = false; render();
  if (S.b && S.justPaid && S.b.status === 'pending_payment' && S.b.payMethod !== 'gcash' && S.polls < 20) { S.polls++; setTimeout(load, 3000); }
  // live updates: walk-in queue every 30 s, the day's queue every minute, a screenshot under review every minute
  clearTimeout(S.refresh);
  const b = S.b;
  if (b && S.mode === 'view' && ((b.queue && b.queue.walkin) || (b.status === 'booked' && b.date === phNow().date) || (b.proof && b.proof.status === 'review' && b.status === 'pending_payment'))) S.refresh = setTimeout(quiet, b.queue && b.queue.walkin ? 30000 : 60000);
}
async function quiet() { if (document.activeElement && document.activeElement.matches('input,textarea')) { S.refresh = setTimeout(quiet, 30000); return; } await load(); }
const fileToData = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });

const ACT = {
  resetDemo,
  async pushOn() {
    if (isIOS() && !standalone() && !pushSupported()) { const { install } = await import('./pwa.js'); install('REAL Barbers'); return; }
    S.push = { busy: true, err: '' }; render();
    const r = await enableClientPush(ID, TOKEN); S.push = { busy: false, err: r.error || '' }; render(); if (r.ok) toast('Notifications are on');
  },
  async pushOff() { await disableClientPush(ID, TOKEN); S.push = { busy: false, err: '' }; render(); toast('Notifications off on this phone'); },
  async refRemove() { try { S.b = { ...S.b, ...(await call('removeRefPhoto', { id: ID, token: TOKEN })) }; S.ref = { busy: false, preview: '', err: '' }; } catch (e) { S.ref.err = e.message || 'Couldn’t remove it.'; } render(); },
  rsCal(el) { S.rs.calM = shiftMonth(el.dataset.m, +el.dataset.v); render(); },
  async copy(el) { try { await navigator.clipboard.writeText(el.dataset.text); toast('Copied'); } catch (_) { toast(el.dataset.text); } },
  async sendProof() {
    const P = S.proof; P.ref = $('#proof-ref')?.value || P.ref; P.busy = true; P.err = ''; render();
    try {
      let blob = await resizeImage(P.file, 1280, 0.72), data = await fileToData(blob);
      if (data.length > 880000) { blob = await resizeImage(P.file, 960, 0.6); data = await fileToData(blob); }
      S.b = { ...S.b, ...(await call('submitProof', { id: ID, token: TOKEN, image: data, ref: P.ref })) };
      toast('Screenshot sent. We’ll confirm it soon.');
    } catch (e) { P.err = e.message || 'Upload failed. Try again.'; }
    P.busy = false; render(); load();
  },
  async late(el) {
    S.late.busy = true; S.late.err = ''; render();
    try { S.b = { ...S.b, ...(await call('runningLate', { id: ID, token: TOKEN, mins: +el.dataset.v })) }; toast('Thanks, the shop knows.'); }
    catch (e) { S.late.err = e.message; }
    S.late.busy = false; render();
  },
  rateStar(el) { S.rate.stars = +el.dataset.v; S.rate.text = $('#rate-text')?.value || S.rate.text; render(); },
  async sendRate() {
    const R = S.rate; R.text = $('#rate-text')?.value || ''; R.busy = true; R.err = ''; render();
    try { S.b = { ...S.b, ...(await call('rateVisit', { id: ID, token: TOKEN, stars: R.stars, text: R.text })) }; }
    catch (e) { R.err = e.message; }
    R.busy = false; render();
  },
  ics() {
    const b = S.b, shop = info().shop;
    const data = icsFor({ title: `${shop.name}: ${b.services.map(s => s.name).join(', ')}`, date: b.date, time: b.time, mins: b.mins, location: shop.address, description: `${b.barberName ? `With ${b.barberName}. ` : ''}Booking code ${b.code}. Arrive on time: ${b.policy.lateMinutes}+ minutes late and your slot may go to a walk-in.` });
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: 'text/calendar' })); a.download = `booking-${b.code}.ics`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  },
  async copyCode() { try { await navigator.clipboard.writeText(S.b.code); toast('Booking code copied'); } catch (_) { toast(S.b.code); } },
  mode(el) { S.mode = el.dataset.v; S.err = ''; if (S.mode === 'reschedule') { S.rs = { date: '', time: '', barber: S.b.barberId || '' }; } render(); },
  rsBarber(el) { S.rs.barber = el.dataset.id; S.rs.time = ''; render(); },
  rsDate(el) { S.rs.date = el.dataset.v; S.rs.time = ''; watchSlots(); render(); },
  rsTime(el) { S.rs.time = el.dataset.v; S.err = ''; render(); },
  async doReschedule() {
    S.busy = true; S.err = ''; render();
    try { S.b = await call('rescheduleBooking', { id: ID, token: TOKEN, ...S.rs, barberId: S.rs.barber }); S.mode = 'view'; toast('Booking moved. We sent you a confirmation.'); }
    catch (e) { S.err = e.message; if (e.code === 'already-exists') S.rs.time = ''; }
    S.busy = false; render();
  },
  async doCancel() {
    S.busy = true; S.err = ''; render();
    try { S.b = await call('cancelBooking', { id: ID, token: TOKEN }); S.mode = 'view'; }
    catch (e) { S.err = e.message; }
    S.busy = false; render();
  }
};
let tt;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(tt); tt = setTimeout(() => t.hidden = true, 3000); }
document.addEventListener('click', e => { const el = e.target.closest('[data-act]'); if (!el || el.disabled) return; const f = ACT[el.dataset.act]; if (f) f(el, e); });
document.addEventListener('change', async e => {
  if (e.target.id === 'ref-file') {
    const f = e.target.files && e.target.files[0]; if (!f) return;
    S.ref = { busy: true, preview: '', err: '' }; render();
    try { const data = await fileToData(await resizeImage(f, 900, 0.78)); S.b = { ...S.b, ...(await call('addRefPhoto', { id: ID, token: TOKEN, image: data })) }; S.ref = { busy: false, preview: data, err: '' }; }
    catch (err) { S.ref = { busy: false, preview: '', err: err.message || 'Couldn’t send the photo. Try another one.' }; }
    render(); return;
  }
  if (e.target.id !== 'proof-file') return;
  const f = e.target.files && e.target.files[0]; if (!f) return;
  if (!/^image\//.test(f.type)) { S.proof.err = 'Choose an image (a screenshot from your gallery).'; render(); return; }
  S.proof.ref = $('#proof-ref')?.value || S.proof.ref;
  S.proof.file = f; S.proof.err = ''; S.proof.preview = await fileToData(await resizeImage(f, 600, 0.7)); render();
});

render();
if (ID && TOKEN) load();
registerSW('sw.js'); netBanner('You’re offline. Your booking will update when the internet is back.'); installCard({ text: 'Keep this booking, get reminders and book again in two taps.' });
