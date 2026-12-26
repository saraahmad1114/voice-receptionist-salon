-- Supabase (Postgres) schema for the voice receptionist.
-- The $0 local default is the in-memory/file store (src/store.js); this schema
-- is the production persistence path. Run it in the Supabase SQL editor.
-- Synthetic demo data only — do not store real caller details without a
-- privacy review. Enable RLS and use the service-role key server-side only.

create extension if not exists pgcrypto;

create table if not exists bookings (
  id            text primary key,               -- e.g. BK-1004
  name          text not null,
  phone         text not null default '',
  service_id    text not null check (service_id in ('haircut','coloring','blowout','manicure','pedicure')),
  service_name  text not null,
  date          date not null,
  time          time not null,
  end_time      time not null,
  status        text not null default 'booked' check (status in ('booked','cancelled')),
  source        text not null default 'chat/voice agent',
  created_at    timestamptz not null default now(),
  changed_at    timestamptz,
  cancelled_at  timestamptz,
  check (end_time > time)
);
-- Zero double-bookings, enforced by the database too (not just app code):
-- no two active bookings may overlap on the same date.
create extension if not exists btree_gist;
alter table bookings drop constraint if exists bookings_no_overlap;
alter table bookings add constraint bookings_no_overlap
  exclude using gist (
    date with =,
    tsrange(date + time, date + end_time) with &&
  ) where (status = 'booked');

create table if not exists callbacks (
  id         text primary key,                  -- e.g. CB-1
  name       text not null,
  phone      text not null,
  reason     text not null default 'Caller asked for a human callback',
  status     text not null default 'pending' check (status in ('pending','done')),
  source     text not null default 'chat/voice agent',
  created_at timestamptz not null default now()
);

create table if not exists transcripts (
  id          uuid primary key default gen_random_uuid(),
  session_id  text not null,
  role        text not null check (role in ('caller','agent')),
  text        text not null,
  action      text,
  latency_ms  numeric,
  created_at  timestamptz not null default now()
);
create index if not exists transcripts_session_idx on transcripts (session_id, created_at);
create index if not exists bookings_date_idx on bookings (date, time);

alter table bookings enable row level security;
alter table callbacks enable row level security;
alter table transcripts enable row level security;
-- No public policies: only the server (service-role key, server-side only)
-- can read/write. Never expose the service-role key to the browser.
