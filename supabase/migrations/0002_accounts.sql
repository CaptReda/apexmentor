-- APEX Mentor · accounts, mentor persona, scheduled calls
-- Run AFTER 0001_init.sql.
--
-- Every table gets a user_id (Supabase Auth user) and a per-user primary key.
-- ⚠ This DELETES the existing single-user rows: every account starts from
--   scratch. Export from Settings → Data first if you want a copy.
-- Deleting an account (Settings → Account) cascades to all of its rows.

do $$
declare t text;
begin
  foreach t in array array[
    'settings', 'goals', 'study_items', 'daily_checkins', 'workouts', 'body_metrics', 'lift_prs',
    'spanish_sessions', 'courses', 'nbme_assessments', 'directives', 'activity_log',
    'progress_snapshots', 'mentor_calls'
  ] loop
    execute format('delete from public.%I', t);
    execute format('alter table public.%I add column if not exists user_id uuid not null references auth.users (id) on delete cascade', t);
    execute format('alter table public.%I drop constraint if exists %I', t, t || '_pkey');
    execute format('alter table public.%I add primary key (user_id, id)', t);
  end loop;
end $$;

-- One check-in per user per day (was one per day globally).
alter table public.daily_checkins drop constraint if exists daily_checkins_date_key;
alter table public.daily_checkins add constraint daily_checkins_user_date_key unique (user_id, date);

-- Per-user lookups that the primary key's (user_id, id) prefix doesn't cover well.
create index if not exists activity_log_user_at_idx on public.activity_log (user_id, at desc);
create index if not exists mentor_calls_user_started_idx on public.mentor_calls (user_id, started_at desc);
create index if not exists progress_snapshots_user_date_idx on public.progress_snapshots (user_id, date);

-- New accounts start with nothing tracked.
alter table public.settings alter column display_name set default '';
alter table public.settings add column if not exists mentor_style text not null default '';
alter table public.settings add column if not exists about_me text not null default '';
alter table public.settings add column if not exists call_schedule jsonb not null default '{"enabled": false, "slots": [], "nudgeCalls": true}'::jsonb;

-- Web push subscriptions belong to an account (one browser = one endpoint).
delete from public.push_subscriptions;
alter table public.push_subscriptions add column if not exists user_id uuid not null references auth.users (id) on delete cascade;
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

-- Scheduled calls: one row per dial (deduped per user + day + slot).
create table if not exists public.call_dispatches (
  id               text primary key,
  user_id          uuid not null references auth.users (id) on delete cascade,
  key              text not null,                 -- `${date}:${slot_id}` | `${date}:nudge` | `test:${ms}`
  label            text not null,
  reason           text not null default '',
  answered_at      timestamptz,
  missed_notified  boolean not null default false,
  created_at       timestamptz not null default now(),
  unique (user_id, key)
);
create index if not exists call_dispatches_pending_idx on public.call_dispatches (created_at) where answered_at is null and missed_notified = false;

-- Native iPhone app VoIP push tokens (real CallKit ringing).
create table if not exists public.call_devices (
  token            text primary key,
  user_id          uuid not null references auth.users (id) on delete cascade,
  platform         text not null default 'ios-voip',
  sandbox          boolean not null default false,   -- true for debug builds run from Xcode
  created_at       timestamptz not null default now()
);
create index if not exists call_devices_user_idx on public.call_devices (user_id);

-- Same lockdown as 0001: only the server's secret key can touch data.
alter table public.call_dispatches enable row level security;
alter table public.call_devices enable row level security;
revoke all on public.call_dispatches from anon, authenticated;
revoke all on public.call_devices from anon, authenticated;
