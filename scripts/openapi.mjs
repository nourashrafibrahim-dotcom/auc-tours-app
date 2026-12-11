// Builds public/openapi.json, the OpenAPI 3 description of every route in lib/app.js.
// The Swagger page (public/swagger/) reads that file. Run: node scripts/openapi.mjs
// tests/api/openapi.test.js fails when a route in lib/app.js is missing here, or the other way round.
import { writeFileSync } from 'node:fs';

const G = 'guest@example.com';
const SAMPLE_DEP = '4e8b0a75-7a06-450d-8654-d88426400d61'; // live sample data: Siwa Oasis, 7 Jan 2027
// Sample staff logins (not real people). Shown on the Swagger page on purpose so the course instructor can test every role (Nour's decision, 11 Dec 2026).
const LOGINS = [
  ['Hassan Omar', 'Managing Director', 'hassan.omar@auctours.example', 'wFbB4gborlerfiWD'],
  ['Lina Emad', 'Customer Care', 'lina.emad@auctours.example', 'rghZJJTcb1a7ERST'],
  ['Salma Nabil', 'Health Team (only role that reads health questions)', 'salma.nabil@auctours.example', 'Xl2uaMAIYKU785o2'],
  ['Karim Mansour', 'Guide', 'karim.mansour@auctours.example', 'Ivy4tfyGQL09aqWp'],
  ['Omar Saeed', 'Guide', 'omar.saeed@auctours.example', 'KDS1h9AAwCdymFeQ'],
  ['Mona Adel', 'Guide', 'mona.adel@auctours.example', '893ggkT3yNTAq87G'],
];
const ops = [];
let tag = null;
const section = (t) => { tag = t; };
// auth: null = public; 'traveller'; 'any' = any staff role incl. guides; 'office' = Managing Director or Customer Care;
// 'md' = Managing Director; 'guide' = Guide; 'health' = staff with health access; 'optional' = public, more for staff.
const op = (method, path, summary, o = {}) => ops.push({ method, path, summary, tag, ...o });

// ---------------------------------------------------------------- Tours
section('Tours');
op('GET', '/tours', 'List published tours', {
  desc: 'All published tours, cheapest first, each with its next departure that has seats, its rating and review count.',
});
op('GET', '/tours/{code}', 'One tour with itinerary, departures and reviews', {
  desc: 'Day-by-day itinerary, what is and is not included, upcoming departures with seats left (each with its `id`, used as `trip_id` when booking) and public reviews. Codes: `wb` (White & Black Desert), `si` (Siwa Oasis), `he` (health program).',
  params: { code: 'wb' },
});
op('GET', '/settings', 'Booking rules shown to travellers', {
  auth: 'optional',
  desc: 'Without a token: the public rules (refund days and percent, seat hold minutes, reply targets, minimum check days). Signed-in staff get every setting.',
});
op('GET', '/minimum-check', 'Departures below their minimum', { auth: 'office', desc: 'Departures at or near the minimum check date and whether they reach the minimum number of travellers.' });

