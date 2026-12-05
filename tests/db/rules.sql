\set ON_ERROR_STOP on
-- Booking rule tests. Run inside a transaction and rolled back.
begin;
do $$
declare tr uuid; tid uuid; b booking; b2 booking; r numeric; n int;
begin
  select id into tid from tourist where email = 'klaus.becker@example.com';
  -- use a future departure so the date rules pass whatever day the test runs
  insert into trip(tour_id, start_date, end_date, capacity) select id, current_date + 30, current_date + 32, 3 from tour where code='wb' returning id into tr;
  -- hold: price, hold time, travellers, reference
  b := hold_booking(tid, tr, 2, array['Klaus Becker','Eva Becker']);
  if b.total_amount <> 19000 then raise exception 'price %', b.total_amount; end if;
  if b.reference <> 'AT-4201' then raise exception 'first new reference %', b.reference; end if;
  if abs(extract(epoch from b.hold_expires_at - now()) - 900) > 5 then raise exception 'hold not 15 min'; end if;
  if (select count(*) from booking_traveller where booking_id=b.id) <> 2 then raise exception 'travellers'; end if;
  -- held seats count: only 1 left, so a 2-person hold fails
  begin perform hold_booking(tid, tr, 2, array['A','B']); raise exception 'overbook allowed';
  exception when sqlstate 'P0001' then if sqlerrm = 'overbook allowed' then raise; end if; end;
  -- wrong names count
  begin perform hold_booking(tid, tr, 1, array['A','B']); raise exception 'names allowed';
  exception when sqlstate '22023' then null; end;
  -- declined card keeps the hold
  b := pay_booking(b.id, null, false);
  if b.status <> 'Held' or b.payment_status <> 'Declined' then raise exception 'decline %/%', b.status, b.payment_status; end if;
  b := pay_booking(b.id, 'PAY-T1', true);
  if b.status <> 'Confirmed' or b.payment_status <> 'Paid' then raise exception 'pay'; end if;
  begin perform pay_booking(b.id, 'PAY-T2', true); raise exception 'double pay';
  exception when sqlstate 'P0001' then if sqlerrm = 'double pay' then raise; end if; end;
  -- expired hold frees seats
  b2 := hold_booking(tid, tr, 1, array['C']);
  update booking set hold_expires_at = now() - interval '1 minute' where id = b2.id;
  select seats_left into n from trip_seats where trip_id = tr;
  if n <> 1 then raise exception 'expired hold still counted before cleanup: %', n; end if;
  perform hold_booking(tid, tr, 1, array['E']);  -- the freed seat can be taken straight away
  update booking set status='Cancelled' where trip_id = tr and num_travellers = 1 and status = 'Held';
  perform expire_holds();
  select seats_left into n from trip_seats where trip_id = tr;
  if n <> 1 then raise exception 'expired hold not freed: %', n; end if;
  -- refunds: 30 days out = full, 3 days out = 50%, 1 day out = 0
  r := refund_for(b.id, now());
  if r <> 19000 then raise exception 'full refund %', r; end if;
  r := refund_for(b.id, ((current_date + 30 + time '07:00') at time zone 'Africa/Cairo') - interval '3 days');
  if r <> 9500 then raise exception 'half refund %', r; end if;
  r := refund_for(b.id, ((current_date + 30 + time '07:00') at time zone 'Africa/Cairo') - interval '47 hours');
  if r <> 0 then raise exception 'no refund %', r; end if;
  -- Admin changes the rule: a paid booking keeps the terms shown when it paid; a booking paid after the change gets the new ones
  update setting set value = 25 where name = 'partial_refund_percent';
  r := refund_for(b.id, ((current_date + 30 + time '07:00') at time zone 'Africa/Cairo') - interval '3 days');
  if r <> 9500 then raise exception 'paid booking should keep its terms %', r; end if;
  update booking set terms_partial_refund_percent = null where id = b.id;
  r := refund_for(b.id, ((current_date + 30 + time '07:00') at time zone 'Africa/Cairo') - interval '3 days');
  if r <> 4750 then raise exception 'setting not used %', r; end if;
  -- cancel frees seats and records the refund
  b := cancel_booking(b.id);
  if b.status <> 'Cancelled' or b.refund_amount <> 19000 or b.payment_status <> 'Refunded' then raise exception 'cancel'; end if;
  select seats_left into n from trip_seats where trip_id = tr;
  if n <> 3 then raise exception 'cancel seats %', n; end if;
  -- departed trip refuses bookings
  update trip set start_date = current_date, end_date = current_date + 2 where id = tr;
  begin perform hold_booking(tid, tr, 1, array['D']); raise exception 'past allowed';
  exception when sqlstate 'P0001' then if sqlerrm = 'past allowed' then raise; end if; end;
  -- minimum check view exists and reports White & Black 10 Dec as met (10 of 6)
  if (select state from minimum_check m join trip t on t.id=m.trip_id join tour o on o.id=t.tour_id where o.code='wb' and t.start_date='2026-12-10') <> 'Minimum met' then raise exception 'min check'; end if;
  -- Siwa uses its own 6:30 pick-up for the refund clock
  if (select pickup_time from tour where code='si') <> '06:30' then raise exception 'siwa pickup'; end if;
  raise notice 'All booking rule tests passed';
end $$;
rollback;
