# REAL Barbers system: owner handover pack

For the owner of REAL Barbers (Antipolo). It covers what each person does in the system day to day, which accounts
the shop owns, and what to do when something goes wrong. Passwords are never written here; keep them in a password
manager.

## The owner: one page

**Every day**
- Overview → Today: check **Needs attention** (bookings with problems, bills due, low stock, low text credits, requests from staff).
- Approve GCash screenshots under "GCash screenshots to check" after finding the payment in the shop's GCash history.
- Read the end-of-day text or the 9:30 PM email summary.

**Every cutoff (15th and end of month)**
- Payroll → Payslips: check each payslip, change amounts if needed, then **Mark all paid** (cash or online). Lock the payroll when done.
- Payroll → Contributions: remit SSS, PhilHealth and Pag-IBIG; record the shop's share as an expense.

**Every month**
- Income & expenses → Bills: pay rent, electricity, water, internet, Firebase and Semaphore; each becomes an expense.
- Income & expenses → Expenses: check the budget; Reports for the month.
- Shop setup → Import & backup: download a backup.

**Only the owner can**: see income and pay, change prices and settings, give sign-ins and extra access, void sales
without the PIN, unlock payroll. The **owner PIN** lets a receptionist do one owner action while you're there.

## The receptionist: one page

- **Open**: Checkout → Open shift, count the starting cash.
- **Walk-ins**: + Walk-in, or the client scans the walk-in QR. Start them from the Walk-in queue.
- **Bookings**: Schedule → Calendar. Tap an empty spot to book or block time; drag a booking to move it.
- **Checkout**: pick services, choose the barber, add products or a package, take payment (cash, GCash, Maya, card or split). Use the client's package if they have one.
- **Clients**: search by name or phone; open a client to see visits, bookings, preferences and allergies.
- **Close**: Close the day, count the drawer, text the summary to the owner.
- **Needs the owner**: voiding a sale, big discounts, refunds, deleting clients. Ask for the PIN.

## The barbers: one page

- **Time in / out**: scan the time clock QR at the shop, or use the kiosk with your PIN.
- **My day**: today's clients, the next 7 days, your target progress, and requests (change my schedule, ask for an expense refund).
- **My pay**: payslips, commission and tips. Ask the owner if something looks wrong.
- **The REAL Staff app**: install it from the dashboard (Install app in the menu; on iPhone, Share → Add to Home Screen), then tap **Turn on notifications** on My day. New bookings for you, schedule answers and payslips arrive for free. Texts come too if the owner turns them on.

## Accounts the shop owns

| Account | What it's for | Owned by | Who else has access |
|---|---|---|---|
| Google account (shop Gmail) | Sends all emails; owns Firebase and Google Cloud | Owner | Developer as a project member |
| Firebase / Google Cloud (Blaze plan) | Website, database, sign-in, server functions, backups | Owner (card on file) | Developer (Editor role) |
| PayMongo (with the PayMongo Wallet) | Online deposits go to the shop's PayMongo Wallet; staff payouts (optional) | R3AL BARBERS INC. (the person the board authorized) | Nobody else |
| Semaphore | All text messages | Owner | Developer (optional, for setup) |
| Domain registrar | The website address | Owner | Developer (DNS only) |
| GitHub repository | The code and the preview site | Developer | Owner invited as admin |
| GCash (shop number) | Down payments by screenshot | Owner | Nobody |
| Google Business Profile / Facebook Page (optional) | Reviews and photos on the website | Owner | Page admins |

When the developer's work ends: remove their access from Firebase, Semaphore and the registrar, and keep the GitHub
repository (or have it transferred to the owner).

## If something breaks

| What you see | What to do |
|---|---|
| Clients say they can't book online | Check Shop setup → Opening hours and Online booking rules; check PayMongo is up. Take bookings by phone meanwhile; they still block the slot. |
| No texts are going out | Income & expenses → Bills → Text credits. Top up at semaphore.co if low. |
| No emails | The Gmail app password may have changed: make a new one and update it in the server settings (developer). |
| A payment was made but the booking isn't confirmed | It shows under Needs attention as "paid but the slot was taken": call the client to rebook, or refund in PayMongo. |
| The internet is down at the shop | Keep using checkout; sales save on the device and send when the internet is back (receipt numbers come later). |
| Someone can see what they shouldn't | Staff → Edit → Sign-in: change their access or remove the sign-in. Sign out every remembered device in Access & security. |
| Data was deleted by mistake | Ask the developer to restore from the nightly backup (Google Cloud Storage), or use the last downloaded backup. |
| A phone with the dashboard is lost | Change that person's password, remove their sign-in if needed, and sign out every remembered device. |

## Support

Developer: Carlo Mangahas. Code and guides: the GitHub repository (README and the docs folder).
