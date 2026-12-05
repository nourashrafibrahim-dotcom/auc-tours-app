-- AUC Tours: core schema, migration 1.
-- Source: the team's ER model ("AUC Tours - ER Model", read 4 Dec 2026)
-- plus the five gaps found when checking it against the process maps:
--   E1 tour itinerary days, E2 health team role, E3 guide destinations,
--   E4 message templates, and a destination for each tour.
-- Every later change goes in a new numbered file. Never edit a file once it has run.

create extension if not exists pgcrypto;

-- ---------- Reference data ----------

create table destination (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  created_at  timestamptz not null default now()
);

-- ---------- People ----------

create table tourist (
  id            uuid primary key default gen_random_uuid(),
  auth_user_id  uuid unique,                -- Supabase Auth user, once they sign in
  full_name     text not null,
  email         text not null unique,
  phone         text,
  country       text,
  home_city     text,
  created_at    timestamptz not null default now()
);

create table staff (
  id             uuid primary key default gen_random_uuid(),
  auth_user_id   uuid unique,
  full_name      text not null,
  email          text not null unique,
  phone          text,
  role           text not null check (role in ('Guide','Customer Care','Managing Director','Health Team')),  -- E2
  health_access  boolean not null default false,  -- may read health answers (Map 8 steps 7 and 8)
  languages      text,
  is_active      boolean not null default true,
  created_at     timestamptz not null default now()
);

-- E3: which destinations each guide can lead.
create table guide_destination (
  staff_id        uuid not null references staff(id) on delete cascade,
  destination_id  uuid not null references destination(id) on delete cascade,
  primary key (staff_id, destination_id)
);

-- Guide days off (Admin, Guides section).
create table guide_day_off (
  id         uuid primary key default gen_random_uuid(),
  staff_id   uuid not null references staff(id) on delete cascade,
  from_date  date not null,
  to_date    date not null,
  note       text,
  check (to_date >= from_date)
);

create table supplier (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  supplier_type   text not null check (supplier_type in ('Hotel','Clinic','Camp','Transport','Meals','Accommodation','Other')),
  destination_id  uuid references destination(id),
  phone           text,
  email           text,
  is_active       boolean not null default true
);

-- ---------- Tours (D1) ----------

create table tour (
  id                uuid primary key default gen_random_uuid(),
  code              text not null unique,          -- short key, e.g. 'wb'
  name              text not null,
  short_name        text not null,
  tour_type         text not null check (tour_type in ('Safari','Health')),
  destination_id    uuid not null references destination(id),   -- gap: destination
  summary           text,
  itinerary         text,                          -- ER field, kept as an overview
  duration_days     int  not null check (duration_days > 0),
  price_per_person  numeric(10,2) not null check (price_per_person >= 0),
  max_capacity      int  not null check (max_capacity > 0),
  min_travellers    int  not null check (min_travellers > 0),
  pickup_note       text,
  good_to_know      text,
  is_active         boolean not null default true,
  published_at      timestamptz,                   -- null = draft in Tour design
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (min_travellers <= max_capacity)
);

-- E1: planned itinerary, one row per stop. Trips copy these into milestones.
create table tour_itinerary_day (
  id          uuid primary key default gen_random_uuid(),
  tour_id     uuid not null references tour(id) on delete cascade,
  sort_order  int  not null,
  day_label   text not null,      -- e.g. 'Day 1', 'Days 2 to 4'
  title       text not null,
  detail      text,
  unique (tour_id, sort_order)
);

-- What is and is not included (tour page lists).
create table tour_inclusion (
  id          uuid primary key default gen_random_uuid(),
  tour_id     uuid not null references tour(id) on delete cascade,
  included    boolean not null,
  sort_order  int not null,
  item        text not null,
  unique (tour_id, included, sort_order)
);

-- ---------- Trips (D2, D3) ----------

