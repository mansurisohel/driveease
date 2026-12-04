# DriveEase corrections (this pass)

## Verified defects fixed (each has a regression test in server/tests/hardening.test.js)
1. Admins with no permissions could read customer contact messages and the dashboard. Now: manage_contacts permission added; dashboard requires a staff permission.
2. Owner could set an unpaid booking straight to "completed". Now: explicit transition rules; paid check enforced; closed bookings are final.
3. A cancelled and refunded booking could be reopened to "confirmed". Now blocked.
4. Impossible dates (e.g. 2027-02-31) were silently rolled over to 3 March. Now rejected.
5. Full ID numbers were returned in every booking response. Now only the last 4 digits are shown.
6. Expired unpaid holds stayed "pending" forever. Now closed (cancelled, history kept) before any read or payment.
7. Revenue total on the payments screen summed only the 1000 newest rows. Now a database sum.
8. Contact unread count was calculated on a capped list. Now counted in the database.
9. Suspended accounts could complete a password reset. Now blocked.
10. Production would accept an example JWT secret copied from the repo. Now rejected.
11. `seed:reset` was guarded only by NODE_ENV and deleted every user. Now needs SEED_ALLOW_RESET=true and a dev/test database name, and is blocked in production.
12. Production frontend build fell back to localhost:5000 when VITE_API_URL was unset. Now uses /api/v1.
13. Admin form pre-filled the password "admin123". Removed.
14. Founder/avatar image was an 8 MB file, duplicated twice. Resized to 512 px (383 KB each).

## Seed system
- Idempotent: stable keys, existing records skipped, never overwritten, never deleted (outside the guarded reset).
- Demo data: 10 customers, 20 bookings covering all statuses, matching payments (success, failed, refunded), 8 contact messages.
- `npm run seed:verify` checks relationships and status/payment consistency.

## Added in the second pass
- Background sweep (every 60 s) closes expired unpaid holds on the server, in addition to cleanup on reads and payments.
- 16-step end-to-end workflow test (server/tests/workflows.test.js), one step per flow in the brief.
- Owner dashboard: growth badges are hidden when last month had no activity (was a misleading +100%).
- Browser checks (real Chromium, live API + Vite dev server):
  - no page overflows horizontally or throws JS errors at 320/375/430/768/1024/1366/1920 px (home, cars, about, contact, login)
  - customer login and My Bookings load
  - owner login and dashboard load from database records
  - add-admin form starts with an empty password and offers "Manage Messages"
  - an admin without manage_contacts gets 403 from the contacts API

## Known issues found but not fixed
- Owner avatar falls back to ui-avatars.com, which sends the owner's name to a third party on every page view. Replace with local initials.
- Dashboard revenue uses two number formats (₹7,58,679 in the animated counter, ₹758,679 in the card).
- Owner avatar fallback cannot load in the sandbox (no internet), so it shows as broken here.

## Still open (see final report)
- vercel.json still contains the YOUR-RENDER-SERVICE placeholder.
- No real browser tests at the viewport widths listed in the brief.
- Cloudinary, SMTP and Atlas were not exercised (no credentials here).

## Third pass
- Notifications: bell in customer navbar (desktop + mobile) and owner header. Real events: booking requests, payments, confirmations, pickups, returns, completions, cancellations, messages, car changes. Per-person read state.
- Car photos: Cloudinary in production; local folder in development only. Files checked by their actual bytes. Replacing or deleting a car removes its old file. Photos appear in customer listings.
- My Bookings: payment details per booking (status, method, transaction ID, price breakdown, failed attempts, demo refund note). Notifications open the right booking.
- Owner: profile dropdown (sidebar and top bar) with details and links. Manage Fleet opens the car from a notification and shows owner details.
- Forms: shared form system (field height, icon spacing, error banners, responsive button rows); one-off icon padding unified.
- Removed non-working Google and Facebook sign-in buttons (login, sign-up, account page). They only showed "not available yet".
- Removed third-party avatar generator (ui-avatars.com) and external car-photo fallbacks. Initials are shown instead.
- Owner booking view shows the last 4 digits of ID numbers only.
- Mobile: bell added to the customer header; panel fits the screen; no horizontal overflow at 375 px on 14 pages.

## Verification in this pass
- Backend tests: 86 passing (includes 13 new photo and notification tests).
- Browser: 15 checks pass (photo upload → listing, bell → car editor, bell → payment panel). Mobile overflow: 0 pages.
- Not verified: Cloudinary (no credentials), real email, production deployment, mobile form review screen by screen.

