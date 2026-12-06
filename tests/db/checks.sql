-- Run after the migrations and seed. Each check raises an error if it fails.
\set ON_ERROR_STOP on
do $$
declare n int; v record;
begin
  -- Seats left match the prototype tour pages.
  for v in select * from (values ('wb','2026-12-10',4,4),('wb','2026-12-13',9,2),('wb','2026-12-17',0,4),('wb','2026-12-20',12,1),
                                 ('si','2026-12-13',4,3),('si','2026-12-20',6,2),('si','2027-01-07',0,3),('si','2027-01-10',10,0),
                                 ('he','2026-12-14',5,2),('he','2026-12-28',6,1),('he','2027-01-11',0,3),('he','2027-01-25',8,0))
           as x(code,d,left_,bks) loop
    select s.seats_left, s.live_bookings into n, v.bks from trip_seats s join trip t on t.id=s.trip_id join tour o on o.id=t.tour_id
     where o.code=v.code and t.start_date=v.d::date;
    if n <> v.left_ then raise exception 'seats % %: got %, want %', v.code, v.d, n, v.left_; end if;
  end loop;
  -- White & Black 10 Dec: 10 guests on 4 bookings.
  select count(*) into n from booking_traveller bt join booking b on b.id=bt.booking_id join trip t on t.id=b.trip_id join tour o on o.id=t.tour_id
   where o.code='wb' and t.start_date='2026-12-10';
  if n <> 10 then raise exception 'wb 10 Dec guest list: %', n; end if;
  -- Overbooking is refused.
  begin
    insert into booking(reference,tourist_id,trip_id,num_travellers,total_amount)
    select 'AT-TEST', (select id from tourist where email='klaus.becker@example.com'), t.id, 1, 9500 from trip t join tour o on o.id=t.tour_id where o.code='wb' and t.start_date='2026-12-17';
    raise exception 'overbooking was allowed';
  exception when sqlstate 'P0001' then
    if sqlerrm = 'overbooking was allowed' then raise; end if;
  end;
  -- Cancelling frees the seats (rolled back afterwards).
  update booking set status='Cancelled' where reference='AT-4182';
  select seats_left into n from trip_seats s join trip t on t.id=s.trip_id join tour o on o.id=t.tour_id where o.code='wb' and t.start_date='2026-12-10';
  if n <> 6 then raise exception 'cancel did not free seats: %', n; end if;
  update booking set status='Confirmed' where reference='AT-4182';
  -- New booking references start at AT-4201.
  if (select last_value from booking_ref_seq) <> 4201 then raise exception 'ref sequence moved'; end if;
  -- Minimums, settings, templates, approvals.
  if (select string_agg(code||min_travellers, ',' order by code) from tour) <> 'he3,si4,wb6' then raise exception 'minimums'; end if;
  if (select count(*) from setting) <> 16 then raise exception 'settings'; end if;
  if (select count(*) from message_template) <> 16 then raise exception 'templates (7 sample + gcanc + trefund + survey + survey2 + xrefund + risk + cancr + tmove + qsorry)'; end if;
  if (select count(*) from request where approval_status='Waiting') <> 2 then raise exception 'approvals'; end if;
  -- Every table has row level security on.
  select count(*) into n from pg_tables where schemaname=current_schema() and not rowsecurity;
  if n > 0 then raise exception '% tables without RLS', n; end if;
  raise notice 'All database checks passed';
end $$;
