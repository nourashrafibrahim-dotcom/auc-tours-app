-- Guest message tests. Run after the seed. Everything is rolled back.
begin;
do $$
declare tid uuid; tr uuid; b booking; n int; txt text;
begin
  -- every sample confirmed booking has its confirmation
  if exists (select 1 from booking x where x.status = 'Confirmed'
             and not exists (select 1 from guest_message g where g.booking_id = x.id and g.template_code = 'conf'))
    then raise exception 'sample confirmation missing'; end if;
  select g.body into txt from guest_message g join booking x on x.id = g.booking_id where x.reference = 'AT-4182' and g.template_code = 'conf';
  if txt not like 'Hi Hannah, your booking for White & Black Desert on Thursday 10 December is confirmed. Your reference is AT-4182.%' then raise exception 'conf text: %', txt; end if;
  if txt like '%{%' then raise exception 'unfilled field: %', txt; end if;
  -- paying creates exactly one confirmation; a held booking has none
  insert into tourist(full_name, email) values ('Msg Test', 'msg.test@example.com') returning id into tid;
  select t.id into tr from trip t join tour o on o.id = t.tour_id where o.code = 'si' and t.start_date > current_date + 10 order by t.start_date limit 1;
  b := hold_booking(tid, tr, 1, array['Msg Test'], 'Hotel Nile');
  if exists (select 1 from guest_message where booking_id = b.id) then raise exception 'held booking has a message'; end if;
  b := pay_booking(b.id, 'PAY-T', true);
  select count(*) into n from guest_message where booking_id = b.id and template_code = 'conf';
  if n <> 1 then raise exception 'conf count %', n; end if;
  -- pre-trip for a chosen trip: once per booking, with pick-up and guide filled
  n := send_pretrip(tr);
  if n < 1 then raise exception 'pretrip none'; end if;
  if send_pretrip(tr) <> 0 then raise exception 'pretrip sent twice'; end if;
  select g.body into txt from guest_message g where booking_id = b.id and template_code = 'pre';
  if txt not like '%Pick-up: Hotel Nile at 6:30.%' or txt not like '%Your guide is Omar Saeed.%' then raise exception 'pre text: %', txt; end if;
  -- automatic pre-trip only picks trips starting tomorrow
  update trip set start_date = (now() at time zone 'Africa/Cairo')::date + 1 where id = tr;
  delete from guest_message where template_code = 'pre';
  n := send_pretrip();
  if n <> (select count(*) from booking where trip_id = tr and status = 'Confirmed') then raise exception 'tomorrow count %', n; end if;
  -- cancelling sends the cancellation note with the refund
  update trip set start_date = current_date + 40, end_date = current_date + 44 where id = tr;
  b := cancel_booking(b.id);
  select g.body into txt from guest_message g where booking_id = b.id and template_code = 'gcanc';
  if txt is null or txt not like '%Your refund is EGP 15,900.%' then raise exception 'gcanc text: %', txt; end if;
  raise notice 'All guest message tests passed';
end $$;
rollback;
