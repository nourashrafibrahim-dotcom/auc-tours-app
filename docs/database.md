# AUC Tours database

Postgres on Supabase. Built from the team's ER model plus five gaps found when the model was checked against the process maps.

## How changes work

- Every change to the tables is a new file in `supabase/migrations/`, named `<timestamp>_<what>.sql`. Files run in name order. A file that has already run is never edited; a fix is a new file.
- Sample data lives in `scripts/gen_seed.py`. Run `python3 scripts/gen_seed.py` to rebuild `supabase/seed.sql`.
- `tests/db/run.sh` builds a throwaway database, runs every migration and the seed, then runs `tests/db/checks.sql`.

## Tables

| Area | Tables | ER model |
|---|---|---|
| People | tourist, staff, guide_destination, guide_day_off | Tourist, Staff. guide_destination and guide_day_off are new (gap E3, Admin Guides section) |
| Tours | destination, tour, tour_itinerary_day, tour_inclusion | Tour. destination (gap) and tour_itinerary_day (gap E1) are new; tour_inclusion holds the included and not included lists |
| Trips | trip, trip_milestone, trip_problem, trip_preparation, supplier | Trip, Trip Milestone, Trip Preparation, Supplier. trip_problem is new (gap: the guide app's Report a problem); trip_milestone links each row to an itinerary stop, one row per stop done |
| Bookings | booking, booking_traveller | Booking, Booking Traveller |
| Health | health_question | Health Question. The API encrypts the question and answer (AES-256-GCM, key in the Vercel variable HEALTH_KEY) before they are stored, so the database holds ciphertext. Only staff with health_access read them |
| Feedback | feedback, public_review | Feedback, Public Review. Reviews are written in the app and shown on the tour page (the review site is simulated, as the write-up says); the manager's reply is stored on the review |
| Requests | request, request_update | Request, Request Update. request also carries the managing director's approval, a guest-facing reference (RQ-), the guest's contact details, and who it is waiting on; request_update rows can be internal notes |
| Admin | setting, message_template | Setting. message_template is new (gap E4) |
| Messages | guest_message | New. One row per message a guest receives (confirmation, pre-trip details, cancellation), written from message_template |
| Accounts | staff_session, tourist_session | New. Server-side sessions for staff sign-in and traveller accounts; each row holds the sha256 of the token the app sends as a Bearer header |

`trip_seats` is a view: seats left are always counted from live bookings, never stored.

## Differences from the ER model

1. Staff role adds Health Team, and staff has a health_access flag (gap E2).
2. Tour has a destination (gap) and a published_at date (draft until published in Tour design).
3. Trip Preparation item types add Transport, Accommodation and Meals, the three the prototype checklist uses.
4. Request carries approval_status, approval_amount, decided_by and decided_at, so refund exceptions and remedies can wait for sign-off without a separate table.
5. health_question accepts a guest who is not signed in (asker_name, asker_email), as the prototype does.
6. Tourist and Staff have auth_user_id, the link to the sign-in system.

## Rules the database enforces

- A booking cannot take more seats than the trip has left (trigger `booking_seats`).
- Minimum travellers cannot exceed group size; scores are 1 to 5; health questions need consent.
- A confirmation message is written when a booking is confirmed, and a cancellation note when the guest cancels (trigger `booking_messages`). `send_pretrip()` writes pre-trip details once per booking, for trips starting tomorrow (Cairo time) or for one trip when staff press Send now.
- `cancel_trip()` cancels a departure with a reason, sets the guests' choice deadline (20:00 Cairo the day before, or six hours later if cancelled late) and writes the cancellation message to every confirmed booking; `move_booking()` re-creates a booking on another date of the same tour (seats checked by the usual trigger) and marks the old one Moved; `refund_cancelled_booking()` refunds in full; `settle_cancelled_trips()` (run by the API) refunds everyone left after the deadline. `prep_defaults()` gives a new departure its standard checklist items.
- `record_feedback()` stores one score per confirmed booking once the trip has started; a score at or below `low_score` opens a High-priority Recovery request with the guest's comment.
- Paid bookings keep the cancellation terms of the day they paid (`terms_*` columns filled by `pay_booking()`, copied by `move_booking()`, read by `refund_for()`); a changed rule applies to bookings paid after it (Map 8 step 9).
- `message_template_fields` trigger: a template must keep every field in `required_fields`. `staff_health` trigger: a guide never gets `health_access`; removing a staff member ends their sessions. `guide_day_off_free` trigger: a day off cannot fall on a trip the guide is assigned to.
- `tick_trips()` (run by the API) moves departures to Running on their start date and to Completed after their end date, Cairo time. `mark_milestone()` lets only the trip's guide mark a stop done or undo it; the last stop done makes the trip Completed.
- `escalate_requests()` also passes a request from a guide to the office (owner cleared, internal note) when the guide has not replied within `escalate_minutes`.
- `escalate_requests()` (run by the API when staff open the queue) marks requests with no first reply after `escalate_minutes` as Escalated, and closes requests the guest left unanswered for `auto_close_days` after our last reply.
- Row level security is on for every table with no policies, so the browser's public key reads nothing. Only the API, using the server key kept in Vercel, reads and writes.

## Sample data

Matches the published prototype: 3 tours, 12 departures with the same seats left, Hannah Clarke (AT-4182, 2 travellers, White & Black 10 Dec) and Klaus Becker (AT-4120, Safaga 14 Dec), 5 staff, 6 suppliers, preparation costs for 3 trips, 16 settings (auto_close_days was added with requests), 7 message templates (plus the guest cancellation template added with messages), 2 approvals waiting, each with a short request thread. New request references start at RQ-7303. Two past trips (White & Black 26 Nov, Safaga 9 Nov) with bookings AT-4101 to AT-4104, three scores and three public reviews (one answered) were added with feedback. Names of the other sample travellers are invented. New booking references start at AT-4201.

## Defects pass (migration 20261206040000)

- The database's default time zone is Africa/Cairo, so `current_date` and `now()::date` in every rule mean Cairo's day.
- `cancel_booking` on a departure the operator has cancelled hands over to `refund_cancelled_booking` (full refund); a booking on a trip that has started can no longer be cancelled by the guest.
- Tour design keeps each itinerary day's row when a tour is edited (guides' milestones point at it); a day a guide has ticked cannot be removed, only reworded.

