-- APEX Mentor · initial schema
-- Single-tenant: the Next.js server talks to these tables with the service-role
-- key. RLS is enabled with NO policies, so the public anon key can read nothing.
-- Column names are the snake_case form of the TypeScript fields in lib/types.ts.

create table if not exists public.settings (
  id               text primary key default 'me' check (id = 'me'),
  display_name     text not null default 'Doctor',
  rotation         text not null default '',
  units            text not null default 'lb' check (units in ('lb', 'kg')),
  timezone         text not null default 'America/New_York',
  week_modes       jsonb not null default '{}'::jsonb,
  floors           jsonb not null,
  cefr_level       text not null default 'A2' check (cefr_level in ('A1', 'A2', 'B1', 'B2', 'C1')),
  cefr_progress    double precision not null default 0,
  body_goal        jsonb not null,
  exam_prep        jsonb not null,
  sparring_default boolean not null default false,
  mentor_voice     text not null default 'Orus',
  updated_at       timestamptz not null default now(),
  inserted_at      timestamptz not null default now()
);

create table if not exists public.goals (
  id               text primary key,
  title            text not null,
  kind             text not null check (kind in ('peds', 'step1_read', 'body', 'step1_exam', 'spanish', 'cv', 'custom')),
  horizon          text not null default '',
  start_date       date not null,
  deadline         date not null,
  pace_exponent    double precision not null default 1,
  manual_progress  double precision not null default 0,
  notes            text not null default '',
  sort_order       integer not null default 0,
  archived         boolean not null default false,
  inserted_at      timestamptz not null default now()
);

create table if not exists public.study_items (
  id               text primary key,
  track            text not null check (track in ('step1', 'peds')),
  name             text not null,
  status           text not null check (status in ('not_started', 'first_read', 'reviewed', 'mastered')),
  first_read_pct   double precision not null default 0,
  sort_order       integer not null default 0,
  updated_at       timestamptz not null default now(),
  inserted_at      timestamptz not null default now()
);
create index if not exists study_items_track_idx on public.study_items (track, sort_order);

create table if not exists public.daily_checkins (
  id               text primary key,               -- the date itself, one row per day
  date             date not null unique,
  study_blocks     double precision not null default 0,
  nutrition        text check (nutrition in ('on', 'partial', 'off')),
  protein_hit      boolean not null default false,
  notes            text not null default '',
  inserted_at      timestamptz not null default now()
);

create table if not exists public.workouts (
  id               text primary key,
  date             date not null,
  type             text not null,
  duration_min     double precision not null default 0,
  source           text not null default 'manual' check (source in ('checkin', 'manual', 'mentor')),
  notes            text not null default '',
  inserted_at      timestamptz not null default now()
);
create index if not exists workouts_date_idx on public.workouts (date);

create table if not exists public.body_metrics (
  id               text primary key,
  date             date not null,
  weight           double precision,
  body_fat         double precision,
  inserted_at      timestamptz not null default now()
);
create index if not exists body_metrics_date_idx on public.body_metrics (date);

create table if not exists public.lift_prs (
  id               text primary key,
  date             date not null,
  lift             text not null,
  value            double precision not null,
  reps             integer not null default 1,
  unit             text not null default 'lb',
  inserted_at      timestamptz not null default now()
);

create table if not exists public.spanish_sessions (
  id               text primary key,
  date             date not null,
  minutes          double precision not null,
  type             text not null check (type in ('speaking', 'listening', 'conversation', 'tutor', 'sparring', 'practice')),
  partner          text not null default '',
  notes            text not null default '',
  source           text not null default 'manual' check (source in ('checkin', 'manual', 'mentor')),
  inserted_at      timestamptz not null default now()
);
create index if not exists spanish_sessions_date_idx on public.spanish_sessions (date);

create table if not exists public.courses (
  id               text primary key,
  title            text not null,
  category         text not null check (category in ('mandatory', 'cv')),
  status           text not null check (status in ('planned', 'in_progress', 'completed')),
  provider         text not null default '',
  deadline         date,
  completed_at     date,
  notes            text not null default '',
  inserted_at      timestamptz not null default now()
);

create table if not exists public.nbme_assessments (
  id               text primary key,
  date             date not null,
  name             text not null,
  score            double precision not null,
  inserted_at      timestamptz not null default now()
);

create table if not exists public.directives (
  id               text primary key,
  week_start       date not null,
  headline         text not null,
  priorities       jsonb not null default '[]'::jsonb,
  note             text not null default '',
  source           text not null check (source in ('mentor', 'user')),
  created_at       timestamptz not null default now(),
  inserted_at      timestamptz not null default now()
);
create index if not exists directives_week_idx on public.directives (week_start);

create table if not exists public.activity_log (
  id               text primary key,
  at               timestamptz not null,
  date             date not null,
  pillar           text not null,
  kind             text not null check (kind in ('win', 'log', 'setback', 'system')),
  text             text not null,
  source           text not null check (source in ('app', 'mentor')),
  inserted_at      timestamptz not null default now()
);
create index if not exists activity_log_at_idx on public.activity_log (at desc);

create table if not exists public.progress_snapshots (
  id               text primary key,               -- `${date}:${goal_id}`
  date             date not null,
  goal_id          text not null,
  pct              double precision not null,
  inserted_at      timestamptz not null default now()
);
create index if not exists progress_snapshots_date_idx on public.progress_snapshots (date);

create table if not exists public.mentor_calls (
  id               text primary key,
  started_at       timestamptz not null,
  ended_at         timestamptz,
  sparring         boolean not null default false,
  transcript       jsonb not null default '[]'::jsonb,
  actions          jsonb not null default '[]'::jsonb,
  inserted_at      timestamptz not null default now()
);
create index if not exists mentor_calls_started_idx on public.mentor_calls (started_at desc);

create table if not exists public.push_subscriptions (
  endpoint         text primary key,
  keys             jsonb not null,
  created_at       timestamptz not null default now()
);

-- Lock everything down: only the service role (which bypasses RLS) may touch data.
do $$
declare t text;
begin
  foreach t in array array[
    'settings', 'goals', 'study_items', 'daily_checkins', 'workouts', 'body_metrics', 'lift_prs',
    'spanish_sessions', 'courses', 'nbme_assessments', 'directives', 'activity_log',
    'progress_snapshots', 'mentor_calls', 'push_subscriptions'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
