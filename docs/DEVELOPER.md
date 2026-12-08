# For developers

How the code is organized, how to run the tests, security notes, and how the dashboard pieces (tabs, confirmations, search, offline) work.

## Tests

- `cd functions && npm test`: server rules and messages.
- `node --test tests/unit/*.test.mjs`: the dashboard's money math (checkout totals, split bills, cash drawer, commission, late deductions, coupons, cutoffs, payslip net pay), payment fees, VAT, SSS / PhilHealth / Pag-IBIG (checked against the published examples), one-day schedule changes, CSV import, the no-show model (it must learn a known pattern and beat guessing), forecast scoring, and the evaluation scoring.
- `python tests/e2e/run.py`: the website and dashboard in a real browser, in demo mode: online booking and its alert, checkout (cash and split), coupons, payslips adding up, the owner's code, offline checkout, the no-show model and accuracy panel, the evaluation questionnaire and its results, held sales with card fees and VAT, ordering from a supplier and receiving it, contributions and the payroll lock, the PIN kiosk and an approved extra day reaching the website, the Help page for each role, keyboard use, contrast and labels. First time: `pip install playwright && python -m playwright install chromium`.
- `cd tests/rules && npm install && npm test`: the database security rules, against Firebase's emulator (needs Java 11+): the owner needs the two-step code, the front desk can't read pay, private ID numbers or bills, a barber sees only their own payslip, a locked payroll can't change, nobody writes time slots or gives themselves owner powers.
- GitHub runs the first three on every push (`.github/workflows/tests.yml`). Run the rules tests before every change to `firestore.rules`.

## Security

What protects the site, and what to do after a deploy.

- **Who can read and change records:** `firestore.rules` and `storage.rules` (see the section below). Website photos can only be uploaded or deleted by the owner, or an account the owner PIN has unlocked, and only as JPG, PNG, WebP or GIF (no SVG, which can carry scripts).
- **Abuse limits.** The public endpoints count calls per network: bookings (15 an hour), login codes (10 sends and 30 checks an hour), promo code checks (30 an hour, so codes can't be guessed), waitlist (10 an hour), payment and reference photos (20 an hour), the walk-in queue (40 an hour, roomy because walk-ins share the shop's Wi-Fi). Login codes, two-step codes and the owner PIN count wrong tries in a transaction, so a burst of guesses sent at the same moment still counts one by one.
- **My visits log-in** gives the same answer whether or not a number has visited, so it can't be used to check who is a client. Numbers with no visit get no text.
- **Staff accounts** (barbers) can't send trim reminders, pull official receipt numbers or sync Facebook photos; those need the front desk or the owner.
- **Browser protections** (in `firebase.json`, Firebase Hosting only, not the GitHub Pages preview): a Content-Security-Policy that only allows scripts from this site and Google's Firebase files, no framing by other sites, HTTPS only, no MIME sniffing, and camera and microphone off. Booking, receipt, My visits and time clock links carry a private token, so those pages never send their address to other sites.

After deploying (`firebase deploy --only hosting,firestore,storage,functions`):

1. **Abuse counters clean themselves up.** `firestore.indexes.json` sets a time-to-live on `rateLimits.exp`, so the deploy above turns it on. Nothing to click. (Check: Google Cloud console → Firestore → Time-to-live shows `rateLimits`.)
2. **App Check (recommended).** It makes sure calls come from your own website, not a script or bot.
   1. Firebase console → **App Check** → your web app → **reCAPTCHA Enterprise** → create a key for your domain(s) (`<project>.web.app`, `r3albarbers.com`). Free up to 10,000 checks a month.
   2. Paste the site key into `APP_CHECK_SITE_KEY` in `public/assets/firebase-config.js` and `firebase deploy --only hosting`.
   3. Wait a day, then look at Firebase console → App Check → **Metrics**: almost every request should be "Verified".
   4. Then switch it on: in the console, **Enforce** for Cloud Firestore and Cloud Storage; for the server, set `APP_CHECK=enforce` in `functions/.env` and `firebase deploy --only functions`.
   If something goes wrong, set `APP_CHECK=off` / press **Unenforce** and it's back to before.

