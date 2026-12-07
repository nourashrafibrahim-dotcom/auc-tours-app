#!/usr/bin/env python3
"""Sample history for the last two months (8 Oct to 6 Dec 2026): finished departures with bookings, trip costs,
milestones, scores, public reviews and guest requests, so the dashboard, weekly summary, reviews and queue have
something to show. Every sample guest uses an @example.net email, so the history can be removed again in one step.
Usage: python3 scripts/gen_history.py > supabase/sample_history.sql   (deterministic: same output every run)"""
import random, math, datetime as dt

R = random.Random(20261207)
D = dt.date
TZ = '+02'
def ts(d, h, m=0): return f"('{d.isoformat()} {h:02d}:{m:02d}'::timestamp at time zone 'Africa/Cairo')"
def q(s): return "'" + str(s).replace("'", "''") + "'"
def at(d, minutes): t = dt.datetime(d.year, d.month, d.day) + dt.timedelta(minutes=minutes); return f"('{t.isoformat(sep=' ', timespec='minutes')}'::timestamp at time zone 'Africa/Cairo')"

FIRST = ['Anna', 'Ben', 'Chloe', 'Daniel', 'Elena', 'Felix', 'Grace', 'Hugo', 'Isla', 'Jonas', 'Kate', 'Lucas', 'Mia', 'Noah', 'Olivia', 'Paul',
         'Rania', 'Sami', 'Tara', 'Youssef', 'Laila', 'Mariam', 'Ahmed', 'Nadia', 'Pierre', 'Sofia', 'Marco', 'Yuki', 'Ken', 'Ingrid', 'Lars', 'Amira',
         'Omar', 'Hana', 'Clara', 'Leon', 'Eva', 'Tom', 'Julia', 'Max', 'Nora', 'Adam', 'Lea', 'Karl', 'Rosa', 'Ivan', 'Zara', 'Emil', 'Alice', 'Diego']
LAST = ['Schmidt', 'Rossi', 'Dubois', 'Smith', 'Jensen', 'Novak', 'Haddad', 'Fischer', 'Moreau', 'Tanaka', 'Silva', 'Brown', 'Wagner', 'Larsen', 'Mansour',
        'Hassan', 'Ricci', 'Lambert', 'Kowalski', 'Ito', 'Garcia', 'Weber', 'Nilsson', 'Farouk', 'Khalil', 'Meyer', 'Costa', 'Hughes', 'Sato', 'Becker']
PLACES = [('Germany', 'Munich'), ('Italy', 'Milan'), ('France', 'Lyon'), ('United Kingdom', 'London'), ('Denmark', 'Copenhagen'), ('Egypt', 'Cairo'),
          ('Egypt', 'Alexandria'), ('Japan', 'Osaka'), ('Spain', 'Madrid'), ('Netherlands', 'Utrecht'), ('Sweden', 'Malmo'), ('United States', 'Boston')]
PICKUP = {'wb': ['Hotel Nile, Garden City', 'Marriott Zamalek', 'Kempinski Nile Hotel', 'Steigenberger Tahrir', 'Fairmont Heliopolis'],
          'si': ['Marriott Zamalek', 'Le Meridien Pyramids', 'Steigenberger Tahrir', 'Hotel Nile, Garden City'],
          'he': ['Hurghada airport', 'Hurghada airport', 'Safaga beach hotel lobby']}
TOUR = {'wb': dict(price=9500, cap=14, days=3), 'si': dict(price=15900, cap=10, days=5), 'he': dict(price=42000, cap=8, days=14)}
GUIDE = {'wb': 'karim.mansour@auctours.example', 'si': 'omar.saeed@auctours.example', 'he': 'mona.adel@auctours.example'}

# Departures: White & Black every Thursday and Sunday (Karim), Siwa every two weeks (Omar), Safaga 14 days (Mona).
# Left out: dates that already have a departure in the database (wb 26 Nov, he 9 Nov) and any that would end after 6 Dec.
END = D(2026, 12, 6)
trips = []
d = D(2026, 10, 8)
while d <= END:
    if d.weekday() in (3, 6) and d != D(2026, 11, 26) and d + dt.timedelta(days=2) <= END and d not in (D(2026, 11, 29),): trips.append(('wb', d))
    d += dt.timedelta(days=1)
