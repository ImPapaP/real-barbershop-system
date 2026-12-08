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

## Guides

| Guide | For |
|---|---|
| [docs/SETUP.md](docs/SETUP.md) | Connecting Firebase, PayMongo, Semaphore and Gmail, first sign-in, alerts |
| [docs/GO-LIVE.md](docs/GO-LIVE.md) | Testing everything with the real accounts before launch, backups and a practice restore |
| [docs/FEATURES.md](docs/FEATURES.md) | What every page and feature does |
| [docs/DEVELOPER.md](docs/DEVELOPER.md) | Code layout, tests (unit, browser, database rules), security notes |
| [docs/HANDOVER.md](docs/HANDOVER.md) | The owner's handover pack: one page per role, the accounts list, what to do if something breaks |