// ---------------------------------------------------------------- Bookings
section('Bookings');
op('POST', '/bookings', 'Hold seats (step 1 of 2)', {
  desc: 'Holds seats for the time set in Admin settings (15 minutes by default). Refused with 409 if the departure does not have enough seats left. Take `trip_id` from a departure in `GET /tours/{code}`. `whatsapp` is optional: without it the WhatsApp number is the phone number.',
  body: { email: G, trip_id: '<departure id from GET /tours/{code}>', travellers: ['First guest', 'Second guest'], pickup: 'Cairo Marriott, Zamalek', phone: '+20 100 123 4567', whatsapp: '+44 7700 900123', country: 'United Kingdom', notes: '' },
  ok: 201,
});
op('POST', '/bookings/{ref}/pay', 'Pay for a held booking (step 2 of 2)', {
  desc: 'Payments are simulated: no money moves. Card `4000 0000 0000 0002` is always declined (402) and the seats stay held; any other valid 16-digit card number, such as `4242 4242 4242 4242`, is accepted. The checkout page also asks for name, expiry and security code; those are checked in the browser and never sent.',
  params: { ref: 'AT-4201' }, body: { email: G, card_number: '4242 4242 4242 4242' },
});
op('GET', '/bookings/{ref}', 'Open a booking', {
  desc: 'The booking, its travellers, messages, the guide (from the day before the trip), and the refund the guest would get if they cancelled now. Found by reference plus the email used to book.',
  params: { ref: 'AT-4182' }, query: { email: { ex: 'hannah.clarke@example.com', req: true, d: 'Email used to book (the example is a sample booking)' } },
});
op('POST', '/bookings/{ref}/cancel', 'Cancel a booking', { desc: 'Cancels a confirmed booking, frees its seats and records the refund from the terms saved with the booking.', params: { ref: 'AT-4201' }, body: { email: G } });
op('POST', '/bookings/{ref}/pickup', 'Set the pick-up place', { desc: 'Adds or changes where the guest is picked up (hotel, or flight for health trips). Allowed until the trip starts.', params: { ref: 'AT-4201' }, body: { email: G, pickup: 'Cairo Marriott, Zamalek' } });
op('POST', '/bookings/{ref}/move', 'Move to another date after AUC Tours cancels', { desc: 'When AUC Tours cancels a departure: moves the booking to another date of the same tour with room for the group. The old booking is marked Moved.', params: { ref: 'AT-4201' }, body: { email: G, trip_id: '<another departure of the same tour>' } });
op('POST', '/bookings/{ref}/refund', 'Take the full refund after AUC Tours cancels', { desc: 'Guests who have not chosen by the deadline are refunded in full automatically.', params: { ref: 'AT-4201' }, body: { email: G } });

// ---------------------------------------------------------------- Feedback and reviews (process 6)
section('Feedback and reviews');
op('POST', '/bookings/{ref}/feedback', 'Score a trip', { desc: 'Scores the trip (1 to 5) once it has started, one score per booking. A score at or below the low-score setting opens a Recovery request in the service queue.', params: { ref: 'AT-4104' }, body: { email: G, score: 4, comments: 'Great guide, long drive.' }, ok: 201 });
op('POST', '/reviews', 'Publish a public review', { desc: 'For a scored trip. Shows on the tour page under the guest\'s first name and initial, with the manager\'s reply once posted.', body: { email: G, booking_reference: 'AT-4104', rating: 5, text: 'Unforgettable night in the White Desert.' }, ok: 201 });
op('GET', '/staff/reviews', 'Reviews to answer', { auth: 'office', desc: 'Every public review, unanswered first, with the reply deadline, whether it was answered in time, the private score and any recovery case.' });
op('POST', '/staff/reviews/{id}/draft', 'Draft a review reply (customer care)', { auth: 'office', desc: 'The draft waits for the managing director, who posts it or sends it back.', params: { id: '<review id>' }, body: { draft: 'Thank you for travelling with us...' } });
op('POST', '/staff/reviews/{id}/reply', 'Post the public reply', { auth: 'md', params: { id: '<review id>' }, body: { reply: 'Thank you for travelling with us...' } });
op('POST', '/staff/reviews/{id}/send-back', 'Send a draft reply back with a note', { auth: 'md', params: { id: '<review id>' }, body: { note: 'Mention the free night we offered.' } });

// ---------------------------------------------------------------- Health questions
section('Health questions');
op('POST', '/health-questions', 'Ask the health team', {
  desc: 'Needs `consent: true`, and a phone number when the reply should come by phone or WhatsApp. The question is encrypted by the API before it is stored. Returns a reference like HQ-501. Topics: ' + ['Is this program right for my condition?', 'Changing a treatment session', 'Medication and travel', 'Something else', 'Medical details for my booking'].join('; ') + '. reply_by: App and email, Phone call, WhatsApp.',
  body: { topic: 'Medication and travel', question: 'Can I bring insulin on the trip?', name: 'Klaus Becker', email: G, reply_by: 'App and email', consent: true },
  ok: 201,
});
op('GET', '/health-questions/{ref}', 'Read my question and its answer', { desc: 'Ask a question first with POST /health-questions, then use the reference and email it returns.', params: { ref: 'HQ-501' }, query: { email: { ex: G, req: true, d: 'Email used to ask' } } });
op('GET', '/staff/health', 'Health questions (health team only)', { auth: 'health', desc: 'Every question, decrypted, with the reply deadline and the guest\'s confirmed trips. Staff without health access get 403.' });
op('POST', '/staff/health/{ref}/answer', 'Answer a health question', { auth: 'health', desc: 'Stored encrypted.', params: { ref: 'HQ-501' }, body: { answer: 'Yes, keep it in your hand luggage...' } });