trips += [('si', D(2026, 10, 10)), ('si', D(2026, 10, 24)), ('si', D(2026, 11, 7)), ('si', D(2026, 11, 21)), ('si', D(2026, 11, 30))]
trips += [('he', D(2026, 10, 12)), ('he', D(2026, 10, 26)), ('he', D(2026, 11, 23))]
trips.sort(key=lambda x: x[1])
CANCELLED = {('wb', D(2026, 10, 18)): ('Too few guests', 'Only 3 travellers booked by the cut-off date'),
             ('si', D(2026, 11, 7)): ('Weather or safety warning', 'Sandstorm warning for the Siwa road')}

out = ["-- SAMPLE HISTORY (8 Oct to 6 Dec 2026), made by scripts/gen_history.py. Invented guests, all with @example.net emails.",
       "-- To remove it again: delete the @example.net guests' data (see sample_history_remove.sql).",
       "begin;",
       "create temp table sh_trip(k text primary key, id uuid) on commit drop;",
       "create temp table sh_bk(k text primary key, id uuid) on commit drop;"]
used = set()
def person():
    while True:
        f, l = R.choice(FIRST), R.choice(LAST)
        if (f, l) not in used: used.add((f, l)); return f, l

def fill_target(code, d):
    # Fuller in November than October (the season picks up), Health trips smaller groups.
    base = {'wb': .62, 'si': .58, 'he': .55}[code] + (.12 if d.month >= 11 else 0)
    return min(.98, max(.25, R.gauss(base, .14)))

bookings = []  # (key, code, trip_key, start, n, status, created, lead name, email, cancelled info)
for i, (code, d) in enumerate(trips):
    k = f'{code}-{d.isoformat()}'
    t = TOUR[code]; end = d + dt.timedelta(days=t['days'] - 1)
    canc = CANCELLED.get((code, d))
    status = 'Cancelled' if canc else 'Completed'
    extra = f", reason_code = {q(canc[0])}, cancel_reason = {q(canc[1])}, cancelled_at = {ts(d - dt.timedelta(days=2), 18)}, cancelled_by = (select id from staff where email = 'hassan.omar@auctours.example')" if canc else ''
    out.append(f"with t as (insert into trip(tour_id, guide_id, start_date, end_date, capacity, status, created_at) values ((select id from tour where code = {q(code)}), "
               f"(select id from staff where email = {q(GUIDE[code])}), {q(d)}, {q(end)}, {t['cap']}, 'Open', {ts(d - dt.timedelta(days=60), 10)}) returning id) "
               f"insert into sh_trip select {q(k)}, id from t;")
    seats = 3 if canc and canc[0] == 'Too few guests' else max(1, round(t['cap'] * fill_target(code, d)))
    left = seats
    while left > 0:
        n = min(left, R.choice([1, 2, 2, 2, 3, 4]) if code != 'he' else R.choice([1, 1, 2]))
        left -= n
        f, l = person(); email = f'{f.lower()}.{l.lower()}@example.net'
        created = d - dt.timedelta(days=R.randint(5, 45))
        guest_cancel = not canc and R.random() < .07
        bookings.append(dict(key=f'{k}-{len(bookings)}', code=code, trip=k, start=d, end=end, n=n, created=created, first=f, last=l, email=email,
                             trip_cancelled=bool(canc), guest_cancel=guest_cancel, pickup=R.choice(PICKUP[code])))