## Traveller accounts (migration 20261206060000, step 20)

- `tourist.password_hash` (bcrypt via pgcrypto) and `tourist_session` mirror staff sign-in (`staff.password_hash`, `staff_session`). Row level security is on; only the API reads and writes.
- `register_tourist(name, email, password, phone)` creates the account and returns the tourist id. Rules: at least 8 characters, a non-empty name, email stored in lower case. An email that already has a password is refused ("An account with this email already exists. Sign in instead."). A guest who booked before without an account keeps the same tourist row, so their earlier bookings appear in the account.
- `check_tourist_password(email, password)` returns the tourist id or null; `set_tourist_password(id, password)` changes it with the same length rule.
- Deleting a tourist removes their sessions (foreign key on delete cascade).

## Review fixes (migration 20261206140000, step 29)

- `register_tourist(name, email, password, phone, booking_reference)`: an email that booked before without an account needs one of its booking references to become an account (the same proof My trip uses). Without it the error has the hint `claim`, and the API answers 409 with `claim: 'booking'`. The four-argument form goes through the same check.
- `confirm_trips()` also gives the go-ahead to a departure the managing director decided to run below its minimum (`run_below_minimum`), including decisions made before go-aheads existed; the migration confirms those still Open. An Open departure whose start date has come shows in Tour management as "Started without a go-ahead: decide now".
- `trip_not_retired` lets `move_departure()` create the new date of a booked departure of a retired tour (session flag `auc.moving_departure`); nothing else can add a date to a retired tour.
- `pay_approval(request)` pays an approved refund exception or remedy with an amount: it adds the amount to the refund of the guest's live booking (a Moved booking is followed to its new date), never more than was paid, sets Part refunded or Refunded, writes the `xrefund` message and marks `approval_refund_paid`. A request with a paid refund cannot be sent to Approvals again. Revenue everywhere is what was paid minus what was refunded, for confirmed and cancelled bookings.
- `send_surveys()` sends one reminder (`survey2`) when a finished trip is not scored three days after the survey message.
- `staff.summary_seen_week` and `summary_ready_week()`: last week's summary is ready from Monday 08:00 Cairo; the managing director's "This week" menu item shows New until it is opened.
- `trip.safety_status` (OK, Watch, Unsafe), `safety_note`, `safety_at`, `safety_by`: the weather and safety check before departure. It records the check only; the console suggests the at-risk notice (Watch) or cancelling (Unsafe).
- Sample data: the two seeded approvals (RQ-7301 refund exception, RQ-7302 recovery) are High priority, in `scripts/gen_seed.py` and on databases that already have them.

### Scheduler note (migration 20261206090000)

The pg_cron block in `20261206090000_rule_fixes.sql` runs `create extension pg_cron` whenever the extension is available. On Supabase that works. On another Postgres where pg_cron is installed but not in `shared_preload_libraries`, that statement fails and stops the whole file. That file is not edited (it has already run on Supabase); on such a server, remove the block before running it, and schedule `select run_timed_rules()` some other way. Pages still run the timed rules when they open. Check once on Supabase that the job exists: `select * from cron.job where jobname = 'auc-timed-rules'`.
