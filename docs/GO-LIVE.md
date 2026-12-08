# Going live: test with the real accounts

Everything has been tested in demo mode, where payments, emails and texts are skipped. Before the shop uses the
system for real, go through this list once with the real accounts connected (see [SETUP.md](SETUP.md)). Use a
staff member's phone and your own phone as test clients. Tick each line; if one fails, note what happened.

## 1. Sign-in and security
- [ ] The owner signs in on a new device and gets the 6-digit code by email (and by text, if the owner's mobile is set).
- [ ] A receptionist account can't open Income & expenses, Payroll, Reports or Shop setup.
- [ ] A barber account sees only My day and My pay, with only their own clients and pay.
- [ ] Run the database rules tests: `cd tests/rules && npm install && npm test` (all pass).

## 2. Online booking and payments (PayMongo, live mode)
- [ ] Book online with GCash for ₱200: the payment page opens, the booking turns "Booked" in Schedule, the slot disappears from the website.
- [ ] Book with a card and with Maya the same way.
- [ ] Start a booking and don't pay: after 15 minutes the slot comes back.
- [ ] Book with the "pay by GCash screenshot" option: it shows under "GCash screenshots to check"; approving it confirms the booking.
- [ ] Refund one test deposit in PayMongo and mark it refunded in the booking.
- [ ] The PayMongo fee shows in Income & expenses → Fees & tax.

## 3. Emails (Gmail app password)
- [ ] The client gets the booking confirmation email with the booking link; the link opens the booking page.
- [ ] Reschedule and cancel from the booking page: both send an email and update the dashboard.
- [ ] The shop gets the "new booking" alert email.
- [ ] Email a receipt from checkout, and email a payslip from Payroll.
- [ ] Turn on the nightly summary (Shop setup → Access & security) and check it arrives at 9:30 PM.

## 4. Texts (Semaphore, approved sender name)
- [ ] Booking confirmation text, the day-before reminder and the 2-hours-before reminder arrive (use a booking for tomorrow).
- [ ] "Text to confirm" on the Overview sends a text.
- [ ] Send a purchase order to a supplier by text.
- [ ] Text the day's summary to the owner from Close the day.
- [ ] Text a group with 2 test clients only (make a tag "Test" and pick it).
- [ ] Turn on Texts to staff and make a booking for a barber: they get a text.
- [ ] Income & expenses → Bills → Text credits shows the real Semaphore balance.

## 5. Phone notifications
- [ ] Turn on notifications in the dashboard on the owner's phone; a new online booking pops up.
- [ ] Install the **REAL Staff** app on a barber's phone, sign in, turn on notifications on My day; book for that barber and check the notification arrives.
- [ ] Install the **REAL Barbers** app on a client phone (Android: Install; iPhone: Share → Add to Home Screen), open a booking, tap **Turn on**; move the booking in the dashboard and check the notification arrives.
- [ ] Join the walk-in queue as two people, turn on notifications for the second, start the first in the chair: the second gets "You're next".
- [ ] Put a phone in airplane mode and open each app: it opens with the saved pages (prices, hours, My day) and shows the offline strip.

## 6. The shop day
- [ ] Open a cash shift, ring up a cash sale, a GCash sale and a split bill, close the shift and close the day: the drawer matches.
- [ ] Time in and out with the time clock QR and the kiosk PIN.
- [ ] Pay one payslip in cash from the drawer and one by GCash; lock the payroll; check nothing in it can be edited.
- [ ] Block a lunch break in the calendar and check the website can't book it.

## 7. Backups and a practice restore
1. In Google Cloud console → Cloud Storage, create a bucket (e.g. `gs://realbarbers-backups`, region asia-southeast1).
2. Give the Cloud Functions service account the roles **Cloud Datastore Import Export Admin** and **Storage Admin**.
3. Set `BACKUP_BUCKET=gs://realbarbers-backups` for the functions and deploy. The next night at 3 AM a folder with
   that day's date appears. Add a lifecycle rule on the bucket to delete folders older than 30 days.
4. **Practice restore (do it once):** create a separate test Firebase project, then run
   `gcloud firestore import gs://realbarbers-backups/2026-12-20 --project=<test-project>` and open the data in that
   project's console. Never import into the live project unless you mean to replace its data.
5. The dashboard's Shop setup → Import & backup → Download backup is a second, manual copy; download it monthly.

## 8. Before the first real customer
- [ ] Remove the test bookings, sales and clients (or reset the data) so reports start clean.
- [ ] Owner PIN set, two-step working, every staff member with their own sign-in.
- [ ] The website address on posters and the Facebook page points to the live domain.
