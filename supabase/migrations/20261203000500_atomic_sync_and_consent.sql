-- Round 1 (D19): atomic consent, entries written only through sync_entries, absolute delete-wins, quotas.
-- Migrations 0100-0400 are already applied and are not edited; everything here is create-or-replace / additive.
--
-- Concurrency model: every operation that reads consent and then writes the user's data, or that withdraws consent,
-- takes the same per-user advisory lock (private.lock_user) and re-checks consent after it. Whoever gets the lock
-- second sees the other's committed result, so a batch can never land after forget_my_data() has returned.

-- Same key as the device-limit trigger in 0100 (hashtextextended(user_id::text, 0)).
create or replace function private.lock_user(p_user uuid) returns void
language sql volatile set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended(p_user::text, 0))
$$;
revoke all on function private.lock_user(uuid) from public, anon, authenticated;

-- Consent: one definition. The current version is the minimum accepted version; raise min_consent_version() in a later
-- migration and every older consent becomes inactive (PR-07).
create or replace function private.current_consent_version() returns int
language sql immutable set search_path = '' as $$ select private.min_consent_version() $$;
revoke all on function private.current_consent_version() from public, anon, authenticated;

create or replace function private.consent_active(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.consents c
                 where c.user_id = p_user and c.withdrawn_at is null
                   and c.consent_version >= private.min_consent_version())
$$;
revoke all on function private.consent_active(uuid) from public, anon, authenticated;

create or replace function private.has_consent() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.consent_active((select auth.uid()))
$$;

-- The API's view of the same rule (service role only).
create or replace function public.consent_active(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.consent_active(p_user)
$$;
revoke execute on function public.consent_active(uuid) from public, anon, authenticated;
grant execute on function public.consent_active(uuid) to service_role;

-- Entries are written only by sync_entries(): the client keeps SELECT (RLS: own rows), nothing else.
-- Direct DML would bypass last-writer-wins, tombstone rules, the quota and the consent lock.
revoke insert, update, delete on public.entries from authenticated;
drop policy if exists entries_insert_own_consented on public.entries;
drop policy if exists entries_update_own_consented on public.entries;
drop policy if exists entries_delete_own on public.entries;

-- Per-user entry counter kept by statement-level triggers (not count(*) per insert). 20,000 rows is about ten
-- check-ins a day for five years. Updates that only change a row do not move the counter.
create table if not exists private.entry_quota (
  user_id uuid primary key references auth.users(id) on delete cascade,
  n       int  not null default 0 check (n >= 0)
);
revoke all on private.entry_quota from public, anon, authenticated;
insert into private.entry_quota (user_id, n)
select user_id, count(*) from public.entries group by user_id
on conflict (user_id) do update set n = excluded.n;

create or replace function private.entries_quota_ins() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_over int;
begin
  with adds as (select r.user_id, count(*)::int as c from new_rows r group by r.user_id),
       up as (insert into private.entry_quota as q (user_id, n) select a.user_id, a.c from adds a
              on conflict (user_id) do update set n = q.n + excluded.n
              returning q.n)
  select 1 into v_over from up where up.n > 20000 limit 1;
  if found then
    raise exception 'entry_quota' using errcode = '54000';
  end if;
  return null;
end $$;
revoke all on function private.entries_quota_ins() from public, anon, authenticated;

create or replace function private.entries_quota_del() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  with del as (select r.user_id, count(*)::int as c from old_rows r group by r.user_id)
  update private.entry_quota q set n = greatest(q.n - del.c, 0) from del where q.user_id = del.user_id;
  return null;
end $$;
revoke all on function private.entries_quota_del() from public, anon, authenticated;

drop trigger if exists entries_quota_ins on public.entries;
create trigger entries_quota_ins after insert on public.entries
  referencing new table as new_rows for each statement execute function private.entries_quota_ins();
drop trigger if exists entries_quota_del on public.entries;
create trigger entries_quota_del after delete on public.entries
  referencing old table as old_rows for each statement execute function private.entries_quota_del();

-- sync_entries rate limit: at most 60 calls per user per clock minute.
create table if not exists private.sync_rate (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  window_start timestamptz not null,
  calls        int         not null
);
revoke all on private.sync_rate from public, anon, authenticated;

-- Batch upsert, last-writer-wins on client_updated_at with absolute delete-wins (§2.4, D19):
--   * a tombstone beats any live version, whatever the timestamps and whatever order the two arrive in;
--   * inside one batch the tombstone is kept over a live row for the same id;
--   * an existing tombstone is never changed (a later delete or edit of a deleted entry is a no-op).
-- SECURITY DEFINER with the caller's identity taken from auth.uid() (no parameter can name another user).
-- Errors the client maps (SQLSTATE / message):
--   42501 unauthorized | 42501 consent_required | 22023 batch_too_large
--   54000 entry_quota (permanent: 20,000 entries stored) | P0001 sync_rate_limited (retry after the minute ends)
create or replace function public.sync_entries(p_rows jsonb) returns setof public.entries
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid()); v_ids uuid[]; v_calls int;
begin
  if v_uid is null then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 200 then
    raise exception 'batch_too_large' using errcode = '22023';
  end if;

  perform private.lock_user(v_uid);
  if not private.consent_active(v_uid) then
    raise exception 'consent_required' using errcode = '42501';
  end if;

  insert into private.sync_rate as r (user_id, window_start, calls)
  values (v_uid, date_trunc('minute', clock_timestamp()), 1)
  on conflict (user_id) do update set
    calls = case when r.window_start = excluded.window_start then r.calls + 1 else 1 end,
    window_start = excluded.window_start
  returning r.calls into v_calls;
  if v_calls > 60 then
    raise exception 'sync_rate_limited' using errcode = 'P0001';
  end if;

  select coalesce(array_agg((x->>'id')::uuid), '{}') into v_ids from jsonb_array_elements(p_rows) x;

  insert into public.entries as e (user_id, id, ts, mood, energy, emotions, tags, note, client_updated_at, deleted_at)
  select distinct on (r.id) v_uid, r.id, r.ts, r.mood, r.energy, coalesce(r.emotions, '{}'), coalesce(r.tags, '{}'),
         coalesce(r.note, ''), r.client_updated_at, r.deleted_at
  from jsonb_to_recordset(p_rows) as r(id uuid, ts timestamptz, mood smallint, energy smallint,
       emotions text[], tags text[], note text, client_updated_at timestamptz, deleted_at timestamptz)
  order by r.id, (r.deleted_at is not null) desc, r.client_updated_at desc
  on conflict (user_id, id) do update set
       ts = excluded.ts, mood = excluded.mood, energy = excluded.energy, emotions = excluded.emotions,
       tags = excluded.tags, note = excluded.note,
       client_updated_at = excluded.client_updated_at, deleted_at = excluded.deleted_at
  where e.deleted_at is null and (excluded.deleted_at is not null or excluded.client_updated_at > e.client_updated_at);

  return query select * from public.entries e where e.user_id = v_uid and e.id = any(v_ids);
