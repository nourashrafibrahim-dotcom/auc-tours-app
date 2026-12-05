-- Click-through fixture: a White & Black trip that started yesterday, led by Karim, with one paid guest.
insert into trip(tour_id, guide_id, start_date, end_date, capacity, status)
  values ((select id from tour where code = 'wb'), (select id from staff where email = 'karim.mansour@auctours.example'),
          (now() at time zone 'Africa/Cairo')::date - 1, (now() at time zone 'Africa/Cairo')::date + 1, 14, 'Confirmed');
insert into tourist(full_name, email, phone) values ('Road Guest', 'road.guest@example.com', '+20 100 555 0199') on conflict (email) do nothing;
insert into booking(tourist_id, trip_id, num_travellers, total_amount, status, payment_status, payment_reference, pickup_location)
  values ((select id from tourist where email = 'road.guest@example.com'), (select id from trip where start_date = (now() at time zone 'Africa/Cairo')::date - 1 and tour_id = (select id from tour where code = 'wb')),
          2, 19000, 'Confirmed', 'Paid', 'PAY-ROAD', 'Hotel Nile, Garden City');
insert into booking_traveller(booking_id, full_name, is_lead) select id, 'Road Guest', true from booking where payment_reference = 'PAY-ROAD';
insert into booking_traveller(booking_id, full_name) select id, 'Sam Guest' from booking where payment_reference = 'PAY-ROAD';
select prep_defaults(id) from trip where start_date = (now() at time zone 'Africa/Cairo')::date - 1 and tour_id = (select id from tour where code = 'wb');