## Fourth pass (production-readiness)
Fixed
- Double booking: booking creation now runs the availability check and the insert inside one MongoDB transaction, and both competing requests write the same car document, so one waits or retries. On a standalone database (no transactions) the earlier earliest-wins logic is used. Both paths are tested.
- Duplicate submissions: the same customer re-sending the same car and dates within a minute gets a clear error before the availability check.
- Owner ownership: owners can only change, toggle or delete cars they own (403 otherwise). Owners only see and act on bookings for their own cars (404 otherwise, so other owners' bookings are not revealed). Staff admins keep permission-based access.
- Owner dashboard: all figures are counted from the database and scoped to the owner's fleet. Added active and cancelled counts.
- Rejections: a rejected request is reported to the customer as "not accepted" with the owner's reason, not as a cancellation. Rejecting a completed or already-cancelled booking is refused.
- Notifications added: customer "request received"; customer "not accepted"; staff alert on new customer registration; staff alert on new fleet owner account.
- Seed: every car is assigned to an owner account when it has none (existing owners are never changed). The verifier now checks car owners, duplicate booking IDs and transaction references, and unknown status values.
- Lint: 0 errors (was 9). Fixed unnecessary regex escapes and two empty catch blocks.

Verified
- Backend: 98 of 98 tests pass on a replica set (transactions on) and 98 of 98 on a standalone database (fallback).
- New integrity tests (13): simultaneous identical bookings resolve to exactly one winner across three date ranges; duplicate guard; owner isolation; rejection path; invalid transitions; registration alert; seed and verify.
- Browser: photo upload to customer listing, notification to editor, notification to payment panel: 15 of 15.
- Mobile overflow at 375 px: 14 of 14 pages. Public pages at 320–1920 px: 35 of 35 with no overflow and no JavaScript errors.
- Seed: second run creates nothing; verifier reports no issues on the development database.

Known gaps (not done in this pass)
- Frontend unit tests: no test framework is configured in the client and none was added. Browser scripts are the only frontend tests.
- Forms: screen-by-screen review and visual check of every form is not complete. Shared form system from the previous pass remains.
- Admin lists: no server-side pagination yet. Booking staff list is capped at 2000 rows.
- Notification duplicates: each business event creates one notification, but retried requests are not deduplicated beyond the booking duplicate guard.
- Notifications pointing at deleted records: the link opens the list, which shows nothing for that booking; no explicit "no longer available" message.
- Dashboard UI does not yet display active or cancelled counts (the API returns them).
- Cloudinary, email and production deployment were not exercised. No deployment work was done.
- The original "updated ZIP" referred to in the prompt was not present in the upload folder; work continued on the latest working copy.

Local development note
- Transactions need a replica set. A single-node replica set is enough: start mongod with --replSet rs0 and run rs.initiate(). Without it the app still works, using the fallback.

## Fifth pass: booking errors, owner visibility, MongoDB DNS
Reported: an error appears while booking, and the booking does not appear on the owner side.

Findings (reproduced in the browser)
- A demo payment failure shows "Payment failed (demo). Your booking is still held". The booking is saved as an unpaid hold, and the owner sees it. In development, demo payments fail 10% of the time by default (DEMO_PAYMENT_FAILURE_RATE). Set it to 0 in server/.env to stop random failures while testing.
- The owner's booking list loaded once and refreshed only on tab focus, so new bookings looked missing until a reload. Fixed: the list refreshes every 30 seconds (verified: a new booking appeared on the owner page after 26 seconds without a reload).
- Cars without an owner hid their bookings from the owner. Fixed: on every server start, cars with no owner are assigned to the earliest owner account. Cars that already have an owner are never changed.
- Rebooking the same dates while the first unpaid hold is open showed a generic "already booked" message. Now it says the booking is on hold and points to My Bookings. Tested.
- The car page labelled ₹6,400 as "Total" while checkout showed ₹7,601 (GST and convenience fee). The car page now says "Rental subtotal" and notes that GST and the fee are added at checkout.

DNS configuration (as requested)
- server.js, app.js and seed/seed.js now start with the dns.setServers(['8.8.8.8', '8.8.4.4']) block. Note: this replaces the system DNS for the whole Node process. If your network blocks public DNS, remove the block and fix the network instead.

Tests
- Backend: 100 of 100 pass (replica set).
- Integrity: 14 of 14 pass, including the new own-hold message test.
- Browser: 15 of 15 checks pass; owner sees a new booking without reload; payment failure screen reproduced and correct.