# Guests, bookings (inserted as Held then confirmed, so seat checks and messages run as for any booking), travellers.
for b in bookings:
    t = TOUR[b['code']]; total = b['n'] * t['price']
    country, city = R.choice(PLACES)
    phone = f"+{R.choice(['49', '39', '33', '44', '45', '20', '81', '34'])} {R.randint(100, 999)} {R.randint(100, 999)} {R.randint(1000, 9999)}"
    out.append(f"insert into tourist(full_name, email, phone, country, home_city, created_at) values ({q(b['first'] + ' ' + b['last'])}, {q(b['email'])}, {q(phone)}, {q(country)}, {q(city)}, {ts(b['created'], 9)}) on conflict (email) do nothing;")
    out.append(f"with b as (insert into booking(tourist_id, trip_id, num_travellers, total_amount, status, payment_status, payment_reference, pickup_location, created_at, "
               f"terms_full_refund_days, terms_partial_refund_hours, terms_partial_refund_percent) values ((select id from tourist where email = {q(b['email'])}), "
               f"(select id from sh_trip where k = {q(b['trip'])}), {b['n']}, {total}, 'Confirmed', 'Paid', {q('PAY-SAMPLE-' + str(bookings.index(b) + 1))}, {q(b['pickup'])}, "
               f"{at(b['created'], R.randint(480, 1320))}, 7, 48, 50) returning id) insert into sh_bk select {q(b['key'])}, id from b;")
    names = [b['first'] + ' ' + b['last']] + [f"{R.choice(FIRST)} {b['last']}" for _ in range(b['n'] - 1)]
    for j, nm in enumerate(names):
        out.append(f"insert into booking_traveller(booking_id, full_name, is_lead) values ((select id from sh_bk where k = {q(b['key'])}), {q(nm)}, {'true' if j == 0 else 'false'});")
    if b['trip_cancelled']:
        out.append(f"update booking set status = 'Cancelled', payment_status = 'Refunded', refund_amount = total_amount, cancelled_at = {ts(b['start'] - dt.timedelta(days=1), 10)} where id = (select id from sh_bk where k = {q(b['key'])});")
    elif b['guest_cancel']:
        days_before = R.choice([12, 9, 3])
        part = days_before < 7
        out.append(f"update booking set status = 'Cancelled', payment_status = {q('Part refunded' if part else 'Refunded')}, refund_amount = {total * (0.5 if part else 1)}, "
                   f"cancelled_at = {ts(b['start'] - dt.timedelta(days=days_before), 15)} where id = (select id from sh_bk where k = {q(b['key'])});")
# Messages the booking triggers wrote get the booking's own date, not today's.
out.append("update guest_message m set created_at = b.created_at + interval '1 minute' from booking b where m.booking_id = b.id and b.id in (select id from sh_bk);")
out.append("update guest_message m set created_at = b.cancelled_at from booking b where m.booking_id = b.id and b.id in (select id from sh_bk) and m.template_code in ('gcanc', 'trefund', 'tcanc');")

# Trips: finished ones Completed with every milestone ticked; trip costs from the preparation checklist.
for code, d in trips:
    k = f'{code}-{d.isoformat()}'
    if (code, d) in CANCELLED:
        out.append(f"update trip set status = 'Cancelled', reason_code = {q(CANCELLED[(code, d)][0])}, cancel_reason = {q(CANCELLED[(code, d)][1])}, cancelled_at = {ts(d - dt.timedelta(days=2), 18)}, "
                   f"cancelled_by = (select id from staff where email = 'hassan.omar@auctours.example') where id = (select id from sh_trip where k = {q(k)});")
        continue
    out.append(f"update trip set status = 'Completed', go_ahead_at = {ts(d - dt.timedelta(days=7), 11)} where id = (select id from sh_trip where k = {q(k)});")
    out.append(f"insert into trip_milestone(trip_id, itinerary_day_id, reported_by, milestone, reported_at, done) select s.id, d.id, t.guide_id, d.title, "
               f"(t.start_date + ((coalesce(nullif(substring(d.day_label from '\\d+'), '')::int, 1) - 1) || ' days')::interval + ((8 + d.sort_order * 2 % 12) || ' hours')::interval) at time zone 'Africa/Cairo', true "
               f"from sh_trip s join trip t on t.id = s.id join tour_itinerary_day d on d.tour_id = t.tour_id where s.k = {q(k)};")
    g = sum(b['n'] for b in bookings if b['trip'] == k and not b['guest_cancel'])
    if code == 'wb':
        lines = [('Transport', 'Bahariya 4x4 partner', f'{math.ceil(g / 4)} jeeps, 3 days', 4200 * math.ceil(g / 4)), ('Accommodation', 'White Desert camp partner', 'Camp, 2 nights', 1300 * g),
                 ('Meals', 'Camp kitchen', 'All meals', 1150 * g), ('Other', None, 'Guide fee', 6000)]
    elif code == 'si':
        lines = [('Transport', 'Siwa road transfer partner', 'Minibus Cairo to Siwa and back', 9500), ('Accommodation', None, 'Eco-lodge, 4 nights', 3400 * g),
                 ('Meals', None, 'Meals', 1600 * g), ('Other', None, 'Guide fee', 9000)]
    else:
        lines = [('Transport', 'Hurghada airport transfers', 'Airport transfers', 1500 * g), ('Hotel', 'Safaga beach hotel', 'Hotel, 13 nights', 17500 * g),
                 ('Clinic', None, 'Sand therapy sessions', 8200 * g), ('Other', None, 'Guide fee', 11000)]
    out.append(f"delete from trip_preparation where trip_id = (select id from sh_trip where k = {q(k)});")
    for it, sup, desc, cost in lines:
        out.append(f"insert into trip_preparation(trip_id, supplier_id, item_type, description, cost, status) values ((select id from sh_trip where k = {q(k)}), "
                   f"{'(select id from supplier where name = ' + q(sup) + ')' if sup else 'null'}, {q(it)}, {q(desc)}, {cost}, 'Confirmed');")