create table trip (
  id             uuid primary key default gen_random_uuid(),
  tour_id        uuid not null references tour(id),
  guide_id       uuid references staff(id),
  start_date     date not null,
  end_date       date not null,
  capacity       int  not null check (capacity > 0),
  status         text not null default 'Open' check (status in ('Open','Confirmed','Running','Completed','Cancelled')),
  cancel_reason  text,
  created_at     timestamptz not null default now(),
  check (end_date >= start_date),
  unique (tour_id, start_date)
);

create table trip_milestone (
  id                 uuid primary key default gen_random_uuid(),
  trip_id            uuid not null references trip(id) on delete cascade,
  itinerary_day_id   uuid references tour_itinerary_day(id),  -- E1 link to the plan
  reported_by        uuid references staff(id),
  milestone          text not null,
  guide_note         text,
  reported_at        timestamptz not null default now()
);

create table trip_preparation (
  id                 uuid primary key default gen_random_uuid(),
  trip_id            uuid not null references trip(id) on delete cascade,
  supplier_id        uuid references supplier(id),
  item_type          text not null check (item_type in ('Transport','Accommodation','Meals','Hotel','Clinic','Camp','Other')),
  description        text,
  booking_reference  text,
  cost               numeric(10,2) check (cost >= 0),
  status             text not null default 'To do' check (status in ('To do','Booked','Confirmed'))
);

-- ---------- Bookings (D4) ----------

create sequence booking_ref_seq start 4201;

create table booking (
  id                   uuid primary key default gen_random_uuid(),
  reference            text not null unique default ('AT-' || nextval('booking_ref_seq')),
  tourist_id           uuid not null references tourist(id),
  trip_id              uuid not null references trip(id),
  moved_to_booking_id  uuid references booking(id),
  num_travellers       int  not null check (num_travellers > 0),
  total_amount         numeric(10,2) not null check (total_amount >= 0),
  status               text not null default 'Held' check (status in ('Held','Confirmed','Cancelled','Moved')),
  hold_expires_at      timestamptz,
  payment_reference    text,
  payment_status       text not null default 'Unpaid' check (payment_status in ('Unpaid','Paid','Declined','Refunded','Part refunded')),
  refund_amount        numeric(10,2) not null default 0 check (refund_amount >= 0),
  pickup_location      text,
  created_at           timestamptz not null default now(),
  cancelled_at         timestamptz
);
create index booking_trip_idx on booking(trip_id);
create index booking_tourist_idx on booking(tourist_id);

create table booking_traveller (
  id          uuid primary key default gen_random_uuid(),
  booking_id  uuid not null references booking(id) on delete cascade,
  full_name   text not null,
  is_lead     boolean not null default false
);

-- ---------- Health (D6) ----------
-- Question and answer are stored encrypted by the API (pgp_sym_encrypt with a
-- key kept in Vercel, never in this repo).
create table health_question (
  id                  uuid primary key default gen_random_uuid(),
  tourist_id          uuid references tourist(id),
  booking_id          uuid references booking(id),
  asker_name          text,     -- a guest who is not signed in
  asker_email         text,
  question_encrypted  bytea not null,
  answer_encrypted    bytea,
  consent_given       boolean not null,
  answered_by         uuid references staff(id),
  asked_at            timestamptz not null default now(),
  answered_at         timestamptz,
  check (consent_given),
  check (tourist_id is not null or asker_email is not null)
);

-- ---------- Feedback (D8) ----------

create table feedback (
  id                  uuid primary key default gen_random_uuid(),
  booking_id          uuid not null references booking(id),
  score               int  not null check (score between 1 and 5),
  comments            text,
  review_invite_sent  boolean not null default false,
  created_at          timestamptz not null default now(),
  unique (booking_id)
);

create table public_review (
  id           uuid primary key default gen_random_uuid(),
  feedback_id  uuid references feedback(id),
  tour_id      uuid references tour(id),
  author_name  text not null,
  platform     text,
  rating       int check (rating between 1 and 5),
  review_text  text not null,
  posted_at    timestamptz not null default now(),
  replied_by   uuid references staff(id),
  reply_text   text,
  replied_at   timestamptz
);

-- ---------- Requests (D7) ----------