// ---------------------------------------------------------------- Requests from guests
section('Guest requests');
op('POST', '/requests', 'Message AUC Tours', {
  desc: 'Opens a request in the service queue and returns a reference like RQ-7303 with the reply target. A booking reference is optional and must belong to the email. Topics: Change my booking, Question about a trip, Problem during my trip, Complaint, Something else, Ask for a larger refund.',
  body: { name: 'Hannah Clarke', email: G, topic: 'Change my booking', message: 'Can we add one more traveller?', booking_reference: 'AT-4182' }, ok: 201,
});
op('GET', '/requests/{ref}', 'Read a request', { desc: 'Status and conversation (internal staff notes are never included).', params: { ref: 'RQ-7301' }, query: { email: { ex: 'julie.dubois@example.com', req: true, d: 'Email on the request (the example is a sample request)' } } });
op('POST', '/requests/{ref}/reply', 'Guest replies', { desc: 'Refused once the request is closed.', params: { ref: 'RQ-7301' }, body: { email: G, message: 'Thank you, that works.' } });
op('POST', '/requests/{ref}/solved', 'Guest marks it solved', { desc: 'After at least one reply from staff. Closes the request.', params: { ref: 'RQ-7301' }, body: { email: G } });
op('POST', '/requests/{ref}/unsolved', 'Guest says it is not solved', { desc: '"Is this solved?" answered No: the request goes to customer care with what the guest said.', params: { ref: 'RQ-7301' }, body: { email: G, message: 'The jeep still has not arrived.' } });

// ---------------------------------------------------------------- Traveller accounts
section('Traveller accounts');
op('POST', '/account', 'Create an account', { desc: 'Creates the account and signs in. On success Swagger fills the traveller token in for you. An email that already has an account is refused with 409. Password: 8 characters or more.', body: { name: 'Hannah Clarke', email: G, password: 'choose-a-password', phone: '+44 7700 900123' }, ok: 201 });
op('POST', '/account/login', 'Traveller sign in', { desc: 'Returns a token for 12 hours. On success Swagger fills it in for the traveller routes.', body: { email: G, password: 'your-password' } });
op('POST', '/account/logout', 'Traveller sign out', { auth: 'traveller' });
op('GET', '/account/me', 'My profile', { auth: 'traveller' });
op('PUT', '/account/me', 'Change my profile', { auth: 'traveller', body: { name: 'Hannah Clarke', email: G, phone: '+44 7700 900123' } });
op('PUT', '/account/password', 'Change my password', { auth: 'traveller', body: { current_password: 'old-password', new_password: 'new-password' } });
op('GET', '/account/bookings', 'My bookings', { auth: 'traveller', desc: 'Upcoming trips first (soonest first), then past trips.' });
op('GET', '/account/messages', 'Messages about my bookings', { auth: 'traveller' });
op('GET', '/account/latest', 'Newest message (unread dot)', { auth: 'traveller' });
op('GET', '/account/conversation', 'My chat with AUC Tours', { auth: 'traveller' });
op('POST', '/account/conversation', 'Send a chat message', { auth: 'traveller', body: { message: 'What time is pick-up?', topic: 'Question about a trip' }, ok: 201 });
op('GET', '/account/privacy', 'My privacy choices', { auth: 'traveller' });
op('GET', '/account/export', 'A copy of my data', { auth: 'traveller' });
op('POST', '/account/health/withdraw', 'Withdraw health consent', { auth: 'traveller' });
op('POST', '/account/delete', 'Delete my account', { auth: 'traveller', desc: 'Removes the sign-in, profile and health questions. Bookings stay valid.', body: { password: 'your-password' } });

