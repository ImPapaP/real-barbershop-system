# REAL Barbers: website, online booking and shop dashboard

Replaces Setmore with your own booking system on Firebase.

- **Website** (`/`): menu and prices, team, hours, map, booking policy, and a 4-step booking flow with live availability.
- **Online booking**: the customer picks services, a barber, a date and a free time, then pays the ₱200 deposit through PayMongo (GCash, Maya, card, QR Ph). The slot is held for 15 minutes while they pay. Once paid, the booking is confirmed by email and text.
- **Booking page** (`/booking.html`): the link in the customer's email. They can check the booking, reschedule up to 48 hours before, or cancel.
- **Reminders**: an email and a text the day before, and a text 2 hours before.
- **Dashboard** (`/r3al-hq-7m2k/`, unlisted): schedule and walk-in queue, checkout (with the online deposit credited), income and expenses with profit, barber commissions and payouts, clients with loyalty, inventory, and shop setup.

## Live preview

Live at **https://impapap.github.io/real-barbershop-system/**. Every push to `main` that changes `public/` copies it to the `gh-pages` branch, which GitHub Pages serves (see `.github/workflows/pages.yml`).

Until `public/assets/firebase-config.js` is filled in, the site runs in **demo mode**. It uses sample data saved only in the visitor's browser, skips payments, emails and texts, and opens the dashboard without a real sign-in. Use **Reset demo** in the top bar to start over. It's meant for showing the owner how everything works before Firebase is set up.

Once Firebase is connected, the real site lives on Firebase Hosting (step 4). If you keep the GitHub Pages copy too, add its domain under Firebase console → Authentication → Settings → Authorized domains.

No two customers can book the same chair at the same time. Every booking claims its hourly slots inside a database transaction, and bookings you add by phone in the dashboard block those slots too (one at 10:30 blocks both the 10:00 and 11:00 hours if it runs past 11).

---

## What it costs to run

| Service | What it does | Cost |
|---|---|---|
| Firebase (Blaze plan) | Website hosting, database, sign-in, booking functions | Pay-as-you-go with a free monthly allowance. A shop this size normally stays inside it. A card on file is required. |
| PayMongo | Takes the ₱200 deposit | A fee per payment that depends on the method. It's deducted from your payout. |
| Semaphore | Sends the texts | ₱0.56 per text (ex. VAT) at the time of writing. About 3 texts per booking. |
| Gmail | Sends the emails | Free. Uses the shop's Gmail. |

Set a budget alert in Google Cloud (Billing → Budgets) so you're told if costs ever pass a limit you pick.

---

## Setup

Setup comes in three parts. **Part 1 costs nothing and needs no card.** It puts the website online, with the real menu and the full dashboard (schedule, walk-ins, checkout, income and expenses, barbers, clients, inventory). Customers book by calling or messaging the shop.

**Part 2 is everything that involves payment:** Firebase's Blaze plan (needs a card), PayMongo and Semaphore credits. It adds online booking with the ₱200 deposit, texts and emails, and photo uploads.

**Part 3, done last,** moves the site to the shop's own domain, R3ALBarbers.com.

You need a computer with **Node.js 22** installed.

### Part 1: free setup (about an hour)

#### 1. Create the Firebase project (Spark plan, free)

1. Go to https://console.firebase.google.com and create a project (for example `realbarbers`). Stay on the free **Spark** plan.
2. **Firestore Database** → Create database → location **asia-southeast1 (Singapore)** → production mode. The location can't be changed later.
3. **Authentication** → Get started → enable **Email/Password**.
4. Install the Firebase tools and sign in:
   ```bash
   npm install -g firebase-tools
   firebase login
   ```
5. Clone this repo and put your project ID in `.firebaserc` (replace `your-firebase-project-id`).

#### 2. Connect the website to Firebase

Firebase console → Project settings → Your apps → **Add app → Web**. Copy the `firebaseConfig` values into `public/assets/firebase-config.js`.

Until this is done, every page runs in demo mode (see Live preview above).

#### 3. Make yourself an admin

1. Firebase console → Authentication → **Add user**: your email and a password.
2. Copy that user's **User UID**.
3. Firestore → Start collection `admins` → Document ID = that UID → add any field, for example `role: "owner"`.

That's the only account you make by hand. Everyone else gets their sign-in from the dashboard: **Staff → Edit → Sign-in** (email, a starting password, and what they can see). Then set your **owner PIN** in Shop setup → Owner PIN, and print the **time clock QR** (Staff → Time in and out → Time clock QR).

#### 4. Deploy the free parts

```bash
firebase deploy --only hosting,firestore
```

This uploads the website and the database security rules. The site is now at `https://<your-project-id>.web.app`.

#### 5. Load the menu and team

Open `https://<your-project-id>.web.app/r3al-hq-7m2k/login.html`, sign in, and click **Load starter menu**. It saves REAL Barbers' Setmore services and prices and a starter team (Deluxe: Lyndon, Roderick, Reymart, Angelo; Regular: Joe Ed, Renz, Jay, Vince, Mac; Dave for women’s services), the real Setmore reviews, and the GCash number for down payments. Then:

- **Barbers**: fix names, days in, commission rates, and who takes men's or women's bookings.
- **Shop setup**: check the address, hours, prices and durations. Setmore listed every service as 1 hour; the starter menu uses realistic times instead (haircuts at least 45 min: Regular and Signature 45 min, Deluxe 1 hr, promos 1 hr 15 min to 2 hrs, rebond 4 hrs and so on). Adjust any that don’t match your shop. The length decides how long the chair is blocked online.

Online bookings start **on the hour** (9:00, 10:00 … ) and no later than **7:00 PM** (change it in Shop setup → Online booking rules → Last booking starts at), and a service must also finish by closing time.

**Online booking starts switched off.** The website's booking section asks customers to call or message the shop until you turn it on in Part 2. You can start using the dashboard for walk-ins, phone bookings, checkout and expenses right away.

### Part 2: payment setup

#### 6. Upgrade to Blaze and set a budget alert

1. Firebase console → **Upgrade** (bottom-left) → **Blaze**. It needs a card, but a shop this size normally stays inside the free monthly allowance.
2. Set a budget alert (for example ₱300 a month) in Google Cloud → Billing → **Budgets & alerts**. Alerts warn you; they don't stop spending.
3. **Storage** → Get started → choose **us-central1**. Photo storage is only free in US locations. Website photos (homepage, gallery, team) are kept here.
4. Deploy the photo rules: `firebase deploy --only storage`. You can now upload photos in Dashboard → **Website**.

#### 7. Open the payment and texting accounts

