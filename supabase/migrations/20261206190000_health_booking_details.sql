-- Traveller and guide UX pass: a health-trip guest can share medical details for the doctor while booking or from
-- My trip. They are stored as a health question (same consent, same HEALTH_KEY encryption, health team only) with
-- their own topic, so the health team can tell them apart from questions.
alter table health_question drop constraint if exists health_question_topic_check;
alter table health_question add constraint health_question_topic_check check (topic in (
  'Is this program right for my condition?', 'Changing a treatment session', 'Medication and travel', 'Something else',
  'Medical details for my booking'));

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on health_question to service_role;
    grant execute on all functions in schema public to service_role;
  end if;
end $$;