// ---------------------------------------------------------------- Staff sign-in
section('Staff sign-in and my settings');
op('POST', '/staff/login', 'Staff and guide sign in', { desc: 'Work email and password (see the sample logins at the top of this page). Returns a token for 12 hours. On success Swagger fills it in for every staff and guide route, so you do not need to copy it. Sign in again with another login to switch role.', body: { email: LOGINS[0][2], password: LOGINS[0][3] } });
op('POST', '/staff/logout', 'Staff sign out', { auth: 'any' });
op('GET', '/staff/me', 'Who is signed in', { auth: 'any' });
op('GET', '/staff/me/profile', 'My settings', { auth: 'any' });
op('PUT', '/staff/me', 'Change my name, phone, languages', { auth: 'any', body: { full_name: 'Lina Emad', phone: '+20 100 222 3333', languages: 'Arabic, English' } });
op('POST', '/staff/me/password', 'Change my password', { auth: 'any', desc: 'At least 10 characters. My other sessions end; this one stays.', body: { current_password: 'old', new_password: 'new-password-1', confirm_password: 'new-password-1' } });
op('GET', '/staff/me/export', 'A copy of my own staff data', { auth: 'any' });
op('GET', '/staff/badges', 'Counts for the console menu', { auth: 'office' });

// ---------------------------------------------------------------- 1 Design Tours
section('1 Design Tours');
op('GET', '/staff/design', 'Every tour, drafts included', { auth: 'office' });
op('GET', '/staff/design/{code}', 'One tour for editing', { auth: 'office', params: { code: 'wb' } });
const tourBody = { name: 'Fayoum Lakes, 1 night', short_name: 'Fayoum Lakes', tour_type: 'Safari', destination: 'Fayoum', duration_days: 2, price_per_person: 4800, max_capacity: 12, min_travellers: 4 };
op('POST', '/staff/design', 'Create a tour (draft)', { auth: 'md', desc: 'The code is made from the short name. Length 1 to 60 days, price 0 or more, minimum not above group size.', body: tourBody, ok: 201 });
op('PUT', '/staff/design/{code}', 'Save a tour', { auth: 'md', desc: 'The same fields plus `summary`, `pickup_note`, `pickup_time`, `good_to_know`, `itinerary` (day_label, title, detail), `included` and `not_included`. New prices apply to new bookings only.', params: { code: 'fayoum-lakes' }, body: { ...tourBody, summary: 'Lakes, waterfalls and a night under the stars.', itinerary: [{ day_label: 'Day 1', title: 'Wadi El Rayan', detail: 'Waterfalls and lunch.' }], included: ['Transport'], not_included: ['Tips'] } });
op('POST', '/staff/design/{code}/publish', 'Publish or hide a tour', { auth: 'md', desc: 'Publishing needs a summary, an itinerary, a price and where it starts. `{ "published": false }` hides it; existing bookings are not affected.', params: { code: 'fayoum-lakes' }, body: { published: true } });
op('POST', '/staff/design/{code}/retire', 'Retire a tour', { auth: 'md', desc: 'Leaves Explore for good and gets no new departures; trips already booked still run.', params: { code: 'fayoum-lakes' } });
op('POST', '/staff/design/{code}/restore', 'Restore a retired tour as a draft', { auth: 'md', params: { code: 'fayoum-lakes' } });

// ---------------------------------------------------------------- 3 Prepare Trips
section('3 Prepare Trips');
op('GET', '/staff/departures', 'Tour management: every departure', { auth: 'office', desc: 'Guide, seats, minimum check, preparation cost and revenue.' });
op('GET', '/staff/tours', 'Published tours for "Add a departure"', { auth: 'office' });
op('POST', '/staff/departures', 'Add a departure', { auth: 'office', desc: 'One departure per tour per day, starting after today. Seats default to the tour\'s group size and cannot exceed it.', body: { tour_code: 'si', start_date: '2027-02-03', capacity: 8 }, ok: 201 });
op('GET', '/staff/departures/{id}', 'One departure', { auth: 'office', desc: 'Guest list, preparation checklist, guides with their checks, and once running: progress, problems, requests and where to step in. The example is the Siwa Oasis departure of 7 Jan 2027; ids of the others are in GET /staff/departures.', params: { id: SAMPLE_DEP } });
op('GET', '/staff/departures/{id}/guides', 'Guide picker for a departure', { auth: 'office', params: { id: SAMPLE_DEP } });
op('PUT', '/staff/departures/{id}/guide', 'Assign or clear the guide', { auth: 'office', desc: 'The guide must cover the destination, not guide an overlapping trip and not have a day off then. `null` clears it.', params: { id: '<departure id>' }, body: { guide_id: '<guide id>' } });
op('PUT', '/staff/departures/{id}/preparation', 'Save the preparation checklist', { auth: 'office', desc: 'The items sent replace the list. An item is recorded when it has a supplier, a booking reference and a cost.', params: { id: '<departure id>' }, body: { items: [{ item_type: 'Transport', supplier_id: '<supplier id>', booking_reference: 'TR-1031', cost: 9000, status: 'Booked' }] } });
op('POST', '/staff/departures/{id}/pretrip', 'Send pre-trip details now', { auth: 'office', params: { id: '<departure id>' } });

