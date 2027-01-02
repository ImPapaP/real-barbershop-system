# What the system does

> **January 2027: PayMongo removed.** Down payments are paid only by the shop's InstaPay QR / GCash number with a screenshot upload that the shop approves. Skip every PayMongo step and secret below; `paymongoWebhook` no longer exists.


Every feature, page by page: the website, online booking, the dashboard, payroll, reports and more.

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

## The two apps (install on a phone)

The website and the dashboard install as apps. They are the same pages, so they use the same database: a booking made in the customer app shows in the staff app right away.

| App | Who | Install from | Notifications | Offline |
|---|---|---|---|---|
| **REAL Barbers** | Clients | The website: the Get the app card on phones, or Get the app in the footer | Booking confirmed, reminder the day before and 2 hours before, moved or cancelled, GCash not confirmed, "You're next" in the walk-in queue, thank-you and rating, waitlist slot open | Opens with the saved prices, hours, team and last booking; booking and paying need internet |
| **REAL Staff** | Owner, receptionist, barbers (each sees their own screens after signing in) | The dashboard: Install app in the side menu, or the card on My day | Owner and front desk: new bookings, GCash screenshots, walk-ins, requests, low stock. Barbers: new or moved bookings for them, schedule answers, payslip ready | Opens and checkout keeps working; changes are sent when the internet is back |

Android and computers (Chrome, Edge) show an Install button. iPhone has no install button in Safari: the app shows the steps (Share → Add to Home Screen), and notifications work only after the app is opened from the Home Screen (iOS 16.4 or later). Client notifications are free and come on top of the texts; each client turns them on from their booking page, and every later booking on the same mobile number reaches the same phone. Code: `public/assets/pwa.js`, `public/sw.js`, `public/app.webmanifest`, `public/r3al-hq-7m2k/app.webmanifest`; server: `clientPush`, `pushQueueNext` and `pushStaff` in `functions/index.js`.

## Light and dark mode (dashboard)

The dashboard has a sun / moon button at the bottom of the sidebar, and the staff sign-in page has one at the top. The choice is saved on that phone or computer. Before anyone picks, it follows the device's own setting. The saved mode is applied before the page draws, so there's no white flash. The public website has no button: it always follows each visitor's own phone or computer setting.

## Split bills

At checkout, choose **Split bill**, type the cash part, and pick how the rest is paid (GCash, Maya, card or bank). The rest is filled in for you, and the cash received and change work on the cash part. The cash drawer, Close the day, income by payment method, the payment filter, exports and the receipt all count each part under its own method, so everything still adds up.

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
- **Loans and other debts (Payroll → Loans & debts → + Add debt).** Type: loan, products taken, cash short, uniform or tools, other. Set the amount, **each time** (quick ₱50–₱500 buttons), the date given, when to start, and the **days** (Mon–Sun buttons with Every day / Mon–Sat / Weekends / Clear, and a strip of the next 14 days). Everything can be edited later, a debt can be paused, single history lines can be removed, and a debt can be deleted. When the owner taps **Pay**, each debt's share (each time × the picked days since the last payout) comes off what's handed over; change it or put 0 to skip (skipped days aren't added later). **Cash payment** records money handed back. Staff see their own debts, balance and history in **My pay**.
- **Most that can come off one payout** (slider, Payroll → Loans & debts): a % of what's owed. Contributions come first, then debts oldest first; the Pay window shows when an amount was limited.
- **When they're paid (Staff → Edit):** every day, once a week (pick the payday, Mon–Sun), or every 15th and end of month. Staff → Pay tags "Payday today". Payslips still add up each cutoff; the money already handed over, contributions and debts taken during the cutoff show under **Already paid during this period**, and **Mark paid** only hands over what's **left to pay**.
- **Government contributions when paying (Staff → Edit → Government contributions → When I pay them):** pick the collection days (Mon–Sun). Each collection takes the month's share × collection days so far ÷ collection days in the month, minus what's already been taken. The month's share comes from the fixed amount in Staff → Edit, or last month's pay; on the last collection day it uses this month's real pay so the month ends right (it can give some back). Saved on the payout; payslips don't take it again. Contributions to remit still shows the month's full amounts.
- **Sliders for percentages:** commission, loyalty discount, receptionist's biggest discount, holiday and overtime rates, and the payout limit can be dragged or typed.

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
- **Down payment and late rules (owner, Nov 2026):** only senior barbers take a ₱200 down payment. Juniors: 20-minute grace (was 5 until Dec 2026), then the slot can go to a walk-in. Seniors: 20-minute grace; after that the down payment is kept and the full price is owed (**Collect late fee** on Schedule). Cancel 48+ hours before for a refund (shows *Send back ₱200* → *Mark refunded*). A pop-up with these rules must be ticked before booking a senior barber.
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

## Owner-set payroll amounts

- **Payslip → Change amounts** (drafts only, not locked): set any holiday line, overtime, SSS, PhilHealth or Pag-IBIG
  by hand, and add extra pay or deductions (bonus, allowance, uniform…), each marked taxable or not, with
  a note printed on the payslip. Saved in `slipAdjust/{cutoff}_{staffId}`; "Use the worked-out amounts" removes it.
- **13th month → Change**: pay a different amount (`slipAdjust/13_{year}_{staffId}`).
- **Holidays for pay → Pay rates**: the shop's own holiday and overtime percentages (`info.policy.payRates`), starting
  from the DOLE rates. **Shop event**: a day with its own pay (worked % and off %), e.g. the shop's anniversary.
- **Contributions → Where these amounts come from** explains the pay base and the legal sources (SSS Circular 2024-006 /
  RA 11199, PhilHealth under RA 11223, Pag-IBIG HDMF Circular 460).


## Future improvements (not built yet)

- **Client membership card: Standard, Loyalty, VIP** (idea from Dec 2026). A card on My visits with the client's name, member number, a QR the front desk scans to pull them up at checkout, and the stamp card. Clients move up on their own: Loyalty after 5 visits; VIP after 15 visits or ₱10,000 in the last 12 months, kept for 12 months then checked again. Visits count only after checkout. Suggested perks: Loyalty gets a birthday-month hot towel or beard trim and 5% off products; VIP gets 10% off services, booking up to 30 days ahead, no (or half) GCash deposit, and first pick of cancelled slots. Level-up email and text, and a Loyalty/VIP badge on Schedule and the client list. The owner sets the thresholds and perks in Shop setup. Optional later: Apple and Google Wallet passes (each needs a paid developer account).

## Bookings from Setmore (during the switch)
- Shop setup → Import & backup → **Bookings from Setmore**: paste each barber's Setmore 1-way sync (calendar) link, from either Setmore account, and pick the barber.
- Every minute (or **Sync now**) the server reads the links and adds Setmore bookings from yesterday up to 6 months ahead (existing ones included on the first sync) as appointments marked "From Setmore". Those times can't be booked on the website.
- Changes and cancellations made in Setmore show up at the next sync. Bookings already checked in or finished here are never changed by the sync.
- One way only: website bookings don't go to Setmore. Links are stored privately (owner only).