create table request (
  id                  uuid primary key default gen_random_uuid(),
  tourist_id          uuid references tourist(id),
  booking_id          uuid references booking(id),
  trip_id             uuid references trip(id),
  type                text not null check (type in ('Trip Request','Complaint','Exception','Recovery')),
  channel             text not null check (channel in ('App','Website','WhatsApp','Email','Phone','Guide')),
  priority            text not null default 'Normal' check (priority in ('Low','Normal','High','Urgent')),
  status              text not null default 'Open' check (status in ('Open','In Progress','Escalated','Closed')),
  subject             text not null,
  assigned_staff_id   uuid references staff(id),
  feedback_id         uuid references feedback(id),
  -- Exceptions and remedies need the managing director's sign-off.
  approval_status     text not null default 'Not needed' check (approval_status in ('Not needed','Waiting','Approved','Declined')),
  approval_amount     numeric(10,2),
  decided_by          uuid references staff(id),
  decided_at          timestamptz,
  created_at          timestamptz not null default now(),
  first_response_at   timestamptz,
  closed_at           timestamptz
);
create index request_status_idx on request(status);

create table request_update (
  id          uuid primary key default gen_random_uuid(),
  request_id  uuid not null references request(id) on delete cascade,
  staff_id    uuid references staff(id),
  from_guest  boolean not null default false,
  body        text not null,
  created_at  timestamptz not null default now()
);

-- ---------- Settings and templates (D11) ----------

create table setting (
  id           uuid primary key default gen_random_uuid(),
  category     text not null check (category in ('Booking Rules','Cancellation Rules','Response Targets','Service Rules','Targets')),
  name         text not null unique,
  value        numeric not null,
  unit         text,
  description  text,
  updated_by   uuid references staff(id),
  updated_at   timestamptz not null default now()
);

-- E4: message templates, with the fields each one must contain.
create table message_template (
  id               uuid primary key default gen_random_uuid(),
  code             text not null unique,
  name             text not null,
  audience         text not null check (audience in ('Guest','Staff reply')),
  body             text not null,
  required_fields  text[] not null default '{}',
  updated_by       uuid references staff(id),
  updated_at       timestamptz not null default now()
);

-- ---------- Derived views ----------

-- Seats are never stored: they are counted from live bookings.
create view trip_seats with (security_invoker = true) as
select t.id as trip_id,
       t.capacity,
       coalesce(sum(b.num_travellers) filter (where b.status in ('Held','Confirmed')), 0)::int as booked,
       t.capacity - coalesce(sum(b.num_travellers) filter (where b.status in ('Held','Confirmed')), 0)::int as seats_left,
       count(b.id) filter (where b.status in ('Held','Confirmed'))::int as live_bookings
from trip t
left join booking b on b.trip_id = t.id
group by t.id;

-- ---------- Rules the database enforces ----------

-- A booking may not take more seats than the trip has left.
create function check_booking_seats() returns trigger language plpgsql as $$
declare cap int; taken int;
begin
  if new.status not in ('Held','Confirmed') then return new; end if;
  select capacity into cap from trip where id = new.trip_id for update;
  select coalesce(sum(num_travellers),0) into taken from booking
   where trip_id = new.trip_id and status in ('Held','Confirmed') and id <> new.id;
  if taken + new.num_travellers > cap then
    raise exception 'Not enough seats: % left, % asked', cap - taken, new.num_travellers
      using errcode = 'P0001';
  end if;
  return new;
end $$;

create trigger booking_seats before insert or update of num_travellers, status, trip_id on booking
for each row execute function check_booking_seats();

create function touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
create trigger tour_touch before update on tour for each row execute function touch_updated_at();

-- ---------- Security ----------
-- Row level security on, no policies: the browser's public key reads nothing.
-- Only the API (server key, kept in Vercel) reads and writes.
do $$ declare r record; begin
  for r in select tablename from pg_tables where schemaname = current_schema() loop
    execute format('alter table %I enable row level security', r.tablename);
  end loop;
end $$;
