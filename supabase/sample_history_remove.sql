-- Removes the sample history added by sample_history.sql (guests with @example.net emails and their departures).
-- The trip costs added to the two earlier sample departures (Safaga 9 Nov, White & Black 26 Nov) stay.
begin;
create temp table sh_trips on commit drop as
  select t.id from trip t where t.start_date < '2026-12-07' and exists (select 1 from booking b where b.trip_id = t.id and b.payment_reference like 'PAY-SAMPLE-%')
    and not exists (select 1 from booking b where b.trip_id = t.id and b.payment_reference not like 'PAY-SAMPLE-%');
create temp table sh_req on commit drop as select id from request where contact_email like '%@example.net' or trip_id in (select id from sh_trips);
delete from request_update where request_id in (select id from sh_req);
delete from request where id in (select id from sh_req);
delete from public_review where feedback_id in (select f.id from feedback f join booking b on b.id = f.booking_id where b.payment_reference like 'PAY-SAMPLE-%');
delete from feedback where booking_id in (select id from booking where payment_reference like 'PAY-SAMPLE-%');
delete from guest_message where booking_id in (select id from booking where payment_reference like 'PAY-SAMPLE-%');
delete from booking_traveller where booking_id in (select id from booking where payment_reference like 'PAY-SAMPLE-%');
delete from booking where payment_reference like 'PAY-SAMPLE-%';
delete from trip_milestone where trip_id in (select id from sh_trips);
delete from trip_preparation where trip_id in (select id from sh_trips);
delete from trip where id in (select id from sh_trips);
delete from tourist t where t.email like '%@example.net' and not exists (select 1 from booking b where b.tourist_id = t.id);
commit;