# The two departures already in the database get their costs too (same rates, from their own guest numbers), so profit is known for every month.
for code, d in [('he', '2026-11-09'), ('wb', '2026-11-26')]:
    tid = f"(select t.id from trip t join tour o on o.id = t.tour_id where o.code = {q(code)} and t.start_date = {q(d)})"
    g = f"(select coalesce(sum(num_travellers), 0) from booking where trip_id = {tid} and status = 'Confirmed')"
    lines = ([('Transport', 'Hurghada airport transfers', 'Airport transfers', f'1500 * {g}'), ('Hotel', 'Safaga beach hotel', 'Hotel, 13 nights', f'17500 * {g}'),
              ('Clinic', None, 'Sand therapy sessions', f'8200 * {g}'), ('Other', None, 'Guide fee', '11000')] if code == 'he' else
             [('Transport', 'Bahariya 4x4 partner', 'Jeeps, 3 days', f'4200 * ceil({g} / 4.0)'), ('Accommodation', 'White Desert camp partner', 'Camp, 2 nights', f'1300 * {g}'),
              ('Meals', 'Camp kitchen', 'All meals', f'1150 * {g}'), ('Other', None, 'Guide fee', '6000')])
    out.append(f"delete from trip_preparation where trip_id = {tid} and not exists (select 1 from trip_preparation p where p.trip_id = {tid} and p.cost is not null);")
    for it, sup, desc, cost in lines:
        out.append(f"insert into trip_preparation(trip_id, supplier_id, item_type, description, cost, status) select {tid}, {'(select id from supplier where name = ' + q(sup) + ')' if sup else 'null'}, "
                   f"{q(it)}, {q(desc)}, {cost}, 'Confirmed' where {tid} is not null and not exists (select 1 from trip_preparation p where p.trip_id = {tid} and p.cost is not null);")

# Scores (about 7 in 10 guests who travelled), public reviews for some, answered by Hassan (most within 48 hours).
COMMENTS = {5: ['Unforgettable nights under the stars.', 'Karim made the trip, so much to learn.', 'Perfect organisation from pick-up to drop-off.', 'Worth every pound.', 'The springs and the food were wonderful.'],
            4: ['Great trip, the drive was long.', 'Very good, camp a bit cold at night.', 'Lovely guide, would like more free time.', 'Good value, pick-up was 20 minutes late.'],
            3: ['Fine, but the jeep broke down for an hour.', 'OK, the hotel room was not what we expected.'],
            2: ['Pick-up was very late and nobody told us.', 'The camp toilets were not clean.'], 1: ['Disappointing, the schedule changed without notice.']}
