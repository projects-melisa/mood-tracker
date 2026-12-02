-- RPC and maintenance functions (ARCHITECTURE.md §1.4, §1.6, §5.2). Idempotent.
-- Every function: search_path = '' and schema-qualified names; execute revoked from public, anon and authenticated,
-- then granted explicitly to the roles that need it.

-- Batch upsert with last-writer-wins on client_updated_at and delete-wins (§2.4). Runs as the caller, so RLS applies.
-- Returns the server's current row for every id sent, whether the write won or lost.
create or replace function public.sync_entries(p_rows jsonb) returns setof public.entries
language plpgsql security invoker set search_path = '' as $$
declare v_ids uuid[];
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 200 then
    raise exception 'batch_too_large' using errcode = '22023';
  end if;
  if not private.has_consent() then
    raise exception 'consent_required' using errcode = '42501';
  end if;
  select coalesce(array_agg((r->>'id')::uuid), '{}') into v_ids from jsonb_array_elements(p_rows) r;
  -- distinct on: the same id twice in one batch would make ON CONFLICT touch a row twice; keep the newest.
  insert into public.entries as e (user_id, id, ts, mood, energy, emotions, tags, note, client_updated_at, deleted_at)
  select distinct on (r.id) auth.uid(), r.id, r.ts, r.mood, r.energy, coalesce(r.emotions, '{}'), coalesce(r.tags, '{}'),
         coalesce(r.note, ''), r.client_updated_at, r.deleted_at
  from jsonb_to_recordset(p_rows) as r(id uuid, ts timestamptz, mood smallint, energy smallint,
       emotions text[], tags text[], note text, client_updated_at timestamptz, deleted_at timestamptz)
  order by r.id, r.client_updated_at desc
  on conflict (user_id, id) do update set
       ts = excluded.ts, mood = excluded.mood, energy = excluded.energy, emotions = excluded.emotions,
       tags = excluded.tags, note = excluded.note,
       client_updated_at = excluded.client_updated_at, deleted_at = excluded.deleted_at
  where e.deleted_at is null and excluded.client_updated_at > e.client_updated_at;
  return query select * from public.entries e where e.user_id = auth.uid() and e.id = any(v_ids);
end $$;
revoke execute on function public.sync_entries(jsonb) from public, anon, authenticated;
grant execute on function public.sync_entries(jsonb) to authenticated;