// ---------------------------------------------------------------- 4 Confirm or Cancel Trips
section('4 Confirm or Cancel Trips');
op('POST', '/staff/departures/{id}/run', 'Run a departure below its minimum', { auth: 'md', params: { id: '<departure id>' } });
op('POST', '/staff/departures/{id}/cancel', 'Cancel a departure', { auth: 'md', desc: 'Writes the cancellation message to every confirmed guest with the reason and choice deadline. reason_code: Weather or safety warning, Too few guests, Guide unavailable, Other. offer: any, next, none. deadline (optional): YYYY-MM-DDTHH:MM.', params: { id: '<departure id>' }, body: { reason_code: 'Weather or safety warning', reason: 'a sandstorm warning is in place', offer: 'any' } });
op('POST', '/staff/departures/{id}/move', 'Move a whole departure to another date', { auth: 'md', desc: 'Every confirmed booking moves with it, money unchanged. Give `trip_id` of an existing departure or a `start_date`.', params: { id: '<departure id>' }, body: { reason_code: 'Guide unavailable', reason: 'our guide is unwell', start_date: '2027-02-10' } });
op('POST', '/staff/departures/{id}/risk', 'Post an "at risk" notice to guests', { auth: 'md', params: { id: '<departure id>' }, body: { message: 'A weather watch is in place for the weekend.' } });
op('POST', '/staff/departures/{id}/risk/clear', 'Take the notice down', { auth: 'md', params: { id: '<departure id>' } });
op('POST', '/staff/departures/{id}/safety', 'Record the safety status', { auth: 'office', desc: 'status: OK, Watch or Unsafe. A note is needed unless OK.', params: { id: '<departure id>' }, body: { status: 'Watch', note: 'Wind forecast 40 km/h on day 2.' } });
op('GET', '/staff/approvals', 'Approvals: refund exceptions and remedies', { auth: 'office' });
op('POST', '/staff/approvals/{id}', 'Approve or decline', { auth: 'md', desc: '`change: true` changes a decision already made. A refund already paid stays paid.', params: { id: '<approval id>' }, body: { decision: 'Approved', note: 'Goodwill, first trip.' } });
op('POST', '/staff/approvals/{id}/note', 'Add a note after deciding', { auth: 'md', params: { id: '<approval id>' }, body: { note: 'Tell the guest it is a one-off.' }, ok: 201 });

// ---------------------------------------------------------------- 5 Run Trips (guide app)
section('5 Run Trips (guide app)');
op('GET', '/guide/today', 'The guide\'s trip today', { auth: 'guide', desc: 'The running or next trip: guests with pick-up and phone, itinerary stops with what is done, requests, problems, transport and cancelled trips.' });
op('GET', '/guide/trips/{id}', 'One of my trips (read only)', { auth: 'guide', desc: 'The example is Karim Mansour\'s trip of 20 Dec 2026: sign in as Karim to open it. Another guide gets 404.', params: { id: 'd21c0c9f-52da-4c24-a6f4-5aabfa1ffc3e' } });
op('POST', '/guide/milestones', 'Mark a stop done (or undo)', { auth: 'guide', desc: 'Stops are marked in order. The last stop done finishes the trip. `"done": false` undoes.', body: { trip_id: '<trip id>', stop_id: '<stop id from GET /guide/today>', note: 'All guests on board', done: true } });
op('POST', '/guide/problems', 'Report a problem from the road', { auth: 'guide', body: { trip_id: '<trip id>', description: 'Jeep 2 has a flat tyre, 40 minutes delay' }, ok: 201 });
op('GET', '/guide/requests/{ref}', 'A guest request assigned to me', { auth: 'guide', desc: 'Only requests from guests on this guide\'s running trip; the sample data has none open now, so expect 404 unless a trip is running.', params: { ref: 'RQ-7301' } });
op('POST', '/guide/requests/{ref}/reply', 'Reply to a guest request', { auth: 'guide', desc: 'outcome: solved (the guest confirms), open (stays with the guide), office (passed to the office).', params: { ref: 'RQ-7301' }, body: { message: 'We will be at the hotel in 20 minutes.', outcome: 'solved' } });
op('POST', '/staff/departures/{id}/problems/{pid}', 'Mark a guide\'s problem handled', { auth: 'office', params: { id: '<departure id>', pid: '<problem id>' }, body: { resolution: 'Spare jeep sent from Bahariya' } });