## Files

```
firebase.json             hosting, functions and database config
firestore.rules           who can read and write what
firestore.indexes.json    indexes the booking functions need
functions/
  index.js                booking functions (create, webhook, expire, reminders, reschedule, cancel, slot sync)
  src/core.js             booking rules, slot math, signature check, message text (no Firebase, unit-tested)
  src/providers.js        PayMongo, Semaphore and Gmail calls
  test/core.test.js       run with: cd functions && npm test
public/
  index.html              website
  booking.html            customer's booking page
  r3al-hq-7m2k/index.html   dashboard (unlisted address)
  r3al-hq-7m2k/login.html   staff sign-in page
  evaluate.html           system evaluation questionnaire (unlisted)
  assets/evaluation.js    its statements and scoring (unit-tested) · assets/evaluate.js
  assets/firebase-config.js   paste your Firebase web config here
  assets/shared.js        helpers, availability, REAL Barbers starter menu
  assets/fb.js            picks the backend: Firebase when configured, otherwise demo mode
  assets/firebase-backend.js · demo-backend.js
  assets/site.js          customer website: page, menu, gallery, team and the booking flow
  assets/site/            state.js (page state, shop data) · icons.js · fx.js (scroll and pointer effects)
  assets/booking.js · styles.css (contents list at the top; later rules override earlier ones)
  assets/admin.js         dashboard entry: loads the parts below and starts them
  assets/dash/            the dashboard, one file per area:
    state.js                constants and shared state
    core.js                 helpers, saving, page drawing, pay plans, clients
    calc.js                 money math with no screen code (unit-tested)
    ops.js · money.js · clients.js · setup.js · payroll.js · reports.js   the pages
    modals.js · actions.js · forms.js   pop-ups, buttons and form saves
    access.js · staffapp.js · tables.js   roles and PIN, time clock and closing, tables and coupons
    alerts.js · offline.js · data.js   booking alerts, offline mode, live data
    ml.js                   no-show model and forecast scoring (unit-tested)
    survey.js               system evaluation results
    paytax.js               Payments & tax settings, the fees and tax panel
    stockorders.js          suppliers, purchase orders, the low-stock "Order now?"
    teamx.js                schedule changes, expense requests, the time clock kiosk
    drawer.js               cash drawer shifts
    importer.js             import from Excel / CSV
    push.js                 phone notifications
    help.js                 Help & training
    supplies.js             supplies each service uses, what each service leaves
    saleedit.js             fixing a sale, with the owner's approval
  r3al-hq-7m2k/sw.js       keeps the dashboard's files on the device so it opens offline
tests/unit · tests/e2e    money math tests and browser tests (see Tests)
.github/workflows/pages.yml   publishes public/ to GitHub Pages
.github/workflows/tests.yml   runs every test on each push
tools/stamp_assets.py     adds ?v=<hash> to scripts and styles so visitors always get the latest version
```

## Notes

- **Customer data**: the booking form asks customers to agree to how their name, number and email are used, as the Data Privacy Act expects. Give dashboard access only to staff who need it.
- **Spam protection**: one unpaid booking per mobile number at a time. For more protection, turn on Firebase **App Check** with reCAPTCHA.
- **Photos**: upload the homepage photo, gallery and team photos in the dashboard under **Website**. They're resized in the browser before upload. Reviews and the announcement bar are managed there too.
- **Logo**: the shop badge is in `public/assets/` (`logo.png` large, `logo-192.png` for headers, `favicon-64.png`, `apple-touch-icon.png`, and `logo-brick.jpg` for link previews). Replace those files to change it.
- **Exports**: Income & expenses → **Download Excel** gives a workbook with Summary, Day by day, Sales and Expenses sheets (real dates, peso formatting, filters and totals). **CSV** is the plain version for other apps. Both cover the period you have selected.
- **Firebase SDK version**: the pages load Firebase 10.14.1 from Google's CDN. To update, change the version in `public/assets/fb.js`.

## Other checks