- **PayMongo** (https://dashboard.paymongo.com): sign up and complete business verification. The owner needs the DTI or SEC registration, a valid ID and the payout bank account. Approval can take several days. Test keys (`sk_test_...`) work right away. Turn on GCash, Maya, cards and QR Ph under Settings → Payment Methods.
- **Semaphore** (https://semaphore.co): sign up, buy credits, and apply for a sender name such as `R3ALBARBERS`. Copy your API key.
- **Gmail app password**: in the shop's Google account, turn on 2-Step Verification, then create an app password at https://myaccount.google.com/apppasswords. (Free, but only useful once the backend is deployed.)

#### 8. Deploy the booking backend

```bash
cd functions
cp .env.example .env        # then edit .env: SITE_URL, SHOP_EMAIL, SMS_SENDER_NAME, PAYMENT_METHODS
npm install

firebase functions:secrets:set PAYMONGO_SECRET_KEY      # sk_test_... for now
firebase functions:secrets:set SEMAPHORE_API_KEY
firebase functions:secrets:set GMAIL_APP_PASSWORD
firebase functions:secrets:set PAYMONGO_WEBHOOK_SECRET  # type: none for now, set it in step 9
firebase functions:secrets:set GOOGLE_MAPS_API_KEY      # for live Google reviews; type: none to skip
cd ..
firebase deploy
```

`SITE_URL` is `https://<your-project-id>.web.app` until you connect your own domain. At the end, the deploy prints a **Function URL** for `paymongoWebhook`. Copy it.

#### 9. Tell PayMongo where to send payment notices

Run this once, with your secret key and the Function URL from step 8:

```bash
curl https://api.paymongo.com/v1/webhooks \
  -u sk_test_YOUR_KEY: \
  -H "Content-Type: application/json" \
  -d '{"data":{"attributes":{"url":"https://YOUR-FUNCTION-URL","events":["checkout_session.payment.paid"]}}}'
```

The reply contains `"secret_key": "whsk_..."`. Save it and redeploy the functions:

```bash
firebase functions:secrets:set PAYMONGO_WEBHOOK_SECRET   # paste whsk_...
firebase deploy --only functions
```

#### 10. Turn on online booking and test it

1. Dashboard → **Shop setup** → Online booking rules → tick **Take online bookings with a deposit** → Save.
2. Book on the website and pay with PayMongo's test flow. Check that:
   - the booking shows as Booked in the dashboard with "₱200" next to it
   - the confirmation email and text arrive
   - the time disappears from the website for that barber
   - checkout shows "Deposit paid online −₱200"

`firebase functions:log` shows what happened if something doesn't arrive.

#### 11. Go live

1. When PayMongo approves the account, set the live key: `firebase functions:secrets:set PAYMONGO_SECRET_KEY` (`sk_live_...`).
2. Repeat step 9 with the live key. Live and test webhooks are separate, so this gives you a new `whsk_` secret. Set it as `PAYMONGO_WEBHOOK_SECRET`.
3. `firebase deploy --only functions`.

#### 12. Switch over from Setmore

1. Add every Setmore booking that's still upcoming in the dashboard (Schedule → + Booking) so those times are blocked online.
2. Turn off new bookings in Setmore. Keep the account open until its last booking has passed.
3. Change the **Book** button on the Facebook page and the website link on the Google Business Profile to the new site.

### Part 3: domain name, R3ALBarbers.com (do this last)

Once Part 2 works, move the site from `<your-project-id>.web.app` to **r3albarbers.com**.

#### 13. Buy the domain

Buy `r3albarbers.com` at Cloudflare Registrar (https://dash.cloudflare.com), Namecheap or Porkbun, about ₱600–900 a year, and turn on auto-renew.

#### 14. Connect it to Firebase Hosting

Firebase console → Hosting → **Add custom domain** → `r3albarbers.com` (add `www.r3albarbers.com` as a redirect). Copy the DNS records it shows into your domain seller's DNS settings, then wait for **Connected** with https (usually within an hour, up to 24 hours).

#### 15. Point everything at the new address

1. Firebase console → Authentication → Settings → **Authorized domains** → add `r3albarbers.com` and `www.r3albarbers.com`.
2. In `functions/.env` set `SITE_URL=https://r3albarbers.com`, then `firebase deploy --only functions`.
3. Change the Facebook Book button, the Google Business Profile website and the Instagram bio link to r3albarbers.com.
4. In `public/index.html`, change the `og:url`, `og:image` and `twitter:image` addresses from `https://impapap.github.io/real-barbershop-system/` to `https://r3albarbers.com/`, so the link preview on Facebook and Messenger keeps working. Then paste the new address into https://developers.facebook.com/tools/debug/ and press **Scrape Again**.

## How a booking works

1. **Customer books.** `createBooking` checks the request, claims the time slots in a transaction (or answers "that time was just taken"), and opens a PayMongo checkout for the deposit.
2. **Customer pays.** PayMongo calls `paymongoWebhook`. The signature is checked, the booking becomes **Booked**, and the email and text go out. The shop's Gmail also gets a "New booking" alert.
3. **Customer doesn't pay.** After 15 minutes, `expireHolds` releases the slot and closes the checkout.
4. **Payment lands after the slot was taken** (rare: the customer paid after the hold ran out and someone else booked). The booking shows as **Paid, slot taken** in the dashboard. Call the client to rebook, or refund them in the PayMongo dashboard and mark the deposit "Refunded".
5. **Reminders.** `sendReminders` runs every 30 minutes.
6. **At the shop.** Checkout subtracts the deposit from the bill. Mark no-shows in the schedule and the deposit is recorded as kept, so it counts as income.

Texts never contain links, because Philippine networks may block texts with URLs. The booking link goes by email.

## How men book: one haircut, then extras

Men first choose **Deluxe** or **Regular**. Only that level's haircuts are shown next: Deluxe Haircut and the BL1–BL4 promos, or Signature and Regular Haircut. They pick **one**, then any **add-ons** (hair spa, color, beard and so on). Switching level clears the haircut. "Book with" a barber or a menu "Book" button picks the level for them.

- Deluxe haircuts can only be booked with the senior barbers (Lyndon, Roderick, Reymart, Angelo). Regular haircuts can only be booked with Joe Ed, Renz, Jay, Vince and Mac. Add-ons work with either.
- An add-on that's already in the chosen promo (for example Hair Spa with BL2) can't be added twice.
- Change it in the dashboard: **Barbers → Edit → Men’s haircuts they do**, and **Shop setup → Services → Booking type / Haircut level**.
- The booking functions check the same rules, so they can't be skipped.

## Loading screen

Every page (website, booking, account, receipt, legal pages, time clock and dashboard) opens with the REAL Barbers loading screen (`assets/intro.js`, loaded right after `<body>`). On the first page of a visit a pair of scissors snips across the screen, the cut glows, the logo stamps in and the two halves open. Every page after that shows the same logo animation, shorter. It ends as soon as the page is ready, never longer than 7 seconds, and is cut down for “reduce motion”.

## Light and dark mode (dashboard)

The dashboard has a sun / moon button at the bottom of the sidebar, and the staff sign-in page has one at the top. The choice is saved on that phone or computer. Before anyone picks, it follows the device's own setting. The saved mode is applied before the page draws, so there's no white flash. The public website has no button: it always follows each visitor's own phone or computer setting.

## Opening the dashboard

- **Address:** the dashboard has an address that's hard to guess: **your-site/r3al-hq-7m2k/**. On the preview that's https://impapap.github.io/real-barbershop-system/r3al-hq-7m2k/login.html. Bookmark it, and only give it to staff.
- **Hidden from the website:** no link to it, and it isn't in the public pages' code. Search engines are told not to list it. The old `/admin/` address no longer works.
- **Signing in:** its own page, **login.html**: email and password, show/hide password, and "Forgot password?". After signing in it opens the dashboard, or the page you were trying to open. An account without dashboard access is signed out with a message. Opening the dashboard while signed out goes to the sign-in page.
- **Moving it:** rename the `public/r3al-hq-7m2k` folder, change `DASH` in `tools/stamp_assets.py`, and update the two links that use it (`clock.js` "See my day" and the shop's booking email in `functions/index.js`).
- **Protection:** the hidden address is only extra. The sign-in and the database rules are what protect the data.

## Owner two-step sign-in

The owner's account needs a 6-digit code the first time it signs in on a new phone or computer. After the password, the sign-in page offers **Email me** (the owner's sign-in email) or **Text me** (the owner's mobile in Shop setup → Shop details). The code works for 10 minutes; 5 wrong tries need a new code. Tick **Remember this device for 30 days** to skip it on that device.

- The database rules and owner-only server functions only treat the account as the owner after the code, so a leaked password alone can't open income, pay or settings.
- Receptionist and barber sign-ins don't use a code.
- Lost a phone? Change the password, then **Shop setup → Two-step sign-in → Sign out every remembered device**.
- Emails need the Gmail app password from setup Part 1, texts need Semaphore. If neither works yet, the owner can't finish signing in. To get back in, set up email first, or in the Firebase console delete `twofa/<owner uid>` and sign in again (a new code is still needed).
- In the demo no email or text goes out: the code is shown on the screen.

## Booking alerts

When a client books online, sends a GCash screenshot, or joins the walk-in queue with the shop QR, the owner's and receptionist's screens play a short chime and show a pop-up (with **Open** / **Check it**). It stays a minute, and the browser tab shows the count if the dashboard is in the background. The **Alert sound** button in the menu turns the sound off on that device. Browsers only allow sound after someone has tapped or typed on the page once. Barbers don't get these alerts.

## Split bills

At checkout, choose **Split bill**, type the cash part, and pick how the rest is paid (GCash, Maya, card or bank). The rest is filled in for you, and the cash received and change work on the cash part. The cash drawer, Close the day, income by payment method, the payment filter, exports and the receipt all count each part under its own method, so everything still adds up.

## Working offline

If the internet drops, the dashboard keeps working on that device: checkout, the schedule and clients keep going, and a yellow bar at the bottom says how many changes are waiting. They send by themselves when the internet is back. The dashboard also opens without internet if it was opened on that device before. Official receipt numbers come from the server, so a sale rung up offline shows "Number given when back online" and gets its number when the connection returns. Things that need the server (texts, emails, the owner PIN, sign-in codes) wait for the internet.

## Accessibility

The dashboard and website work with a keyboard and screen readers: a **Skip to page content** link, a visible focus ring, pop-ups that take focus, keep Tab inside and give focus back when they close, labelled buttons and fields, and announced messages. Text meets WCAG AA contrast (4.5:1) in light and dark mode; the browser tests check this on every page.

## Tests

- `cd functions && npm test`: server rules and messages.
- `node --test tests/unit/*.test.mjs`: the dashboard's money math (checkout totals, split bills, cash drawer, commission, late deductions, coupons, cutoffs, payslip net pay), payment fees, VAT, SSS / PhilHealth / Pag-IBIG (checked against the published examples), one-day schedule changes, CSV import, the no-show model (it must learn a known pattern and beat guessing), forecast scoring, and the evaluation scoring.
- `python tests/e2e/run.py`: the website and dashboard in a real browser, in demo mode: online booking and its alert, checkout (cash and split), coupons, payslips adding up, the owner's code, offline checkout, the no-show model and accuracy panel, the evaluation questionnaire and its results, held sales with card fees and VAT, ordering from a supplier and receiving it, contributions and the payroll lock, the PIN kiosk and an approved extra day reaching the website, the Help page for each role, keyboard use, contrast and labels. First time: `pip install playwright && python -m playwright install chromium`.
- GitHub runs all three on every push (`.github/workflows/tests.yml`).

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

## Staff sign-ins, owner PIN and activity log

- **Who sees what.** Give each person a sign-in in **Staff → Edit → Sign-in**:
  - **Owner:** everything.
  - **Receptionist:** Schedule, walk-ins, bookings, Checkout, Clients and the cash count. No income pages, pay, inventory or settings.
  - **Own schedule and pay only (barbers and stylists):** **My day** (their clients today and the next 7 days, and their time in) and **My pay** (days in, commission, tips, late deductions, what's owed and past payouts). Nothing about anyone else.
  The Firestore rules enforce this, so it's not just hidden buttons.
- **Owner PIN** (Shop setup → Owner PIN). The receptionist needs it to void a sale, mark a down payment refunded, delete a client or a visit, or open owner pages. Typing it opens owner powers on that sign-in until someone taps **Lock** in the banner, signs out or reloads the page (with a 12-hour safety limit). The PIN is checked on the server and stored hashed. 5 wrong tries lock it for 15 minutes, and each lockout after that is twice as long (30 minutes, 1 hour, … up to 24 hours) until someone enters the right PIN, so it can't be guessed by trying every number. On a shared phone or tablet signed in as the owner, tick **Lock owner pages on this device** so income, pay and settings ask for the PIN there too.
- **Activity log** (owner only). Records who did what and when, for example "Airyl · Receptionist · Voided a ₱299 sale for a walk-in (11:20 AM, Mac, Cash)". It covers:
  - sales, voids and refunds
  - no-shows, cancelled and deleted visits, deleted clients
  - expenses and payouts
  - pay plan, price and settings changes
  - leave and attendance marks
  - time in/out and time fixes
  - cash counts, the owner PIN (including wrong tries) and sign-ins
  Filter by person, type or a search. Nobody can edit or delete an entry, not even the owner.

## Checkout extras

- **Held sales.** ⏸ **Hold** parks the ticket (client, items, barber, discount) so the desk can serve someone else. **Held sales** lists them on every front-desk device; **Resume** opens one and takes it off the list.
- **Service timer.** Starts when a visit is set to **In chair** (or **Start** in the walk-in queue). The row shows “23 of 60 min” and turns amber when it runs over. The time is saved on the sale, and **Reports → Time in the chair** shows each barber's average against the set time.
- **Payment fees.** **Shop setup → Payments & tax**: what card, GCash, Maya and bank transfers cost the shop (percent + fixed), and who pays it. “The client” adds it to the bill as a payment fee. Each sale saves its fee, and PayMongo's fee on online down payments (with 12% VAT on the fee) is counted automatically, so **Income & expenses** shows what the shop really kept.
- **VAT.** Choose **VAT-registered** in the same place: prices include 12% VAT, and receipts show VATable sales, VAT-exempt sales and the VAT. Senior / PWD sales are VAT-exempt (20% off the price without VAT). Non-VAT shops see a 3% percentage-tax estimate. Nothing is filed with the BIR.
- **Email receipts.** Type the client's email at checkout (it's saved on their record), or **Email receipt** from any receipt to send or resend it (Cloud Function `emailReceipt`).
- **Cash shifts.** **Open shift** with a drawer count when someone starts at the counter; **Close shift** with a count at handover. Each shift shows starting cash + cash sales − cash expenses, what it should be, and any difference. They're listed under **Day check → Cash drawer**; the day's own count stays as before.

## Suppliers and purchase orders (Inventory, owner)

- **Suppliers:** name, contact person, mobile, email, Messenger, Viber, address, payment terms and delivery days. Link each item to its supplier and set how many to order at a time.
- **Low stock asks to order.** When an item reaches its reorder level the owner gets a pop-up (and a phone notification), and Overview / Inventory show **Order now**. The order is filled in with that supplier's low items.
- **Send it:** by email (copy to the shop, replies go to the shop) or text from the server (`sendPurchaseOrder`), or copy it and open Messenger.
- **Track it:** Sent → Confirmed → On the way → **Receive items** (count what arrived; stock goes up) → **Record payment** (adds a “Stock purchase” expense). **Received, not paid yet** shows what's owed to suppliers.

## Government contributions and the payroll lock (Payroll, owner)

- Turn on **SSS, PhilHealth and Pag-IBIG** per person in **Staff → Edit**. The month's pay is what they really earned (base + commission + kept down payments, without tips) or a fixed amount you set.
- Rates (2025 onward): SSS 15% of the salary credit (₱5,000–₱35,000 in ₱500 steps; employee 5%, employer 10% + EC ₱10/₱30); PhilHealth 5% of ₱10,000–₱100,000, split equally; Pag-IBIG 2% each (1% for the employee at ₱1,500 and below) up to ₱10,000. Check each agency's latest table before paying.
- Deducted **half on each payslip** (the 16th–end one trues up to the real month) or **all on the 16th–end payslip**. **Contributions to remit** shows each person and agency for the month, exports to Excel, and records the shop's share as an expense.
- **Lock payroll** once everyone's paid: payslips can't be undone, and sales, time records, leave and expenses in that cutoff can't be changed until the owner unlocks it.
- **Email payslips:** from the payslip, **Email paid payslips**, or automatically when marked paid. They go to the email in Staff → Edit, or the person's sign-in email (`emailPayslip`).

## Schedule changes, expense requests and the time clock kiosk

- **Schedule changes** (Staff page, or **My day → Change my schedule** for staff to ask): an **extra day** on a day off, a **day swap**, or **a colleague covers** a shift. Once approved it's saved on the staff record (`dates`), so the booking website, the time clock (late from the new start) and daily pay all follow it. Nobody is marked late on a day off.
- **Expense requests** (My day, or the front desk's Schedule page): money spent on the shop or taken from the drawer. The owner approves it on Income & expenses and it becomes an expense; “paid with my own money” reminds the owner to pay it back.
- **Time clock kiosk** (side menu): leave it open on the shop's tablet. Each person taps their name and types their own 4-digit PIN (set in **My day**, or by the owner in Staff → Edit). Wrong PINs lock that person for 10 minutes after 5 tries (`kioskPunch`, `setClockPin`; PINs are kept hashed on the server). Demo PIN: 2468.

## Import from Excel (Shop setup)

Download a template for **services**, **products** or **clients**, fill it in, and upload it (.xlsx or .csv). A preview shows what's new, what will update an existing item (same name; clients by mobile number) and any rows that will be skipped, then **Import**.

## Phone notifications

Each phone or tablet turns them on in the side menu (📵 / 📲). The server sends new online bookings, GCash screenshots, QR walk-ins (owner and front desk), staff requests and low stock (owner) through Firebase Cloud Messaging, even when the dashboard is closed. Set up once: Firebase console → Project settings → Cloud Messaging → **Web Push certificates → Generate key pair**, then paste the key as `VAPID_KEY` in `public/assets/firebase-config.js`. On iPhone, add the dashboard to the Home Screen first. Without the key (and in the demo), notifications still show while the dashboard is open in the background.

## Help & training

**Help & training** (side menu, every role) has short step-by-step guides for each job, with a search box. Each person ticks off what they've learned; the owner sees the team's progress.

## Supplies per service, fixing a sale, extra access

- **Supplies per service** (Shop setup → Services → Edit → Supplies it uses): e.g. Hair Color uses 1 color tube and 0.5 bottle of developer. Checkout takes them off Inventory with the retail products, so low stock and “Order now?” come on time. A void puts them back. **Reports → What each service leaves** shows each service's sales minus supplies and commission. Inventory shows which services use each item.
- **Fix a sale** (Fix on any sale or receipt): change the client, barber, items, prices, discount, tip or payment method. The time and receipt number stay; commission, fees, VAT, the cash drawer and stock follow the change, and the sale keeps who changed what, why, and who approved it. The owner saves it straight away. A receptionist either has the owner type the PIN on the spot, or sends it to the owner, who approves it on Income & expenses (`saleEdits/`).
- **Extra access** (Staff → Edit → Sign-in, receptionists): on top of the receptionist pages, tick Inventory and orders, Income & expenses, Reports, Void sales, or Fix sales without asking, and set the biggest discount they can give without the owner. Saved on their sign-in by `setAccess`; the security rules check it (`can()` in firestore.rules).

## Holiday pay, overtime and 13th month (Payroll, owner)

- **Holidays for pay.** The Philippine regular holidays and special non-working days for late 2026 and 2027 are built in (DOLE Labor Advisory No. 17, s. 2026); add proclaimed or local ones in Payroll → Holidays for pay. A regular holiday worked pays 200% (the payslip adds +100%); one the person would normally work but the shop gave off is still paid (daily pay plans; a monthly salary already covers it). A special day worked pays 130%; off is no work, no pay.
- **Overtime.** Time past the end of the shift shows on Staff → Time in and out as “Approve OT 1.5 h”. Only approved overtime is paid, in half hours: +25% on a normal day, the holiday rate +30% on a holiday. A day's pay for these is the daily pay (or daily minimum), or the monthly salary × 12 ÷ 313.
- **13th month pay.** One twelfth of the basic pay earned in the year, due by December 24 (P.D. 851). Commission counts only if you tick it. Turn it off per person (the owner, or people paid purely by commission). **Mark paid** records the payout; Excel export for the year.
- **Withholding tax** is not deducted from staff pay (removed at the shop's request). Payslips paid before the change still show what was taken.
- **ID numbers.** SSS, PhilHealth, Pag-IBIG and TIN are kept in `staffPrivate/` (owner only, not on the staff list the front desk can read) and go into the contributions and tax exports.
- **The payroll lock is in the security rules too.** Sales, expenses, time records, attendance and leave dated inside a locked cutoff can't be added, changed or deleted, and locked payslips can't be undone, until the owner unlocks it.

## Other checks

- **Bookings on a day off.** When leave, a day swap, a covered shift or a new weekly schedule leaves a booking on the barber's day off, Schedule and Overview list it with **Move**, and the owner is warned when saving.
- **Short deliveries.** Receiving fewer than ordered keeps the rest on a follow-up order (PO-0007-B, already confirmed).
- **Corrected receipts.** After a sale is fixed, the client gets the corrected receipt by text and email (`resendReceipt`).
- **Access changes apply right away**: the dashboard watches each person's sign-in record.

## Payroll, payslips and cash advances (Payroll page, owner)

- **Cutoffs.** Pay periods are the 1st–15th and the 16th to the end of the month. Payroll opens on the last cutoff that has ended. Use ‹ › or the list to change it.
- **What each payslip shows:**
  - base pay: daily pay, daily-minimum top-ups, or salary
  - commission (rate × service sales), their half of kept down payments, and tips
  - paid and unpaid leave days
  - late deductions and cash advance taken back
  - net pay
  Until it's paid it's a preview that keeps up with new sales.
- **Mark paid** saves the payslip, so it no longer changes, and records a payout for the net amount. **Mark all paid** does every one. **Undo** reopens it. Every step goes in the activity log.
- **Sharing.** Payslip → **Save as image** (on a phone it opens the share sheet for Messenger) or **Print / PDF**. Staff see their payslips in **My pay**, including a preview of the latest one.
- **Excel.** **Export Excel** downloads the whole cutoff.
- **Cash advances (vale).** **+ Cash advance**: who, how much, and how to take it back (all on the next payslip, or over 2, 3, 4 or 6 payslips) and from which cutoff. Each payslip takes its share automatically, and catches up if a cutoff was skipped. The table shows what's been taken back and what's left. You can delete an advance only before anything has been taken back.
- "Owed now" in the pay table counts advances too: earned − payouts − advances + what payslips already took back.

## Reports (owner)

Pick a period: today, this week, this month, a custom range and so on.
- **Top numbers:** sales, clients served, average ticket, returning clients (known clients whose first visit was before the period) and no-show rate, each compared with the period before.
- **Next 7 days forecast:**
  - **Per day:** expected clients and sales, bookings so far, barbers working, and busy hours.
  - **Tips:** for example "Saturday 3–7 PM is usually full: about 10 clients an hour for 8 barbers. Add a barber, or avoid giving a day off then" and "Monday 9 AM–1 PM is usually slow".
  - **How it works:** a weighted average of the same weekday over the last 8 weeks (last week counts most, each older week 0.7× as much), times a damped recent trend (the square root of the last 4 weeks ÷ the 4 before, kept between −10% and +15%). Days with no sales at all are left out. Capacity is the barbers working that day × 1 client an hour, minus anyone on leave. 80%+ of capacity is busy; 30% or less (2–4 hours, Monday–Thursday) is slow.
  - **Accuracy:** it shows how far off it was over the last 14 days. Each of those days is forecast using only the data from before it.
- **How accurate the predictions are:**
  - **Forecast:** over the last 28 days, compared with two simple guesses (same as last week; average of the last 7 days): average miss in clients a day and average % off.
  - **No-show model:** tested on the newest 25% of finished bookings, which it never learned from. Shows AUC (0.5 = guessing, 1 = perfect), accuracy, precision, recall and a confusion matrix, next to the old rule and "assume everyone comes", plus what the model learned (which factors raise or lower risk).
- **System evaluation (ISO/IEC 25010):** see below.
- **This month vs last month:** sales for each day of the month, side by side.
- **Barbers and services:** best barbers and best services, plus a barber table with clients, sales, average ticket, returning clients, no-show rate and stars.
- **Busiest hours and days:** a heat map of the average clients started each hour of each weekday.
- **Coupons, promos and discounts:** coupons given and used, and each kind of discount with how often it was used and how much it cost.
- **Export:** every section has **CSV** (opens in Excel) and **Image** (a PNG of the chart).

## No-show risk

A **learned model** (logistic regression) estimates each upcoming booking's chance of a no-show from the shop's own finished bookings (walk-ins aren't counted). It looks only at what's known before the visit: the client's past no-show rate, whether it's their first booking, how many days ahead they booked, whether they paid a down payment, whether they booked by phone or chat, and weekend or evening slots. It retrains by itself as bookings come in. A 45%+ chance gives **High no-show risk**, 25%+ gives **Some**, and the tag shows the chance and the main reasons (for example "38% chance · often missed past bookings, no down payment").

Until there are 80 finished bookings with 10 no-shows, it uses the simple rule instead: missing 2 or more and 30%+ of their bookings gives **High**; any miss and 20%+ gives **Some**. The flag appears on their upcoming booking in Schedule and Overview. Overview also lists them under **Text to confirm** for the next 3 days.
- **Text to confirm** opens a ready message ("Reply YES to confirm…") to copy or open in Messages.
- **They confirmed** clears the flag.
- If they don't reply, the slot can go to a walk-in.

## System evaluation (ISO/IEC 25010)

For measuring the system's quality (for example, a capstone evaluation), there's a questionnaire at **your-site/evaluate.html**. It isn't linked from the website; share the link or QR code from **Reports → System evaluation**.
- Respondents pick a group (owner or manager, staff, client, or IT professional) and rate plain-language statements from 5 (strongly agree) to 1 (strongly disagree), grouped by the 8 ISO/IEC 25010:2011 quality characteristics: functional suitability, performance efficiency, compatibility, usability, reliability, security, maintainability and portability. Maintainability, portability and a few technical statements are for IT professionals only. About 5 minutes on a phone. They must agree to how the answers are used (Data Privacy Act).
- The server checks each answer sheet and accepts at most 10 a day from one network.
- **Results (owner):** weighted mean and standard deviation per characteristic and per statement, the overall mean, the usual interpretation (4.21–5.00 Strongly agree / Excellent, 3.41–4.20 Agree / Very good, 2.61–3.40 Neutral / Good, 1.81–2.60 Disagree / Fair, 1.00–1.80 Strongly disagree / Poor), a filter by group, and the latest comments. **CSV** exports the summary table; **Raw answers CSV** exports every answer sheet for your own statistics.
- The demo includes sample answers, clearly marked. **Remove sample answers** deletes them; never report them as results.
- Note: ISO/IEC 25010 was revised in 2023 (9 characteristics). This questionnaire follows the 2011 version, which most evaluation instruments still use; check which one your adviser wants.

## Live Google reviews

The homepage shows the shop's Google rating and up to 5 Google reviews, straight from Google Maps, above the shop's own reviews.
- **Set up once:** in Google Cloud (the same project as Firebase), turn on **Places API (New)**, create an API key, and restrict it to Places API (New). Save it with `firebase functions:secrets:set GOOGLE_MAPS_API_KEY`. Find the shop's **Place ID** with Google's Place ID Finder and paste it in **Shop setup → Star rating → Live Google reviews**, then tap **Test Google reviews**.
- **How it works:** Google's terms don't allow saving reviews, so each visit asks Google live, through the server so the key stays secret, and only when the visitor scrolls near the reviews.
- **Cost:** Google gives 1,000 of these a month free (Place Details Enterprise + Atmosphere). The website stops asking after **30 visits a day** (about 900 a month; change it in the same place). After that it shows the shop's own reviews and a link to Google until the next day. Also set a budget alert in Google Cloud.
- **What Google requires** (and the website does): the author's name, photo and profile link as Google gives them, a link to each review on Google Maps, the Google Maps credit, a note that reviews are sorted by Google, and a note when Google translated a review. That means Google reviews show the full name Google gives; the first name + last initial rule applies only to the reviews you add yourself.
- The demo has no Google key, so it shows a note where the reviews will be.

## Client coupons

- **Giving one:** Clients → open a client → **Edit client** → **Coupons**. Pick the type (peso amount off, percent off, or a free service), an optional end date and a reason the client will see (for example "Sorry for the long wait"), then tap **Give coupon**.
- **Where it shows:** the client gets a "Coupon" tag in the client list (Filters → Has a coupon), and the coupon appears on their **My visits** page.
- **Using it:** at **Checkout**, when the client's name or number matches, their coupons show as buttons. Tap one to apply it. A free-service coupon adds the service and takes its price off. When the sale is saved, the coupon is marked used and can't be used again.
- **Removing one:** tap **Remove** in Edit client. Giving, removing and using a coupon all go in the activity log.

## Tables

- **Pages:** long tables and lists show 15 rows at a time (10 on phones), with page buttons under them. "Rows" sets 10, 15, 25 or 50, remembered on that device. A new search or filter goes back to page 1.
- **Filters:** search stays visible. The other filters sit in a **Filters** button, and the button shows how many are on. This covers Schedule, Clients, Inventory, Sales, Expenses, Time in and out, Pay and the Activity log. On phones the filters open from the bottom of the screen.
- **Wide tables:** on a computer, click and drag a table left or right to see the rest. On phones and trackpads, swipe.

## Time in and time out

- **How it works.** Print the QR from Staff → **Time in and out** → **Time clock QR** and put it by the door. Staff scan it with their own phone and tap **Time in** when they arrive and **Time out** when they leave. They sign in with their own account once; the phone remembers it.
- **Time and location.** The server stamps the time, so changing the phone's clock does nothing. If the shop's location is set (Shop setup → Time clock → "Use this phone's location", done inside the shop), a scan from more than 300 m away is flagged. If someone shares a photo of the QR, tap **Make a new code** and the old one stops working.
- **Late rule.** Late counts from 1 minute after the start of that person's shift that day (Staff → Edit → **Weekly schedule**; people without a schedule use 9:00 AM from Shop setup → Time clock). So on a 9–6 day **9:01 is late**, on a 10–7 day 10:01. Each started 15 minutes late is taken off their pay automatically: senior barbers and Dave ₱50; junior barbers, Luz, Liza, Airyl and Alex ₱15 (owner, Nov 2026). Change anyone's amount in Staff → Edit → **Late deduction per 15 minutes**; the owner can excuse a late day.
- **Where it shows.** The staff member sees the deduction right away on their phone and in My pay. The owner sees it in Who's in, in the **Time in and out** table (times, hours, late, deduction) and under "Earned" in the pay table. Deductions come off "Earned" and "Owed now".
- **Fixing records.** Forgot to time out, or had a good reason to be late? **Edit** the record: change the times or tick **Excuse being late**. **+ Add time** is for someone who forgot to scan. Every change goes in the activity log.
- Timing in also counts as a day in for daily pay.

## Closing the day

**Close the day** (Schedule or Overview) shows on one screen:
- money in by payment type, plus down payments paid online earlier
- the cash drawer: starting cash + cash sales − cash expenses, against what you counted, with "short" or "extra"
- each person's time in, clients, sales, tips and no-shows
- visits marked done but not paid
**Text to owner** sends a short summary to the owner's mobile (Shop setup → Shop details → Owner's mobile) through Semaphore. **Copy** puts the same text on the clipboard, for Messenger.

## Barber pay

Barbers earn their **daily amount or their commission, whichever is higher**, for each day they work: senior (Deluxe) barbers ₱700 or 50% of their services, junior (Regular) barbers ₱500 or 40%. On a slow day the shop tops up to the daily amount; on a busy day they keep their full commission. The barber's share is rounded down to the whole peso, so on a ₱399 Deluxe Haircut the barber's commission is ₱199. Tips go fully to the barber.

- Starting pay plans: seniors ₱700 or 50%, juniors ₱500 or 40% (*Daily minimum or commission*); Dave ₱1,000 a day + 45%; Luz and Liza ₱500 or 40%; Airyl ₱700 a day + 70% of braids; Alex ₱20,000 a month (fixed, no commission). Alex has the owner's sign-in, so full access to the whole system, and also works the front desk. Change any of it in **Staff → Edit → How they're paid**.
- Example (junior, ₱500 or 40%): ₱2,000 of services → ₱800. ₱750 of services → ₱300 commission + ₱200 from the shop = ₱500.
- **Product fee (stylists):** on services that use salon products (color, rebond, keratin, treatments; tick "Uses salon products" on the service), the shop takes ₱50 first if the service is under ₱1,500, or ₱100 from ₱1,500 up, then the rest is split. Services without products are a straight split. Example: a ₱1,200 color by Dave → shop ₱50, then 55% of ₱1,150 = ₱632 for Dave, ₱568 for the shop. Set it per person in **Staff → Edit → Product fee**.
- **Roles:** barber, hair stylist and nail technician take bookings and earn commission. Receptionist and maintenance only get daily pay: they're in Who's in and the pay table, but not on the website, in bookings or at checkout. Change any of it in **Staff → Edit**.
- A day counts as worked when the barber rang up a sale that day, or when it's one of their scheduled days and they weren't marked absent. Mark absences, or someone coming in on a day off, in **Schedule → Who's in**.
- Days only count from the barber's start date and from the first sale recorded in the system, so old dates don't build up pay.
- **Leave:** Staff → **Leave** → **+ Add leave**. Pick the person, the dates, and **Paid** or **Unpaid**. Paid leave counts as a day in (their daily pay, or the daily minimum); unpaid leave isn't paid, and a monthly salary goes down by that day (the salary ÷ the days in that month). Leave days are taken off the website calendar for that person, and Who's in shows "Paid leave" or "Unpaid leave".
- **Barbers** shows days worked, daily pay, commission, tips, total earned, and what's owed since the last payout.
- **Pay vs what each barber brings in** (Barbers tab): his service sales next to what the shop pays him (daily pay + commission), pay as a % of his sales, and how much is left for the shop or how much more the shop pays than he brings in. A barber pays for himself once his services pass his daily pay ÷ the shop’s share each day (₱1,250 for ₱500/day + 60%, ₱1,400 for ₱700/day + 50%). The Excel Summary has the same columns.

## Booking extras for customers

- **Choose your barber first:** "Have a favorite barber? Choose him first" at the top of booking. Picking a barber shows only his level's haircuts and his free hours.
- **Next available:** the date step shows the earliest free slot ("Tomorrow, 9:00 AM with Mac"), for the chosen barber or anyone. One tap picks it.
- **Book for two:** in "Your details", add a second person with the **same services or their own** (their own haircut level and add-ons, or women's services): then pick when: the same time with another barber or stylist, right after with the same barber when he does their services too, or **choose their own time** (any barber who does their services, any day in the next two weeks, any free time). Both slots are held together and one checkout pays both deposits (₱400). The second person gets their own booking, shown under "Also booked" on the main booking page.
- **Remember me:** ticked by default. The customer's name, number, email and last choice are saved on **their own phone only** (nothing extra on the shop's side). Next visit they see "Welcome back, Juan · Book the same again". "Not Juan?" forgets it.
- **Book the same again:** links like `/?svc=h1,h6&barber=lyndon#book` open booking with those services and that barber picked. The customer's booking page uses this after a visit, and the "time for a trim" email's **Book now** button links to their last services and barber.

- **Required details:** name, an 11-digit mobile number (09… or 639…), a valid email and the terms checkbox must be filled before the deposit. Missing or wrong fields turn red with a short message, and tapping Pay jumps to the first one.
- **Booking Terms and Privacy Policy:** `terms.html` and `privacy.html`, linked from the checkbox and the footer. They fill in the deposit, late rule, reschedule window, address and contact from **Dashboard → Settings**, so they change when the policy does. They're a starting template: have them checked before going live.
- **Cookies:** the site sets no tracking or advertising cookies and no analytics, so no cookie banner is needed. "Remember me" uses the customer's own browser storage, explained in the Privacy Policy.

## Promos, events and the gallery

- **Promos & events:** Website → **Promos & events**. Post a promo or an event with optional dates, a picture, a promo code (customers tap “Book with this code” and it's applied for them) or a link. Ended ones hide themselves. The section only shows when something is posted. Each one gets a **generated banner** in the shop's look (brick wall, lit badge, the discount in big slab letters, the code); add your own picture to use that instead. **Download banner** saves it as a 1200 × 630 PNG for Facebook or Instagram.
- **Fresh from the chair:** add photos yourself in Website → **Fresh from the chair** (newest first), and/or connect the Facebook page in Website → **Facebook photos**: paste a Page access token once and the page's newest photos lead the gallery, refreshed every 3 hours. Steps to get the token are in the Go-Live Checklist.
- **Services menu:** haircut tiers side by side, bundles as cards (a swipe row on phones), add-ons and other groups as two- or three-column lists on computers.

- **Booking window:** the date step is a month calendar; customers can book up to **60 days** ahead (owner, Nov 2026; Shop setup → Online booking rules → Book up to, max 365).
- **Staff schedules:** each person has a weekly schedule (Staff → Edit → Weekly schedule: tick the days in and set the start and end). The website only offers a person on their days in and inside their hours. **Junior barbers** take online bookings until **2 hours before their shift ends** (on a 9–6 day the last booking is 4–5 PM; the last hour is for walk-ins). **Senior barbers** and everyone else take bookings until the service would end with their shift (on a 10–7 day the last senior booking is 6–7 PM). The team section shows each person's days, and their profile shows the hours.
- **Holiday hours:** Shop setup → Opening hours → **Holidays and special days**: add a date, closed all day or shorter hours. The website's hours, the booking calendar and the walk-in queue use them. Set now: Dec 24 and Dec 31 9 AM–3 PM; closed Dec 25–26 and Jan 1–2.
- **Getting around:** every dashboard page has a Back button, and pop-ups have Back too (Edit client goes back to the client). The phone's back button closes pop-ups on the dashboard and the website instead of leaving the page. Name fields in Add walk-in, New booking and Checkout search your clients and start with **Add new client**.
- **“Any available” bookings:** when a client doesn't pick a barber, the system only holds a free chair (whoever has the fewest visits that day, not always the first chair) and the client sees “the shop will assign”. These show as **Any barber** with an **Assign barber…** menu on Schedule (filter: *Needs a barber*) and in Overview → Needs attention. The menu lists only barbers who are free at that time and can do the service.
- **Receipts:** every checkout makes a receipt. Staff see it right away with a **Send to client** box (copy link, text it from the shop phone). Clients with a booking or a QR walk-in ticket see it on their booking page, and the backend texts a short receipt to their number and emails the full one with a link to `receipt.html` (turn texts off in Shop setup → *Text clients a short receipt*). Receipts show only what the client paid, never commission.
- **My visits (client accounts):** `account.html`. Clients log in with their mobile number and a 6-digit code sent by text (only numbers with a booking, visit or client record; 1 code a minute, 5 a day, 5 tries; logins last 30 days). They see upcoming bookings, past visits with receipts, their loyalty card and a *Book the same again* button. In the demo the code is shown on screen.
- **Live walk-in wait:** the website shows “Walk-ins: about 20 min wait” (or “a chair is free now”) in the hero and on the walk-in form, from a no-names copy of today's queue (`public/queue`), using the barbers working today and about 40 minutes a cut.
- **Reference photo:** clients can add a photo of the cut they want when booking, joining the queue, or later on their booking page. Staff see a **Photo** tag on Schedule and a button at Checkout. Only the shop can see these photos.
- **No down payment for junior barbers:** each barber has a *No down payment for online bookings* setting (on for the junior barbers). Bookings with them, or “any available” for a service only juniors do, are confirmed straight away with nothing to pay online; the client pays everything at the shop. These show *No down payment* on Schedule.
- **Checkout:** services have no quantity (each is on the ticket once); products still do.
- **Pay plans (Staff → Edit → How they're paid):** *Daily minimum or commission* (seniors ₱700 or 50%, juniors ₱500 or 40%, Luz and Liza ₱500 or 40%: whichever is higher; the shop tops up slow days), *Daily pay + commission* (Airyl ₱700 + 70% of braids; Dave ₱1,000 + 45%), or *Monthly salary* (Alex ₱20,000). Half of a forfeited down payment goes to that booking's barber. Staff → **How each person is paid** shows each plan, an example and this period's total.
- **Down payment and late rules (owner, Nov 2026):** only senior barbers take a ₱200 down payment. Juniors: 5-minute grace, then the slot can go to a walk-in. Seniors: 20-minute grace; after that the down payment is kept and the full price is owed (**Collect late fee** on Schedule). Cancel 48+ hours before for a refund (shows *Send back ₱200* → *Mark refunded*). A pop-up with these rules must be ticked before booking a senior barber.
- **Menu (owner, Nov 2026):** real nail menu with polish options (the client picks; the price changes), braids (Airyl, Lyndon), haircuts and nails block 60 minutes (add-ons fit in the same hour), loyalty: 12-visit card, visit 6 gets 20% off and visit 12 is a free Regular Haircut, *Regular* tag at 3 visits, birthday promo: Signature Haircut for ₱249 on the birthday itself, booking up to 60 days ahead. Women's color and treatments block 1 hour (the stylist works on others while they set) and are shown as "starts at" where the price depends on hair length; gel nails and nail packages block 2 hours; Basic Hair Art ₱150; Hair Perming starts at ₱1,300 (Dave, for men and women).
- **Birthdays:** clients can add their birthday (month and day only) when booking online, joining the walk-in queue, or when staff add a walk-in, a booking or a client. Walk-ins added in the dashboard need a name and are saved as clients. Clients → **Birthdays coming up** lists the next two weeks; a visit on someone's birthday shows a ★ Birthday today chip, and Checkout shows the **Birthday promo** button on their birthday (Shop setup → Online booking rules → Birthday promo days; 0 = the day only).
- **Our products:** the shop's own Liquid Pomade, Styling Powder and Sea Salt Spray (photos in `public/assets/products/`) are added to Inventory when you save the starter menu. Set each one's selling price and stock; until a price is set the website shows "Ask for price". In Inventory, edit a Retail item → tick **Show on the website**, add a short description, a tag (e.g. Best seller) and a photo. The website shows name, price and In stock / Out of stock (never cost or stock counts), kept in step automatically. Customers can tap **Add to my booking**; it shows in their price breakdown and lands in the booking notes as "Set aside for me: …".

- **Nails:** a Nails tab in the menu and in booking (Luz, nail technician). The nail services are a sample menu with placeholder prices until the owner sends the real one (Shop setup → Services).
- **Hair + nails in one visit (For her only):** in step 1 (Services), under the women's service: **Add nails to this visit?** (or **Add a hair service** when booking nails); the timing (same time, right after, another time) is chosen under the time in step 3. Same client, the extra service goes to the nail technician (or a barber/stylist): at the same time, right after, or another time. It's one booking with one down payment; the extra service shows as its own appointment in the schedule, linked to the main one.
- **Day check (Schedule, under the day's list):** walk-ins that came in, were served and paid, are still waiting, or left; bookings served, missed or still to come; money in by payment method; and anything to check. A visit can only become **Done** by ringing it up in Checkout (choosing Done in the status menu opens Checkout), so every finished visit has a payment. Past days flag anyone still "in chair". **Cash drawer:** enter the starting cash and the count at closing; it shows what should be there (start + cash sales − cash expenses) and whether the drawer is short or over. Saved per day.

## Payments, the day of the visit, and after

- **Pay by GCash screenshot:** besides paying online (PayMongo), customers can send the down payment to the shop's GCash number and upload the screenshot on their booking page. The slot stays held while you check it. **Schedule** (and Overview) shows **GCash screenshots to check**: open one, match it with your GCash history, then **Approve** (the booking is confirmed and the client gets the usual confirmation text and email) or **Reject** (the slot opens again and the client is told to call). Screenshots are stored as small images in Firestore, so this works on the free plan. Turn it off in Shop setup → Online booking rules.
- **Price breakdown:** the booking summary lists every service (and the second person's), any promo, the estimated total, the down payment now and what's left to pay at the shop.
- **Promo codes:** Shop setup → **Promo codes**. Percent or peso off, optional minimum, last day and max uses. Customers type the code when booking; it's checked on the server, shown on their booking, and filled in automatically as the discount at checkout. The down payment doesn't change.
- **Live queue:** on the day, the customer's booking page shows how many clients are ahead of them with their barber, and updates every minute.
- **Running late:** on the day, the booking page has 5 / 10 / 15 min buttons. The dashboard shows a "10 min late" tag on the booking and in Overview → Needs attention.
- **Walk-in QR:** Schedule → **Walk-in QR** → **Print poster**. Customers in the shop scan it, type their name and number, and join the walk-in queue (no down payment). They get a live ticket ("#3 · 2 ahead of you") and show up in Schedule → Walk-in queue tagged "Joined by QR".
- **Rating request:** after checkout, the customer gets a text and email asking how their cut was. Ratings show in Website → **Ratings from customers**; good ones go on the website with one tap, and each barber's average shows on their profile.
- **Loyalty card:** the stamp card is on the customer's booking page, receipts and My visits. Shop setup → Shop details → **Loyalty card**: visits per card (12), the visit that gets a discount (6) and how much (20%), and which haircut the last visit gets free (Regular Haircut). At checkout the dashboard says when a reward is due and offers a one-tap **Loyalty 20% off** or **Loyalty free cut** button.
- **Cut photo:** open a finished visit (Edit) → **Add photo**. The client sees it on their booking page so they can ask for the same cut; **Add to gallery** puts it on the website.

- **Served late:** when a client booked with a senior barber comes more than 20 minutes late (5 for juniors) and still gets their cut, tap **Served late** on the booking. Checkout opens with the full price and the down payment isn't taken off; it's kept, half to the barber. **No-show: late fee** is for when they didn't come or weren't served.
- **Add-ons on the booking page:** "Pay at the shop" includes add-ons picked for the visit (and the second person's), so the client sees the real amount.
- **Official receipt numbers (BIR):** Shop setup → **Official receipts (BIR)** → tick "Number every receipt in order", and fill in the prefix (e.g. OR-), the next number, your TIN and BIR permit / ATP number. Every sale then gets the next number in order (OR-000001, OR-000002, …), counted on the server so two phones never get the same number, and the receipt says "Official receipt" with the TIN and permit. The Excel export has a **Sales book** sheet (date, receipt number, client, gross sales, discount, net sales, payment, paid online earlier, paid at the shop) for your bookkeeper. Have your accountant confirm the setup with your BIR RDO before you rely on it as your official receipts.
- **Backups:** Shop setup → **Backups** → **Download full backup** (one file with everything) or **Download clients, sales and bookings (Excel)**. On the live site, `weeklyBackup` also saves a full copy to Firebase Storage every Sunday at 3 AM and keeps the last 12 weeks.

## Website extras

- **Events & promos:** always on the website (button "Events" in the menu). Add events and promos in Website → Promos & events; when there's nothing on, it says so and points to your Facebook page.
- **Leave a review:** a button next to the reviews (and after a 4- or 5-star rating) opens your Google review page. Set the link in Website → Star rating → Link to the reviews.
- **Style gallery:** tag each gallery photo with a style and barber (Website → Gallery). Customers filter by style, and **Book this look** books that barber with the look in the notes.
- **Barber profiles:** tap a barber to see their bio (Staff → Edit → Short bio), days in, starting price, rating and recent work.
- **Map:** a Google map under Visit, with your own "How to find us" note (Shop setup).
- **Open now:** in the header, hero and next to the map.
- **Messenger:** a floating "Message us" button, made from your Facebook page link (or set your own in Shop setup).
- **FAQ:** "Good to know" section. It starts with suggested answers written from your booking rules; edit them in Website → Questions (FAQ).

## Repeat business

- **Time for a trim**: `sendRebookReminders` runs at 10 AM every day. It texts (and emails, if known) clients whose last visit was 28 days ago and who have nothing booked. Change the number of days, or set it to 0 to turn this off, in Shop setup → Online booking rules. Clients → **Due for a trim** lists who's due and lets you send one now. Tick "Don't send trim reminders" on a client to opt them out.
- **Loyalty card**: the customer's booking page shows their stamps, for example "5 of 12 visits · Your next visit: 20% off". Visits count when a sale is rung up for that client, matched by mobile number.
- **Waitlist**: when a day is full, customers can join its waitlist for a time of day and, optionally, a barber. When a booking is cancelled, rescheduled or an unpaid hold expires, the first 5 matching people get a text and email. It's first come, first served. The Schedule tab shows the waitlist for each day.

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
  assets/site.js · booking.js · styles.css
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


## Search in the dashboard menu

The box at the top of the side menu (or press `/` or Ctrl+K / ⌘K anywhere; on a phone, the magnifier in the top bar) finds:
pages, sections inside a page (type "PhilHealth", "13th", "opening hours", "vale"…), clients by name or phone, staff,
services, products, suppliers, upcoming bookings, and quick actions (new walk-in, + expense, cash advance…).
Only what the signed-in person may open is listed. Arrow keys move, Enter opens, Esc closes. A section result scrolls
to that panel and outlines it for a moment. Code: `public/assets/dash/search.js`.

## Owner-set payroll amounts

- **Payslip → Change amounts** (drafts only, not locked): set any holiday line, overtime, SSS, PhilHealth or Pag-IBIG
  by hand, and add extra pay or deductions (bonus, allowance, uniform…), each marked taxable or not, with
  a note printed on the payslip. Saved in `slipAdjust/{cutoff}_{staffId}`; "Use the worked-out amounts" removes it.
- **13th month → Change**: pay a different amount (`slipAdjust/13_{year}_{staffId}`).
- **Holidays for pay → Pay rates**: the shop's own holiday and overtime percentages (`info.policy.payRates`), starting
  from the DOLE rates. **Shop event**: a day with its own pay (worked % and off %), e.g. the shop's anniversary.
- **Contributions → Where these amounts come from** explains the pay base and the legal sources (SSS Circular 2024-006 /
  RA 11199, PhilHealth under RA 11223, Pag-IBIG HDMF Circular 460).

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