REPLY = {5: 'Thank you so much for travelling with us. We are glad you enjoyed it and hope to see you again.',
         4: 'Thank you for the kind words and the honest feedback. We have passed your note to the team.',
         3: 'Thank you for telling us. We are sorry parts of the trip fell short and are fixing them with our partners.',
         2: 'We are sorry. Our customer care team has contacted you directly to put this right.', 1: 'We are very sorry. Our team has contacted you directly.'}
fb_n = 0
for b in bookings:
    if b['trip_cancelled'] or b['guest_cancel'] or R.random() > .7: continue
    score = R.choices([5, 4, 3, 2, 1], [48, 32, 12, 6, 2])[0]
    fd = b['end'] + dt.timedelta(days=R.randint(1, 3)); fb_n += 1
    cm = R.choice(COMMENTS[score]) if R.random() < .75 else None
    out.append(f"insert into feedback(booking_id, score, comments, review_invite_sent, created_at) values ((select id from sh_bk where k = {q(b['key'])}), {score}, {q(cm) if cm else 'null'}, {'true' if score >= 4 else 'false'}, {at(fd, R.randint(540, 1320))});")
    if score <= 2:
        out.append(f"insert into request(tourist_id, booking_id, trip_id, type, channel, priority, status, subject, assigned_staff_id, feedback_id, created_at, first_response_at, closed_at, contact_name, contact_email, waiting_on) "
                   f"select bk.tourist_id, bk.id, bk.trip_id, 'Recovery', 'App', 'High', 'Closed', {q(f'Low score {score} of 5 after the trip')}, (select id from staff where email = 'lina.emad@auctours.example'), f.id, "
                   f"{at(fd, 1340)}, {at(fd + dt.timedelta(days=1), 560)}, {at(fd + dt.timedelta(days=2), 700)}, {q(b['first'] + ' ' + b['last'])}, {q(b['email'])}, 'Nobody' "
                   f"from booking bk join feedback f on f.booking_id = bk.id where bk.id = (select id from sh_bk where k = {q(b['key'])});")
    if (score >= 4 and R.random() < .45) or score <= 3 and R.random() < .6:
        posted = fd + dt.timedelta(days=R.randint(0, 2))
        late = R.random() < .12
        rh = R.randint(50, 90) if late else R.randint(2, 40)
        out.append(f"insert into public_review(feedback_id, tour_id, author_name, platform, rating, review_text, posted_at, replied_by, reply_text, replied_at) "
                   f"select f.id, (select tour_id from trip where id = bk.trip_id), {q(b['first'] + ' ' + b['last'][0] + '.')}, 'AUC Tours site', {score}, {q(cm or COMMENTS[score][0])}, {at(posted, 1200)}, "
                   f"(select id from staff where email = 'hassan.omar@auctours.example'), {q(REPLY[score])}, {at(posted, 1200)} + interval '{rh} hours' "
                   f"from feedback f join booking bk on bk.id = f.booking_id where bk.id = (select id from sh_bk where k = {q(b['key'])});")

# Guest requests: about 20 a week, by channel and hour like a real desk; most answered within minutes, then closed.
ASK = [('Question about a trip', 'Trip Request', 'Do we need warm clothes for the night in the desert?', 'Yes, nights are cold in winter. A warm jacket and a hat are enough; we bring blankets.'),
       ('Question about a trip', 'Trip Request', 'Is there a vegetarian option on the trip?', 'Yes. We have noted it on your booking and told the kitchen.'),
       ('Question about a trip', 'Trip Request', 'Can I bring my drone?', 'Small drones are fine outside the protected areas. Your guide will say where.'),
       ('Change my booking', 'Trip Request', 'Can we change our pick-up hotel?', 'Done. Your new pick-up is on your booking.'),
       ('Change my booking', 'Trip Request', 'Can I add one more person to my booking?', 'There is a seat left. We have added them; the payment link is in the app.'),
       ('Problem during my trip', 'Complaint', 'Our pick-up has not arrived yet.', 'The driver is 10 minutes away, stuck in traffic. Sorry for the wait.'),
       ('Problem during my trip', 'Complaint', 'The air conditioning in the car is not working.', 'We are sending a replacement car to meet you at the next stop.'),
       ('Complaint', 'Complaint', 'The hotel room was not the one we booked.', 'We are sorry. The hotel has moved you to the right room.'),
       ('Something else', 'Trip Request', 'Do you offer private trips for a group of six?', 'Yes. We have sent you dates and a price by email.'),
       ('Ask for a larger refund', 'Exception', 'I had to cancel for a family emergency. Could you refund more than 50%?', 'The managing director approved a full refund. It is on its way.')]