- **Bookings on a day off.** When leave, a day swap, a covered shift or a new weekly schedule leaves a booking on the barber's day off, Schedule and Overview list it with **Move**, and the owner is warned when saving.
- **Short deliveries.** Receiving fewer than ordered keeps the rest on a follow-up order (PO-0007-B, already confirmed).
- **Corrected receipts.** After a sale is fixed, the client gets the corrected receipt by text and email (`resendReceipt`).
- **Access changes apply right away**: the dashboard watches each person's sign-in record.

## Page tabs

Long pages show one section at a time (Payroll, Income & expenses, Staff, Reports, Website, Shop setup, Overview).
The address says which tab is open (`#payroll/gov`); `#payroll` alone reopens the tab used last. Tabs and the panel
headings they hold are listed in `public/assets/dash/pagetabs.js` (a panel not listed lands on the first tab). The open
page's tabs also show under it in the side menu, and search results open the right tab.

## Confirmations

Crucial actions (deleting, voiding, undoing payments, locking payroll, sending texts/emails/orders…) call `armed(el)`,
which opens an "Are you sure?" dialog with wording per action (`public/assets/dash/confirm.js`).

## Page organization (Dec 2026)

- **Staff → Team**: searchable table of everyone (role, days, today's status, pay plan, sign-in); a row opens the person in
  a side panel. Pay, Pay plans, Time clock, Schedule & leave and Payouts are their own tabs.
- **Schedule → Calendar**: one column per barber working that day, hours down the side, visits placed by time and length,
  grey outside their hours, a red line for the time now. Day list, Walk-in queue, Who's in and Day check are tabs.
- **Clients**: All clients / Birthdays / Due for a trim tabs; the client opens in a side panel with Profile, Visits and
  Bookings tabs (`mtabs`/`mpane` in `pages2.js`).
- **Checkout on a phone**: a bar at the bottom shows items and total and jumps to the ticket; Held sales and Today's
  sales fold (Today's sales starts folded on phones).
- **Help**: guides fold to their titles; searching opens the matches.
- **Opening hours** fit one line per day on phones, with "Copy Monday to every day".
- **Website → Photos**: 8 at a time with "Show more"; style, order and before photo fold under each photo.
- **Activity log**: Download Excel for the period and filters shown.

## Accessibility

The dashboard and website work with a keyboard and screen readers: a **Skip to page content** link, a visible focus ring, pop-ups that take focus, keep Tab inside and give focus back when they close, labelled buttons and fields, and announced messages. Text meets WCAG AA contrast (4.5:1) in light and dark mode; the browser tests check this on every page.

## Working offline

If the internet drops, the dashboard keeps working on that device: checkout, the schedule and clients keep going, and a yellow bar at the bottom says how many changes are waiting. They send by themselves when the internet is back. The dashboard also opens without internet if it was opened on that device before. Official receipt numbers come from the server, so a sale rung up offline shows "Number given when back online" and gets its number when the connection returns. Things that need the server (texts, emails, the owner PIN, sign-in codes) wait for the internet.

## Loading screen

Every page (website, booking, account, receipt, legal pages, time clock and dashboard) opens with the REAL Barbers loading screen (`assets/intro.js`, loaded right after `<body>`). On the first page of a visit a pair of scissors snips across the screen, the cut glows, the logo stamps in and the two halves open. Every page after that shows the same logo animation, shorter. It ends as soon as the page is ready, never longer than 7 seconds, and is cut down for “reduce motion”.

## Search in the dashboard menu

The box at the top of the side menu (or press `/` or Ctrl+K / ⌘K anywhere; on a phone, the magnifier in the top bar) finds:
pages, sections inside a page (type "PhilHealth", "13th", "opening hours", "vale"…), clients by name or phone, staff,
services, products, suppliers, upcoming bookings, and quick actions (new walk-in, + expense, cash advance…).
Only what the signed-in person may open is listed. Arrow keys move, Enter opens, Esc closes. A section result scrolls
to that panel and outlines it for a moment. Code: `public/assets/dash/search.js`.

