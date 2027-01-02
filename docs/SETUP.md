# Setting up REAL Barbers

> **January 2027: PayMongo removed.** Down payments are paid only by the shop's InstaPay QR / GCash number with a screenshot upload that the shop approves. Skip every PayMongo step and secret below; `paymongoWebhook` no longer exists.


How to connect Firebase, PayMongo, Semaphore and Gmail, open the dashboard for the first time, and turn on alerts. For testing everything before launch, see [GO-LIVE.md](GO-LIVE.md).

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

- **PayMongo** (https://dashboard.paymongo.com): sign up and complete business verification. R3AL BARBERS INC. is an SEC corporation: PayMongo needs the SEC Certificate of Incorporation, the Articles of Incorporation and By-Laws, a valid ID of the person the board authorizes, and a notarized Secretary's Certificate naming that person and the payout account (not needed for a One Person Corporation). Payouts go to the shop's **PayMongo Wallet** (a corporation can't use a personal GCash or bank account). Approval can take several days. Test keys (`sk_test_...`) work right away. Turn on GCash, Maya, cards and QR Ph under Settings → Payment Methods.
- **Semaphore** (https://semaphore.co): sign up, buy credits, and apply for a sender name such as `R3ALBARBERS`. Copy your API key.
- **Gmail app password**: in the shop's Google account, turn on 2-Step Verification, then create an app password at https://myaccount.google.com/apppasswords. (Free, but only useful once the backend is deployed.)

#### 8. Deploy the booking backend

```bash
cd functions
cp .env.example .env        # then edit .env: SITE_URL, SHOP_EMAIL, SMS_SENDER_NAME, PAYMENT_METHODS
npm install

firebase functions:secrets:set PAYMONGO_SECRET_KEY      # sk_test_... for now, or type: none to start with GCash only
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
   - **Starting before PayMongo approves the shop:** untick **Take online payments with PayMongo** and keep **Also let customers pay by GCash screenshot** ticked. Clients then pay the down payment by GCash (or InstaPay to the GCash number) and upload the screenshot; the front desk approves it on the Schedule. Tick the PayMongo box again after step 11.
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

## Phone notifications

Each phone or tablet turns them on in the side menu (📵 / 📲). The server sends new online bookings, GCash screenshots, QR walk-ins (owner and front desk), staff requests and low stock (owner) through Firebase Cloud Messaging, even when the dashboard is closed. Set up once: Firebase console → Project settings → Cloud Messaging → **Web Push certificates → Generate key pair**, then paste the key as `VAPID_KEY` in `public/assets/firebase-config.js`. The same key turns on notifications in the customer app (`clientPush/`) and for barbers in the staff app. On iPhone, add the app to the Home Screen first. Without the key (and in the demo), notifications still show while the dashboard is open in the background.

## Live Google reviews

The homepage shows the shop's Google rating and up to 5 Google reviews, straight from Google Maps, above the shop's own reviews.
- **Set up once:** in Google Cloud (the same project as Firebase), turn on **Places API (New)**, create an API key, and restrict it to Places API (New). Save it with `firebase functions:secrets:set GOOGLE_MAPS_API_KEY`. Find the shop's **Place ID** with Google's Place ID Finder and paste it in **Shop setup → Star rating → Live Google reviews**, then tap **Test Google reviews**.
- **How it works:** Google's terms don't allow saving reviews, so each visit asks Google live, through the server so the key stays secret, and only when the visitor scrolls near the reviews.
- **Cost:** Google gives 1,000 of these a month free (Place Details Enterprise + Atmosphere). The website stops asking after **30 visits a day** (about 900 a month; change it in the same place). After that it shows the shop's own reviews and a link to Google until the next day. Also set a budget alert in Google Cloud.
- **What Google requires** (and the website does): the author's name, photo and profile link as Google gives them, a link to each review on Google Maps, the Google Maps credit, a note that reviews are sorted by Google, and a note when Google translated a review. That means Google reviews show the full name Google gives; the first name + last initial rule applies only to the reviews you add yourself.
- The demo has no Google key, so it shows a note where the reviews will be.