end $$;
revoke execute on function public.sync_entries(jsonb) from public, anon, authenticated;
grant execute on function public.sync_entries(jsonb) to authenticated;

-- Grants consent (PR-02). Only the current version and a dated notice version are accepted, and at most 20 rows per
-- user per 24 hours are appended.
create or replace function public.give_consent(
  p_consent_version int, p_notice_version text, p_locale text, p_age_confirmed boolean, p_settings jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  if p_consent_version is null or p_consent_version < private.current_consent_version() then
    raise exception 'consent_version_outdated' using errcode = '22023';
  end if;
  if p_consent_version > private.current_consent_version() then
    raise exception 'consent_version_unknown' using errcode = '22023';
  end if;
  if p_notice_version is null or p_notice_version !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception 'notice_version_invalid' using errcode = '22023';
  end if;
  if p_age_confirmed is not true then
    raise exception 'age_not_confirmed' using errcode = '22023';
  end if;
  if p_settings is not null and jsonb_typeof(p_settings) <> 'object' then
    raise exception 'settings_must_be_object' using errcode = '22023';
  end if;

  perform private.lock_user(v_uid);
  if (select count(*) from public.consents c where c.user_id = v_uid and c.granted_at > clock_timestamp() - interval '24 hours') >= 20 then
    raise exception 'consent_rate_limited' using errcode = 'P0001';
  end if;

  update public.consents set withdrawn_at = clock_timestamp() where user_id = v_uid and withdrawn_at is null;
  insert into public.consents (user_id, consent_version, notice_version, locale, age_confirmed)
  values (v_uid, p_consent_version, p_notice_version, p_locale, p_age_confirmed);

  insert into public.user_settings as s (user_id, lang, tz, reminder_times, skip_if_logged, tags, client_updated_at)
  values (
    v_uid,
    coalesce(p_settings->>'lang', 'en'),
    coalesce(p_settings->>'tz', 'UTC'),
    coalesce(array(select jsonb_array_elements_text(p_settings->'reminder_times')), '{}'),
    coalesce((p_settings->>'skip_if_logged')::boolean, true),
    coalesce(p_settings->'tags', '[]'::jsonb),
    coalesce((p_settings->>'client_updated_at')::timestamptz, clock_timestamp())
  )
  on conflict (user_id) do update set
    lang = excluded.lang, tz = excluded.tz, reminder_times = excluded.reminder_times,
    skip_if_logged = excluded.skip_if_logged, tags = excluded.tags, client_updated_at = excluded.client_updated_at
  where s.client_updated_at <= excluded.client_updated_at;
end $$;
revoke execute on function public.give_consent(int, text, text, boolean, jsonb) from public, anon, authenticated;
grant execute on function public.give_consent(int, text, text, boolean, jsonb) to authenticated;

-- Withdraws consent and erases the caller's server-side data (PR-05). Takes the user lock first: a sync_entries or a
-- push registration that started earlier finishes before this runs, one that starts later sees no consent.
create or replace function public.forget_my_data() returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  perform private.lock_user(v_uid);
  update public.consents set withdrawn_at = clock_timestamp() where user_id = v_uid and withdrawn_at is null;
  delete from public.entries where user_id = v_uid;
  delete from public.user_settings where user_id = v_uid;
  delete from public.push_subscriptions where user_id = v_uid;
  delete from public.reminder_log where user_id = v_uid;
end $$;
revoke execute on function public.forget_my_data() from public, anon, authenticated;
grant execute on function public.forget_my_data() to authenticated;
