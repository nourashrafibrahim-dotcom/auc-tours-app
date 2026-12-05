-- Feedback: one score per confirmed booking after the trip starts; a low score opens a recovery request.
do $$
declare r record; n int;
begin
  if (select count(*) from feedback) <> 3 then raise exception 'sample feedback'; end if;
  if (select count(*) from public_review where replied_at is not null) <> 1 then raise exception 'sample reviews'; end if;
  -- Future trip cannot be scored yet.
  begin perform record_feedback('AT-4182', 'hannah.clarke@example.com', 5, null); raise exception 'scored a future trip';
  exception when others then if sqlerrm not like 'You can score%' then raise; end if; end;
  -- Score an old booking twice: second refused. Low score opens a Recovery request for the office.
  update trip set start_date = current_date - 3, end_date = current_date - 1 where id = (select trip_id from booking where reference = 'AT-4120');
  select * into r from record_feedback('AT-4120', 'klaus.becker@example.com', 2, 'Pick-up was 40 minutes late');
  if not r.low or r.request_reference is null then raise exception 'low score did not open a request'; end if;
  select count(*) into n from request where feedback_id = (select id from feedback where booking_id = (select id from booking where reference = 'AT-4120')) and type = 'Recovery' and priority = 'High';
  if n <> 1 then raise exception 'recovery request %', n; end if;
  begin perform record_feedback('AT-4120', 'klaus.becker@example.com', 4, null); raise exception 'scored twice';
  exception when others then if sqlerrm not like '%already scored%' then raise; end if; end;
  delete from request where reference = r.request_reference; delete from feedback where booking_id = (select id from booking where reference = 'AT-4120');
  update trip set start_date = '2026-12-14', end_date = '2026-12-27' where id = (select trip_id from booking where reference = 'AT-4120');
  perform setval('request_ref_seq', 7303, false);
  raise notice 'Feedback checks passed';
end $$;