// ---------------------------------------------------------------- Service queue
section('Service queue');
op('GET', '/staff/queue', 'Service queue', { auth: 'office', desc: 'Every open request and those closed in the last 30 days, oldest waiting first.' });
op('POST', '/staff/queue', 'Log a WhatsApp, email or call as a request', { auth: 'office', desc: 'channel: App, Website, WhatsApp, Email, Phone, Guide. priority: Low, Normal (default), High, Urgent.', body: { name: 'Sora Tanaka', email: G, channel: 'WhatsApp', topic: 'Change my booking', message: 'Can I change my pick-up hotel?', priority: 'High', booking_reference: 'AT-4182' }, ok: 201 });
op('GET', '/staff/queue/{ref}', 'One request with the whole conversation', { auth: 'office', params: { ref: 'RQ-7301' } });
op('POST', '/staff/queue/{ref}/reply', 'Reply, or add an internal note', { auth: 'office', desc: '`internal: true` adds a note only staff see. `wait: false` keeps the request with us instead of handing the turn to the guest.', params: { ref: 'RQ-7301' }, body: { message: 'Done, your pick-up is changed.', internal: false } });
op('POST', '/staff/queue/{ref}/assign', 'Set the owner', { auth: 'office', desc: 'A staff id, "me", or null.', params: { ref: 'RQ-7301' }, body: { staff_id: 'me' } });
op('POST', '/staff/queue/{ref}/status', 'Close, reopen or change priority', { auth: 'office', params: { ref: 'RQ-7301' }, body: { status: 'Closed', note: 'solved' } });
op('POST', '/staff/queue/{ref}/booking', 'Link a booking to the request', { auth: 'office', desc: 'If the booking is another guest\'s, 409 asks for `confirmed: true`.', params: { ref: 'RQ-7301' }, body: { booking_reference: 'AT-4182' } });
op('POST', '/staff/queue/{ref}/take-over', 'Take a request over from the guide', { auth: 'office', params: { ref: 'RQ-7301' } });
op('POST', '/staff/queue/{ref}/move-to-health', 'Move a request to the health team', { auth: 'office', params: { ref: 'RQ-7301' } });
op('POST', '/staff/queue/{ref}/escalate', 'Send to the managing director for approval', { auth: 'office', desc: 'kind: Exception (refund outside the terms, amount needed) or Recovery (a remedy).', params: { ref: 'RQ-7301' }, body: { kind: 'Exception', amount: 9500, proposal: 'Full refund outside the terms', reason: 'Flight cancelled by the airline, documents attached.' } });
op('GET', '/staff/lookup', 'Look up a caller', { auth: 'office', desc: 'By phone number, booking reference or email.', query: { q: { ex: 'AT-4182', req: true, d: 'Phone, booking reference or email' } } });
op('POST', '/staff/calls', 'Log a phone call', { auth: 'office', desc: 'outcome: Answered, Follow up, Pass on.', body: { outcome: 'Answered', message: 'Asked about what to pack.', name: 'Sora Tanaka', phone: '+81 90 1234 5678', booking_reference: 'AT-4182' }, ok: 201 });
op('GET', '/staff/cover', 'This week\'s planned cover', { auth: 'office' });

// ---------------------------------------------------------------- 7 Report Performance
section('7 Report Performance');
op('GET', '/staff/summary', 'Weekly summary', { auth: 'md', desc: 'Five measures against the targets, trips this week and next with money and profit, scores per tour, and customer service by channel, reason and time of day.', query: { week: { ex: '2026-12-07', d: 'Any date in the week (default: this week)' } } });
op('GET', '/staff/requests', 'Requests behind a summary figure', { auth: 'office', query: { week: { ex: '2026-12-07', req: true, d: 'Any date in the week' }, f: { ex: 'contacts', d: 'contacts, open or reply' }, reason: { d: 'Filter by reason' }, channel: { d: 'Filter by channel' } } });
op('POST', '/staff/summary/cover', 'Plan extra cover for a two-hour slot', { auth: 'md', body: { from_hour: 18, note: 'Lina covers evenings this week.' }, ok: 201 });
op('DELETE', '/staff/summary/cover/{id}', 'Remove planned cover', { auth: 'md', params: { id: '<cover id>' } });
op('GET', '/staff/dashboard', 'Dashboard over a date range', { auth: 'md', query: { from: { ex: '2026-09-01', d: 'Start date (default: 89 days before `to`)' }, to: { ex: '2026-12-11', d: 'End date (default: today)' }, type: { d: 'Safari or Health' } } });

