-- Rasa schema (ARCHITECTURE.md §1.1-§1.4). Idempotent: safe to re-run.
-- Health data lives in public.entries and public.user_settings.tags; consent is enforced in the database (see 0200_rls.sql).

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;
create extension if not exists supabase_vault;

-- Not exposed by PostgREST: only schemas listed in the API settings are.
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

create or replace function private.valid_hhmm_array(a text[]) returns boolean
language sql immutable as $$
  select coalesce((select bool_and(coalesce(t.x ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$', false)) from unnest(a) as t(x)), true)
$$;

create or replace function private.short_text_array(a text[], max_items int, max_len int) returns boolean
language sql immutable as $$
  select coalesce(cardinality(a) <= max_items, false)
     and coalesce((select bool_and(coalesce(char_length(t.x) between 1 and max_len, false)) from unnest(a) as t(x)), true)
$$;

-- Push-service host allowlist (SSRF). Identical to isAllowedPushEndpoint() in api/index.ts (§4.3).
create or replace function private.push_endpoint_allowed(u text) returns boolean
language sql immutable as $$
  select u ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)/[^[:space:]]*$'
$$;

create table if not exists public.entries (
  user_id            uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  id                 uuid        not null,
  ts                 timestamptz,
  mood               smallint    check (mood between 1 and 5),
  energy             smallint    check (energy between 1 and 3),
  emotions           text[]      not null default '{}' check (private.short_text_array(emotions, 40, 40)),
  tags               text[]      not null default '{}' check (private.short_text_array(tags, 60, 64)),
  note               text        not null default '' check (char_length(note) <= 2000),
  client_updated_at  timestamptz not null,
  deleted_at         timestamptz,
  created_at         timestamptz not null default clock_timestamp(),
  updated_at         timestamptz not null default clock_timestamp(),
  primary key (user_id, id),
  constraint entries_live_complete check (deleted_at is not null or (ts is not null and mood is not null)),
  constraint entries_ts_range check (ts is null or ts between '2000-01-01' and '2100-01-01')
);
create index if not exists entries_user_updated_idx on public.entries (user_id, updated_at, id);
create index if not exists entries_user_ts_live_idx on public.entries (user_id, ts) where deleted_at is null;

-- One row per user, created only by give_consent() and removed when consent is withdrawn (PR-05).
create table if not exists public.user_settings (
  user_id            uuid        primary key default auth.uid() references auth.users(id) on delete cascade,
  lang               text        not null default 'en' check (lang in ('en','id')),
  tz                 text        not null default 'UTC' check (char_length(tz) <= 64),
  reminder_times     text[]      not null default '{}' check (cardinality(reminder_times) <= 6 and private.valid_hhmm_array(reminder_times)),
  skip_if_logged     boolean     not null default true,
  tags               jsonb       not null default '[]' check (jsonb_typeof(tags) = 'array' and jsonb_array_length(tags) <= 100 and pg_column_size(tags) <= 16384),
  client_updated_at  timestamptz not null default clock_timestamp(),
  updated_at         timestamptz not null default clock_timestamp()
);

-- Proof of consent, append-only (PR-02). Written only by give_consent() / forget_my_data(); removed with the account.
create table if not exists public.consents (
  id               bigint generated always as identity primary key,
  user_id          uuid        not null references auth.users(id) on delete cascade,
  consent_version  int         not null check (consent_version >= 1),
  notice_version   text        not null check (char_length(notice_version) between 1 and 32),
  locale           text        not null check (locale in ('en','id')),
  age_confirmed    boolean     not null check (age_confirmed),
  granted_at       timestamptz not null default clock_timestamp(),
  withdrawn_at     timestamptz
);
create index if not exists consents_user_active_idx on public.consents (user_id) where withdrawn_at is null;

-- One row per device. Written only by the API (secret key).
create table if not exists public.push_subscriptions (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users(id) on delete cascade,
  endpoint         text not null unique check (char_length(endpoint) <= 1024 and private.push_endpoint_allowed(endpoint)),
  p256dh           text not null check (p256dh ~ '^[A-Za-z0-9_-]{80,100}={0,2}$'),
  auth             text not null check (auth   ~ '^[A-Za-z0-9_-]{16,32}={0,2}$'),
  created_at       timestamptz not null default clock_timestamp(),
  last_success_at  timestamptz,
  failure_count    int not null default 0,
  last_test_at     timestamptz
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

-- Reminder claims: idempotency per (user, local date, slot). No policies: service_role only.
create table if not exists public.reminder_log (
  user_id     uuid not null references auth.users(id) on delete cascade,
  local_date  date not null,
  slot        text not null,
  status      text not null check (status in ('claimed','skipped')),
  claimed_at  timestamptz not null default clock_timestamp(),
  primary key (user_id, local_date, slot)
);

-- Consent: an active row in public.consents at or above the minimum version. Raising the minimum in a later
-- migration deactivates every older consent (PR-07). Keep CONSENT_VERSION in src/lib/auth.ts equal to it.
create or replace function private.min_consent_version() returns int
language sql immutable as $$ select 1 $$;

create or replace function private.has_consent() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.consents c
                 where c.user_id = (select auth.uid()) and c.withdrawn_at is null
                   and c.consent_version >= private.min_consent_version())
$$;
revoke all on function private.has_consent() from public;
grant execute on function private.has_consent() to authenticated;

create or replace function private.entries_before_write() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.user_id <> old.user_id then
    raise exception 'user_id is immutable' using errcode = '42501';
  end if;
  new.client_updated_at := least(new.client_updated_at, clock_timestamp() + interval '5 minutes');
  if new.deleted_at is not null then
    new.ts := null; new.mood := null; new.energy := null;
    new.emotions := '{}'; new.tags := '{}'; new.note := '';
  end if;
  new.updated_at := clock_timestamp();
  return new;
end $$;
drop trigger if exists entries_before_write on public.entries;
create trigger entries_before_write before insert or update on public.entries
  for each row execute function private.entries_before_write();

create or replace function private.user_settings_before_write() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.user_id <> old.user_id then
    raise exception 'user_id is immutable' using errcode = '42501';
  end if;
  perform clock_timestamp() at time zone new.tz;
  new.client_updated_at := least(new.client_updated_at, clock_timestamp() + interval '5 minutes');
  new.updated_at := clock_timestamp();
  return new;
end $$;
drop trigger if exists user_settings_before_write on public.user_settings;
create trigger user_settings_before_write before insert or update on public.user_settings
  for each row execute function private.user_settings_before_write();

-- At most 10 devices per user. Counts the caller's other endpoints, so re-registering an endpoint they already
-- hold is fine, and the advisory lock keeps two concurrent inserts from both passing the count.
create or replace function private.push_sub_limit() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.user_id = old.user_id then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text, 0));
  if (select count(*) from public.push_subscriptions p where p.user_id = new.user_id and p.endpoint <> new.endpoint) >= 10 then
    raise exception 'subscription_limit' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists push_sub_limit on public.push_subscriptions;
create trigger push_sub_limit before insert or update of user_id on public.push_subscriptions
  for each row execute function private.push_sub_limit();
