-- Feedback and public reviews (process 6: scores after the trip, low scores open a recovery case, reviews with the manager's reply).
-- Step 12 for Supabase.

-- The guest's score after the trip. A low score (at or below the low_score setting) opens a Recovery request for the office.
create or replace function record_feedback(p_booking text, p_email text, p_score int, p_comments text)
returns table (score int, low boolean, request_reference text) language plpgsql as $$
declare b record; f record; rq text;
begin
  select bk.id, bk.tourist_id, bk.status, t.start_date, t.end_date, o.short_name, x.full_name, x.email, bk.trip_id
    into b from booking bk join tourist x on x.id = bk.tourist_id join trip t on t.id = bk.trip_id join tour o on o.id = t.tour_id
    where bk.reference = upper(p_booking) and x.email = lower(p_email);
  if b.id is null then raise exception 'No booking with that reference and email' using errcode = 'P0002'; end if;
  if b.status <> 'Confirmed' then raise exception 'Only a confirmed booking can be scored'; end if;
  if b.start_date > (now() at time zone 'Africa/Cairo')::date then raise exception 'You can score the trip once it has started'; end if;
  if p_score < 1 or p_score > 5 then raise exception 'Score must be 1 to 5'; end if;
  if exists (select 1 from feedback where booking_id = b.id) then raise exception 'This trip was already scored'; end if;
  insert into feedback(booking_id, score, comments, review_invite_sent) values (b.id, p_score, nullif(trim(coalesce(p_comments, '')), ''), true) returning * into f;
  if p_score <= setting_value('low_score') then
    insert into request(tourist_id, booking_id, trip_id, contact_name, contact_email, type, channel, priority, subject, feedback_id, waiting_on)
      values (b.tourist_id, b.id, b.trip_id, b.full_name, b.email, 'Recovery', 'App', 'High', 'Low score ' || p_score || ' of 5 after ' || b.short_name, f.id, 'Staff')
      returning reference into rq;
    insert into request_update(request_id, from_guest, body)
      select r.id, true, 'Scored the trip ' || p_score || ' of 5.' || coalesce(' Comment: ' || f.comments, '') from request r where r.reference = rq;
  end if;
  return query select f.score, p_score <= setting_value('low_score')::int, rq;
end $$;

-- Sample past trips, scores and reviews (only where the live database does not have them yet; a fresh database gets them from the seed).
do $$ begin
  if exists (select 1 from booking where reference = 'AT-4182') and not exists (select 1 from booking where reference = 'AT-4101') then
    insert into trip(tour_id,guide_id,start_date,end_date,capacity,status) values ((select id from tour where code='wb'),(select id from staff where email='karim.mansour@auctours.example'),'2026-11-26',date '2026-11-26' + 2,14,'Completed');
    insert into booking(reference,tourist_id,trip_id,num_travellers,total_amount,status,payment_status,payment_reference,created_at) values ('AT-4101',(select id from tourist where email='marco.rossi@example.com'),(select tr.id from trip tr join tour x on x.id=tr.tour_id where x.code='wb' and tr.start_date='2026-11-26'),2,19000,'Confirmed','Paid','PAY-4101',date '2026-11-26' - 20);
    insert into booking_traveller(booking_id,full_name,is_lead) values ((select id from booking where reference='AT-4101'),'Marco Rossi',true);
    insert into booking_traveller(booking_id,full_name) values ((select id from booking where reference='AT-4101'),'Julia Rossi');
    insert into booking(reference,tourist_id,trip_id,num_travellers,total_amount,status,payment_status,payment_reference,created_at) values ('AT-4102',(select id from tourist where email='sora.tanaka@example.com'),(select tr.id from trip tr join tour x on x.id=tr.tour_id where x.code='wb' and tr.start_date='2026-11-26'),1,9500,'Confirmed','Paid','PAY-4102',date '2026-11-26' - 20);
    insert into booking_traveller(booking_id,full_name,is_lead) values ((select id from booking where reference='AT-4102'),'Sora Tanaka',true);
    insert into booking(reference,tourist_id,trip_id,num_travellers,total_amount,status,payment_status,payment_reference,created_at) values ('AT-4104',(select id from tourist where email='ana.lopez@example.com'),(select tr.id from trip tr join tour x on x.id=tr.tour_id where x.code='wb' and tr.start_date='2026-11-26'),1,9500,'Confirmed','Paid','PAY-4104',date '2026-11-26' - 20);
    insert into booking_traveller(booking_id,full_name,is_lead) values ((select id from booking where reference='AT-4104'),'Ana Lopez',true);
    insert into trip(tour_id,guide_id,start_date,end_date,capacity,status) values ((select id from tour where code='he'),(select id from staff where email='mona.adel@auctours.example'),'2026-11-09',date '2026-11-09' + 13,8,'Completed');
    insert into booking(reference,tourist_id,trip_id,num_travellers,total_amount,status,payment_status,payment_reference,created_at) values ('AT-4103',(select id from tourist where email='julie.dubois@example.com'),(select tr.id from trip tr join tour x on x.id=tr.tour_id where x.code='he' and tr.start_date='2026-11-09'),1,42000,'Confirmed','Paid','PAY-4103',date '2026-11-09' - 20);
    insert into booking_traveller(booking_id,full_name,is_lead) values ((select id from booking where reference='AT-4103'),'Julie Dubois',true);
    insert into feedback(booking_id,score,comments,review_invite_sent,created_at) values ((select id from booking where reference='AT-4101'),5,'Everything was on time and the camp dinner under the stars was the highlight.',true,now()-interval '27 hours');
    insert into public_review(feedback_id,tour_id,author_name,platform,rating,review_text,posted_at) select f.id,t.tour_id,x.full_name,'AUC Tours site',5,'Karim knew every rock and star. The camp dinner was the best meal of our holiday.',now()-interval '26 hours' from feedback f join booking b on b.id=f.booking_id join trip t on t.id=b.trip_id join tourist x on x.id=b.tourist_id where b.reference='AT-4101';
    insert into feedback(booking_id,score,comments,review_invite_sent,created_at) values ((select id from booking where reference='AT-4102'),4,'Lovely trip, long drive.',true,now()-interval '31 hours');
    insert into public_review(feedback_id,tour_id,author_name,platform,rating,review_text,posted_at,replied_by,reply_text,replied_at) select f.id,t.tour_id,x.full_name,'AUC Tours site',4,'Beautiful desert and a kind guide. The drive back felt long, bring a pillow.',now()-interval '30 hours',(select id from staff where email='hassan.omar@auctours.example'),'Thank you, Sora. We are adding a stop on the way back so the drive is easier.',now()-interval '10 hours' from feedback f join booking b on b.id=f.booking_id join trip t on t.id=b.trip_id join tourist x on x.id=b.tourist_id where b.reference='AT-4102';
    insert into feedback(booking_id,score,comments,review_invite_sent,created_at) values ((select id from booking where reference='AT-4103'),2,'The hotel was nothing like the photos.',true,now()-interval '41 hours');
    insert into public_review(feedback_id,tour_id,author_name,platform,rating,review_text,posted_at) select f.id,t.tour_id,x.full_name,'AUC Tours site',2,'The sessions were well run but the hotel was tired and the photos online are misleading.',now()-interval '40 hours' from feedback f join booking b on b.id=f.booking_id join trip t on t.id=b.trip_id join tourist x on x.id=b.tourist_id where b.reference='AT-4103';
    update request set feedback_id=(select f.id from feedback f join booking b on b.id=f.booking_id where b.reference='AT-4103'), booking_id=(select id from booking where reference='AT-4103') where subject='Partial refund after a poor trip';
  end if;
end $$;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on all functions in schema public to service_role;
  end if;
end $$;
