-- Requests: references, history, escalation and auto-close.
do $$
declare r record; n int;
begin
  if (select count(*) from request where reference like 'RQ-%') <> 2 then raise exception 'seed requests need references'; end if;
  if (select count(*) from request_update) <> 3 then raise exception 'sample history rows'; end if;
  -- A new request gets the next reference and its update refreshes last_update_at.
  insert into request(contact_name, contact_email, type, channel, subject) values ('Test Guest', 'rq.test@example.com', 'Trip Request', 'App', 'Change my date')
    returning * into r;
  if r.reference <> 'RQ-7303' then raise exception 'reference %', r.reference; end if;
  insert into request_update(request_id, from_guest, body, created_at) values (r.id, true, 'Can I move to 17 Dec?', now() + interval '1 minute');
  if (select last_update_at from request where id = r.id) <= r.created_at then raise exception 'last_update_at not touched'; end if;
  -- No reply within escalate_minutes: Escalated.
  update request set created_at = now() - interval '20 minutes' where id = r.id;
  perform escalate_requests();
  if (select status from request where id = r.id) <> 'Escalated' then raise exception 'not escalated'; end if;
  -- Guest silent for longer than auto_close_days after our reply: Closed.
  update request set waiting_on = 'Guest', status = 'In Progress', first_response_at = now(), last_update_at = now() - interval '8 days' where id = r.id;
  perform escalate_requests();
  if (select status from request where id = r.id) <> 'Closed' then raise exception 'not auto-closed'; end if;
  delete from request where id = r.id;
  perform setval('request_ref_seq', 7303, false);
  raise notice 'Request checks passed';
end $$;