-- Grants consent. The timestamp is the server's; there is no way to supply one (PR-02). Uploads no entries (PR-06).
create or replace function public.give_consent(
  p_consent_version int, p_notice_version text, p_locale text, p_age_confirmed boolean, p_settings jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  if p_consent_version is null or p_consent_version < private.min_consent_version() then
    raise exception 'consent_version_outdated' using errcode = '22023';
  end if;
  if p_age_confirmed is not true then
    raise exception 'age_not_confirmed' using errcode = '22023';
  end if;
  if p_settings is not null and jsonb_typeof(p_settings) <> 'object' then
    raise exception 'settings_must_be_object' using errcode = '22023';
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

-- Withdraws consent and erases the caller's server-side data. The account itself stays (PR-05).
create or replace function public.forget_my_data() returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  update public.consents set withdrawn_at = clock_timestamp() where user_id = v_uid and withdrawn_at is null;
  delete from public.entries where user_id = v_uid;
  delete from public.user_settings where user_id = v_uid;
  delete from public.push_subscriptions where user_id = v_uid;
  delete from public.reminder_log where user_id = v_uid;
end $$;
revoke execute on function public.forget_my_data() from public, anon, authenticated;
grant execute on function public.forget_my_data() to authenticated;

-- Which reminders are due now, claimed so each (user, local date, slot) is returned once (at-most-once, §5.2).
create or replace function public.claim_due_reminders(
  p_now timestamptz default clock_timestamp(), p_window interval default '10 minutes', p_limit int default 1000)
returns table (user_id uuid, lang text, local_date date, slot text)
language sql volatile security definer set search_path = '' as $$
  with cand as (
    select s.user_id, s.lang, s.tz, s.skip_if_logged, d.local_date, t.slot,
           d.local_date + t.slot::time       as slot_local,
           (p_now at time zone s.tz)          as now_local
    from public.user_settings s
    cross join lateral unnest(s.reminder_times) as t(slot)
    cross join lateral (values ((p_now at time zone s.tz)::date), ((p_now at time zone s.tz)::date - 1)) as d(local_date)
    where cardinality(s.reminder_times) > 0
      and exists (select 1 from public.push_subscriptions p where p.user_id = s.user_id)
      and exists (select 1 from public.consents c where c.user_id = s.user_id and c.withdrawn_at is null
                  and c.consent_version >= private.min_consent_version())
  ), due as (
    select c.user_id, c.local_date, c.slot,
           (c.skip_if_logged and c.slot >= '12:00' and exists (
              select 1 from public.entries e
              where e.user_id = c.user_id and e.deleted_at is null
                and e.ts >= (c.local_date::timestamp at time zone c.tz)
                and e.ts <  ((c.local_date + 1)::timestamp at time zone c.tz))) as skip
    from cand c
    where c.slot_local <= c.now_local and c.slot_local > c.now_local - p_window
    limit p_limit
  ), ins as (
    insert into public.reminder_log as r (user_id, local_date, slot, status)
    select due.user_id, due.local_date, due.slot, case when due.skip then 'skipped' else 'claimed' end from due
    on conflict do nothing
    returning r.user_id, r.local_date, r.slot, r.status
  )
  select ins.user_id, s.lang, ins.local_date, ins.slot
  from ins join public.user_settings s on s.user_id = ins.user_id
  where ins.status = 'claimed'
$$;
revoke execute on function public.claim_due_reminders(timestamptz, interval, int) from public, anon, authenticated;
grant execute on function public.claim_due_reminders(timestamptz, interval, int) to service_role;

-- Erases a user completely in one transaction: app tables, their audit-log rows (they can hold email and IP), then the
-- auth user (sessions and identities cascade). Used by delete_account() and by the inactive-account purge.
create or replace function private.erase_user(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_email text;
begin
  select email into v_email from auth.users where id = p_user;
  delete from public.entries where user_id = p_user;
  delete from public.user_settings where user_id = p_user;
  delete from public.push_subscriptions where user_id = p_user;
  delete from public.reminder_log where user_id = p_user;
  delete from public.consents where user_id = p_user;
  delete from auth.audit_log_entries
   where payload->>'actor_id' = p_user::text
      or payload->'traits'->>'user_id' = p_user::text
      or (v_email is not null and lower(payload->>'actor_username') = lower(v_email));
  delete from auth.users where id = p_user;
end $$;
revoke all on function private.erase_user(uuid) from public, anon, authenticated;

-- Called only by the API, with the user and session taken from a verified JWT. A session that no longer exists
-- (logged out) cannot delete the account. Idempotent: an already-deleted user is success.
create or replace function public.delete_account(p_user uuid, p_session uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from auth.users where id = p_user)
     and not exists (select 1 from auth.sessions where id = p_session and user_id = p_user) then
    raise exception 'session_not_found' using errcode = '42501';
  end if;
  perform private.erase_user(p_user);
end $$;
revoke execute on function public.delete_account(uuid, uuid) from public, anon, authenticated;
grant execute on function public.delete_account(uuid, uuid) to service_role;

-- Row counts that remain for a user, per table. Lets the operator (and the integration tests) prove an erasure is
-- complete, including the auth tables PostgREST does not expose. Counts only; no content.
create or replace function public.account_footprint(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  return jsonb_build_object(
    'entries',            (select count(*) from public.entries where user_id = p_user),
    'user_settings',      (select count(*) from public.user_settings where user_id = p_user),
    'consents',           (select count(*) from public.consents where user_id = p_user),
    'push_subscriptions', (select count(*) from public.push_subscriptions where user_id = p_user),
    'reminder_log',       (select count(*) from public.reminder_log where user_id = p_user),
    'auth_users',         (select count(*) from auth.users where id = p_user),
    'auth_sessions',      (select count(*) from auth.sessions where user_id = p_user),
    'auth_identities',    (select count(*) from auth.identities where user_id = p_user),
    'auth_refresh_tokens', (select count(*) from auth.refresh_tokens where user_id = p_user::text),
    'auth_audit_log',     (select count(*) from auth.audit_log_entries
                            where payload->>'actor_id' = p_user::text or payload->'traits'->>'user_id' = p_user::text));
end $$;
revoke execute on function public.account_footprint(uuid) from public, anon, authenticated;
grant execute on function public.account_footprint(uuid) to service_role;

-- Schema self-check for operators and tests: public tables without RLS (PR-19) and the exact column list (PR-12).
create or replace function public.schema_audit() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'tables_without_rls', (select coalesce(jsonb_agg(c.relname order by c.relname), '[]'::jsonb)
                           from pg_catalog.pg_class c
                           where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relrowsecurity),
    'columns', (select coalesce(jsonb_object_agg(t.table_name, t.cols), '{}'::jsonb)
                from (select table_name, jsonb_agg(column_name order by ordinal_position) as cols
                      from information_schema.columns where table_schema = 'public' group by table_name) t))
$$;
revoke execute on function public.schema_audit() from public, anon, authenticated;
grant execute on function public.schema_audit() to service_role;

-- Daily retention job (PR-30..34, D15). p_now exists so tests can look into the future instead of editing dates.
create or replace function public.purge_old(p_now timestamptz default clock_timestamp()) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid;
begin
  delete from public.entries where deleted_at is not null and updated_at < p_now - interval '30 days';
  delete from public.reminder_log where claimed_at < p_now - interval '7 days';
  delete from public.push_subscriptions where coalesce(last_success_at, created_at) < p_now - interval '90 days';
  delete from auth.audit_log_entries where created_at < p_now - interval '30 days';
  delete from cron.job_run_details where end_time < p_now - interval '7 days';

  -- Sign-ups never confirmed, and accounts with no activity for 24 months. Activity = last sign-in, a session refresh,
  -- or any server write of the user's own data.
  for v_user in
    select u.id from auth.users u
    where (u.email_confirmed_at is null and u.created_at < p_now - interval '7 days')
       or greatest(
            u.created_at,
            u.last_sign_in_at,
            (select max(s.updated_at) from auth.sessions s where s.user_id = u.id),
            (select max(e.updated_at) from public.entries e where e.user_id = u.id),
            (select max(c.granted_at) from public.consents c where c.user_id = u.id),
            (select max(st.updated_at) from public.user_settings st where st.user_id = u.id)
          ) < p_now - interval '24 months'
  loop
    perform private.erase_user(v_user);
  end loop;
end $$;
revoke execute on function public.purge_old(timestamptz) from public, anon, authenticated;
grant execute on function public.purge_old(timestamptz) to service_role;