// ---------------------------------------------------------------- 8 Administer System
section('8 Administer System');
op('PUT', '/staff/settings/{name}', 'Change one rule or target', { auth: 'md', desc: 'The booking rules use the new value straight away.', params: { name: 'hold_minutes' }, body: { value: 15 } });
op('PUT', '/staff/settings', 'Save several rules at once', { auth: 'md', desc: 'All or nothing.', body: { values: { hold_minutes: 15, reply_minutes: 60 } } });
op('GET', '/staff/admin/staff', 'Staff and roles', { auth: 'md' });
op('POST', '/staff/admin/staff', 'Add a staff member', { auth: 'md', desc: 'Returns a first password once. Health access needs `health_confirmed: true` (409 otherwise).', body: { full_name: 'New Person', email: 'new.person@auctours.example', role: 'Customer Care', health_access: false }, ok: 201 });
op('PUT', '/staff/admin/staff/{id}', 'Change a staff member or deactivate', { auth: 'md', params: { id: '<staff id>' }, body: { full_name: 'New Person', role: 'Customer Care', health_access: false, is_active: true } });
op('POST', '/staff/admin/staff/{id}/password', 'Make a new password for someone', { auth: 'md', params: { id: '<staff id>' } });
op('GET', '/staff/admin/guides', 'Guides, destinations and days off', { auth: 'md' });
op('PUT', '/staff/admin/guides/{id}', 'Set a guide\'s destinations and languages', { auth: 'md', params: { id: '<guide id>' }, body: { destination_ids: ['<destination id>'], languages: 'Arabic, English, German' } });
op('POST', '/staff/admin/guides/{id}/days-off', 'Add days off', { auth: 'md', params: { id: '<guide id>' }, body: { from_date: '2027-01-10', to_date: '2027-01-12', note: 'Family visit' }, ok: 201 });
op('DELETE', '/staff/admin/guides/{id}/days-off/{doid}', 'Remove days off', { auth: 'md', params: { id: '<guide id>', doid: '<day-off id>' } });
op('GET', '/staff/admin/suppliers', 'Suppliers', { auth: 'md' });
op('POST', '/staff/admin/suppliers', 'Add a supplier', { auth: 'md', body: { name: 'Siwa Desert Jeeps', supplier_type: 'Transport', destination_id: '<destination id>', phone: '+20 100 000 0000', email: 'bookings@example.com' }, ok: 201 });
op('PUT', '/staff/admin/suppliers/{id}', 'Change or deactivate a supplier', { auth: 'md', params: { id: '<supplier id>' }, body: { name: 'Siwa Desert Jeeps', supplier_type: 'Transport', destination_id: '<destination id>', is_active: true } });
op('GET', '/staff/admin/templates', 'Message templates', { auth: 'md' });
op('PUT', '/staff/admin/templates/{code}', 'Change a message template', { auth: 'md', desc: 'The words in braces are filled in per guest and must stay.', params: { code: 'conf' }, body: { name: 'Booking confirmation', body: "Hi {name}, your booking for {tour} on {date} is confirmed. Your reference is {ref}. Your guide's name and pick-up details arrive the day before." } });

// ---------------------------------------------------------------- build
const AUTH = {
  traveller: { sec: [{ travellerAuth: [] }], note: 'Signed-in traveller (POST /account/login).' },
  any: { sec: [{ staffAuth: [] }], note: 'Any signed-in staff member or guide.' },
  office: { sec: [{ staffAuth: [] }], note: 'Managing Director or Customer Care.' },
  md: { sec: [{ staffAuth: [] }], note: 'Managing Director only.' },
  guide: { sec: [{ staffAuth: [] }], note: 'Guide only.' },
  health: { sec: [{ staffAuth: [] }], note: 'Staff with health access only.' },
  optional: { sec: [{}, { staffAuth: [] }], note: 'Public; signed-in staff see more.' },
};
const ERR = { description: 'Refused, with the reason', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } };
const OK = { description: 'Success', content: { 'application/json': { schema: { type: 'object' } } } };
const val = (v) => Array.isArray(v) ? { type: 'array', items: v.length ? val(v[0]) : {} }
  : v === null ? { nullable: true } : typeof v === 'object' ? { type: 'object', properties: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, val(x)])) }
  : { type: typeof v === 'number' ? (Number.isInteger(v) ? 'integer' : 'number') : typeof v };