CH = ['App'] * 45 + ['WhatsApp'] * 20 + ['Email'] * 10 + ['Phone'] * 25
HOURS = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22]
HW = [3, 5, 7, 7, 6, 6, 6, 7, 8, 8, 9, 9, 8, 6, 3]
past = [b for b in bookings if not b['trip_cancelled']]
d = D(2026, 10, 8); nreq = 0
while d <= END:
    for _ in range(R.choice([1, 2, 3, 3, 4])):
        topic, typ, guest, reply = R.choices(ASK, [14, 10, 6, 10, 5, 8, 3, 4, 4, 3])[0]
        ch = R.choice(CH); h = R.choices(HOURS, HW)[0]; mn = R.randint(0, 59); start = h * 60 + mn
        wait = 0 if ch == 'Phone' else max(1, int(R.lognormvariate(2.2, .7)))  # median about 9 minutes
        b = R.choice(past) if R.random() < .7 else None
        name = f"{b['first']} {b['last']}" if b else ' '.join(person())
        mail = b['email'] if b else f"{name.split()[0].lower()}.{name.split()[1].lower()}@example.net"
        closed = start + wait + R.randint(30, 60 * 30)
        appr = typ == 'Exception'
        out.append(f"with r as (insert into request(tourist_id, booking_id, trip_id, type, channel, priority, status, subject, assigned_staff_id, created_at, first_response_at, closed_at, contact_name, contact_email, "
                   f"contact_phone, waiting_on, call_outcome, approval_status, approval_amount, decided_by, decided_at, approval_refund_paid) values ("
                   f"{'(select tourist_id from booking where id = (select id from sh_bk where k = ' + q(b['key']) + '))' if b else 'null'}, {'(select id from sh_bk where k = ' + q(b['key']) + ')' if b else 'null'}, "
                   f"{'(select trip_id from booking where id = (select id from sh_bk where k = ' + q(b['key']) + '))' if b else 'null'}, {q(typ)}, {q(ch)}, {q('High' if typ == 'Complaint' and R.random() < .4 else 'Normal')}, 'Closed', {q(topic)}, "
                   f"(select id from staff where email = 'lina.emad@auctours.example'), {at(d, start)}, {at(d, start + wait)}, {at(d, closed)}, {q(name)}, {q(mail)}, "
                   f"{q('+20 10' + str(R.randint(10000000, 99999999))) if ch in ('Phone', 'WhatsApp') else 'null'}, 'Nobody', {q('Answered') if ch == 'Phone' else 'null'}, "
                   f"{q('Approved') if appr else q('Not needed')}, {('(select total_amount / 2 from booking where id = (select id from sh_bk where k = ' + q(b['key']) + '))') if appr and b else 'null'}, "
                   f"{'(select id from staff where email = ' + q('hassan.omar@auctours.example') + ')' if appr else 'null'}, {at(d, start + wait + 90) if appr else 'null'}, {'true' if appr else 'false'}) returning id) "
                   f"insert into request_update(request_id, staff_id, from_guest, body, created_at) select id, null, true, {q(guest)}, {at(d, start)} from r "
                   f"union all select id, (select id from staff where email = 'lina.emad@auctours.example'), false, {q(reply)}, {at(d, start + wait)} from r;")
        nreq += 1
    d += dt.timedelta(days=1)
# The request touch trigger already set last_update_at from each update's time.
out.append("commit;")
out.append(f"-- {len(trips)} departures ({len(CANCELLED)} cancelled), {len(bookings)} bookings, {fb_n} scores, {nreq} guest requests.")
print('\n'.join(out))
