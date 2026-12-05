\set ON_ERROR_STOP on
-- Prepare and cancel trips. Run inside a transaction and rolled back.
begin;
do $$
declare t record; b booking; nb booking; n int; new_trip uuid;
begin
  -- Standard items on upcoming departures; the prototype's three trips keep their recorded items.
  select count(*) into n from trip_preparation p join trip x on x.id = p.trip_id where x.start_date = '2026-12-13' and x.tour_id = (select id from tour where code = 'wb');
  if n <> 3 then raise exception 'default checklist items: %', n; end if;
  if (select count(*) from trip_preparation p join trip x on x.id = p.trip_id where x.start_date = '2026-12-10' and x.tour_id = (select id from tour where code = 'wb')) <> 3 then raise exception 'prototype checklist kept'; end if;
  -- Cancel White & Black 10 Dec (Hannah + 3 others confirmed): messages sent, choices open.
  select * into t from cancel_trip((select tr.id from trip tr join tour o on o.id = tr.tour_id where o.code = 'wb' and tr.start_date = '2026-12-10'), 'Weather or safety warning', 'a sandstorm warning is in place', (select id from staff where email = 'hassan.omar@auctours.example'));
  if t.status <> 'Cancelled' or t.choice_deadline is null then raise exception 'cancel_trip'; end if;
  if (select count(*) from guest_message m join booking b2 on b2.id = m.booking_id where b2.trip_id = t.id and m.template_code = 'canc') <> 4 then raise exception 'cancellation messages'; end if;
  if (select body from guest_message m where m.booking_id = (select id from booking where reference = 'AT-4182') and m.template_code = 'canc') not like '%sandstorm warning%' then raise exception 'reason in message'; end if;
  -- Hannah moves to 13 Dec: new confirmed booking with her travellers; old one Moved; seats follow.
  select tr.id into new_trip from trip tr join tour o on o.id = tr.tour_id where o.code = 'wb' and tr.start_date = '2026-12-13';
  select * into nb from move_booking('AT-4182', 'hannah.clarke@example.com', new_trip);
  if nb.status <> 'Confirmed' or nb.trip_id <> new_trip or nb.num_travellers <> 2 then raise exception 'move_booking'; end if;
  if (select count(*) from booking_traveller where booking_id = nb.id) <> 2 then raise exception 'travellers not copied'; end if;
  if (select status from booking where reference = 'AT-4182') <> 'Moved' then raise exception 'old booking not Moved'; end if;
  if (select seats_left from trip_seats where trip_id = new_trip) <> 7 then raise exception 'seats after move: %', (select seats_left from trip_seats where trip_id = new_trip); end if;
  -- Another guest takes the refund; a third presses Cancel instead and still gets everything back; the rest are refunded at the deadline.
  select * into b from refund_cancelled_booking((select id from booking where trip_id = t.id and status = 'Confirmed' limit 1));
  if b.refund_amount <> b.total_amount or b.payment_status <> 'Refunded' then raise exception 'refund_cancelled_booking'; end if;
  select * into b from cancel_booking((select id from booking where trip_id = t.id and status = 'Confirmed' limit 1));
  if b.refund_amount <> b.total_amount or b.payment_status <> 'Refunded' then raise exception 'cancel_booking on a cancelled trip must refund in full'; end if;
  -- A booking on a trip that has already run cannot be cancelled by the guest.
  begin
    perform cancel_booking((select id from booking where reference = 'AT-4101'));
    raise exception 'cancel after the trip started was allowed';
  exception when others then
    if sqlerrm not like '%already started%' then raise; end if;
  end;
  update trip set choice_deadline = now() - interval '1 minute' where id = t.id;
  select settle_cancelled_trips() into n;
  if n <> 1 then raise exception 'settle: % refunded', n; end if;
  if (select count(*) from booking where trip_id = t.id and status = 'Confirmed') <> 0 then raise exception 'unsettled bookings'; end if;
  raise notice 'Prepare and cancel checks passed';
end $$;
rollback;