const paths = {};
for (const o of ops) {
  const a = o.auth ? AUTH[o.auth] : null;
  const params = [
    ...Object.entries(o.params || {}).map(([name, ex]) => ({ name, in: 'path', required: true, schema: { type: 'string' }, example: ex })),
    ...Object.entries(o.query || {}).map(([name, q]) => ({ name, in: 'query', required: !!q.req, description: q.d, schema: { type: 'string' }, ...(q.ex ? { example: q.ex } : {}) })),
  ];
  const codes = { [o.ok || 200]: OK, 400: ERR, ...(a && o.auth !== 'optional' ? { 401: ERR, 403: ERR } : {}), 404: ERR, 409: ERR };
  if (o.path.endsWith('/pay')) codes[402] = ERR;
  const x = {
    tags: [o.tag], summary: o.summary, operationId: (o.method.toLowerCase() + o.path).replace(/[{}]/g, '').replace(/[^a-zA-Z0-9]+(.)?/g, (_, c) => c ? c.toUpperCase() : ''),
    description: [a && `**Who:** ${a.note}`, o.desc].filter(Boolean).join('\n\n') || undefined,
    ...(params.length ? { parameters: params } : {}),
    ...(o.body ? { requestBody: { required: true, content: { 'application/json': { schema: val(o.body), example: o.body } } } } : {}),
    responses: codes,
    security: a ? a.sec : [],
  };
  (paths[o.path] ||= {})[o.method.toLowerCase()] = x;
}

const spec = {
  openapi: '3.0.3',
  info: {
    title: 'AUC Tours API',
    version: '1.0.0',
    description: [
      'The back end of the AUC Tours app. Every request reads and writes the live database (Supabase Postgres); all replies are JSON.',
      '**How to try it:** open a route, change the example if you like, and press **Execute**. Public routes (tours, bookings, requests) need nothing else. Calls run against the live sample data, so a booking or reply you send stays in the app.',
      '**Staff and guide routes:** run `POST /staff/login` under *Staff sign-in and my settings*. It is filled in with the managing director\'s login, so pressing **Execute** is enough. Swagger keeps the token and sends it with every later call. To test another role, sign in again with one of these sample logins (not real people):',
      '| Name | Role | Email | Password |\n|---|---|---|---|\n' + LOGINS.map((l) => `| ${l.join(' | ')} |`).join('\n'),
      'Each route says which roles may call it; other roles get 403. **Traveller routes:** create an account with `POST /account` (or sign in with `POST /account/login`); the traveller token is kept the same way. You can also paste a token with **Authorize**.',
      'Payments are simulated: card 4000 0000 0000 0002 declines, any other valid card number is accepted. No money moves.',
      'Front end: [traveller app](/) · [staff console](/staff.html) · [guide app](/guide.html)',
    ].join('\n\n'),
  },
  servers: [{ url: '/api', description: 'This site' }],
  tags: [...new Set(ops.map((o) => o.tag))].map((name) => ({ name })),
  paths,
  components: {
    securitySchemes: {
      staffAuth: { type: 'http', scheme: 'bearer', description: 'Token from POST /staff/login (staff and guides). Filled in automatically after a successful sign-in.' },
      travellerAuth: { type: 'http', scheme: 'bearer', description: 'Token from POST /account/login or POST /account. Filled in automatically after a successful sign-in.' },
    },
    schemas: { Error: { type: 'object', properties: { error: { type: 'string', example: 'Sign in as staff first' } } } },
  },
};

export { spec, ops };
if (process.argv[1] && process.argv[1].endsWith('openapi.mjs')) {
  writeFileSync(new URL('../public/openapi.json', import.meta.url), JSON.stringify(spec, null, 2) + '\n');
  console.log(`public/openapi.json: ${ops.length} operations`);
}
