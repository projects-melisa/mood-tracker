-- Round 1 (D19): push registration and test in one locked DB operation, fair and DST-safe reminder claims,
-- parameterless purge for cron. Additive / create-or-replace; applied migrations are untouched.

-- One endpoint registration, atomically: the user lock, the consent re-check and the upsert happen in one transaction,
-- so a registration cannot re-create a row after forget_my_data() (Codex #1). An endpoint already held by another user
-- moves only when that row's p256dh and auth are identical, i.e. the same browser switching accounts; otherwise
-- endpoint_not_allowed (appsec F5). Service role only; the API passes the user id from the verified JWT.
-- Errors (message): consent_required 42501 | endpoint_not_allowed 22023 | subscription_limit P0001 (device-limit trigger).
create or replace function public.register_push_subscription(p_user uuid, p_endpoint text, p_p256dh text, p_auth text)
returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare v_id uuid;
begin
  if p_user is null then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  perform private.lock_user(p_user);
  if not private.consent_active(p_user) then
    raise exception 'consent_required' using errcode = '42501';
  end if;
  if p_endpoint is null or char_length(p_endpoint) > 1024 or not private.push_endpoint_allowed(p_endpoint) then
    raise exception 'endpoint_not_allowed' using errcode = '22023';
  end if;

  insert into public.push_subscriptions as s (user_id, endpoint, p256dh, auth, failure_count)
  values (p_user, p_endpoint, p_p256dh, p_auth, 0)
  on conflict (endpoint) do update set
    user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, failure_count = 0
  where s.user_id = excluded.user_id or (s.p256dh = excluded.p256dh and s.auth = excluded.auth)
  returning s.id into v_id;

  if v_id is null then
    raise exception 'endpoint_not_allowed' using errcode = '22023';
  end if;
  return v_id;
end $$;
revoke execute on function public.register_push_subscription(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.register_push_subscription(uuid, text, text, text) to service_role;

-- Test-push rate limit per user (not per subscription row), so unsubscribe and resubscribe do not reset it (Codex #3).
create table if not exists private.push_test_state (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  last_test_at timestamptz not null
);
revoke all on private.push_test_state from public, anon, authenticated;

-- Looks up the caller's subscription for the endpoint, checks consent and the 60 s limit, and claims the slot, all
-- under the user lock. Returns {result: ok | consent_required | not_found | rate_limited} and, when ok, the target
-- and the user's language for the message.
create or replace function public.claim_push_test(p_user uuid, p_endpoint text, p_now timestamptz) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_sub public.push_subscriptions%rowtype; v_last timestamptz; v_lang text;
begin
  perform private.lock_user(p_user);
  if not private.consent_active(p_user) then
    return jsonb_build_object('result', 'consent_required');
  end if;
  select * into v_sub from public.push_subscriptions s where s.user_id = p_user and s.endpoint = p_endpoint;
  if not found then
    return jsonb_build_object('result', 'not_found');
  end if;
  select t.last_test_at into v_last from private.push_test_state t where t.user_id = p_user;
  if v_last is not null and p_now - v_last < interval '60 seconds' then
    return jsonb_build_object('result', 'rate_limited');
  end if;
  insert into private.push_test_state as t (user_id, last_test_at) values (p_user, p_now)
  on conflict (user_id) do update set last_test_at = excluded.last_test_at;
  select us.lang into v_lang from public.user_settings us where us.user_id = p_user;
  return jsonb_build_object('result', 'ok', 'id', v_sub.id, 'endpoint', v_sub.endpoint,
                            'p256dh', v_sub.p256dh, 'auth', v_sub.auth, 'lang', coalesce(v_lang, 'en'));
end $$;
revoke execute on function public.claim_push_test(uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.claim_push_test(uuid, text, timestamptz) to service_role;

-- Reminder claims (§5.2). Changes from 0300:
--   * slots already in reminder_log are excluded BEFORE the limit, so small repeated limits drain every candidate
--     exactly once instead of re-reading the same claimed rows forever (Codex #7);
--   * oldest first (by the instant the slot falls on, then user and slot), so a backlog is served in order;
--   * a local time that does not exist (spring-forward gap) is skipped: it converts to an instant whose wall time
--     differs, so the round trip does not return the same time (Codex #8). A repeated hour (fall back) fires once,
--     the log key being (local date, slot).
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
      and private.consent_active(s.user_id)
  ), due as (
    select c.user_id, c.local_date, c.slot, c.slot_local, c.tz,
           (c.skip_if_logged and c.slot >= '12:00' and exists (
              select 1 from public.entries e
              where e.user_id = c.user_id and e.deleted_at is null
                and e.ts >= (c.local_date::timestamp at time zone c.tz)
                and e.ts <  ((c.local_date + 1)::timestamp at time zone c.tz))) as skip
    from cand c
    where c.slot_local <= c.now_local and c.slot_local > c.now_local - p_window
      and ((c.slot_local at time zone c.tz) at time zone c.tz) = c.slot_local
      and not exists (select 1 from public.reminder_log r
                      where r.user_id = c.user_id and r.local_date = c.local_date and r.slot = c.slot)
    order by (c.slot_local at time zone c.tz), c.user_id, c.slot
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

-- Retention job. The logic lives in private.purge_old_at(); the public wrappers are service role only:
--   public.purge_old()          what cron runs (always "now")
--   public.purge_old(p_now)     lets the integration tests look into the future; no default, so cron cannot reach it
create or replace function private.purge_old_at(p_now timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid;
begin
  delete from public.entries where deleted_at is not null and updated_at < p_now - interval '30 days';
  delete from public.reminder_log where claimed_at < p_now - interval '7 days';
  delete from public.push_subscriptions where coalesce(last_success_at, created_at) < p_now - interval '90 days';
  delete from private.sync_rate where window_start < p_now - interval '1 day';
  delete from private.push_test_state where last_test_at < p_now - interval '1 day';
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
revoke all on function private.purge_old_at(timestamptz) from public, anon, authenticated;

drop function if exists public.purge_old(timestamptz);
create function public.purge_old(p_now timestamptz) returns void
language sql security definer set search_path = '' as $$ select private.purge_old_at(p_now) $$;
revoke execute on function public.purge_old(timestamptz) from public, anon, authenticated;
grant execute on function public.purge_old(timestamptz) to service_role;

create or replace function public.purge_old() returns void
language sql security definer set search_path = '' as $$ select private.purge_old_at(clock_timestamp()) $$;
revoke execute on function public.purge_old() from public, anon, authenticated;
grant execute on function public.purge_old() to service_role;

-- Operator self-check. Adds what round 1 relies on: the client role's privileges and policies on entries (read only)
-- and its statement timeout (the pull cursor relies on it being <= 60 s).
create or replace function public.schema_audit() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'tables_without_rls', (select coalesce(jsonb_agg(c.relname order by c.relname), '[]'::jsonb)
                           from pg_catalog.pg_class c
                           where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relrowsecurity),
    'columns', (select coalesce(jsonb_object_agg(t.table_name, t.cols), '{}'::jsonb)
                from (select table_name, jsonb_agg(column_name order by ordinal_position) as cols
                      from information_schema.columns where table_schema = 'public' group by table_name) t),
    'entries_client_privileges',
      (select coalesce(jsonb_agg(g.privilege_type order by g.privilege_type), '[]'::jsonb)
       from information_schema.role_table_grants g
       where g.table_schema = 'public' and g.table_name = 'entries' and g.grantee = 'authenticated'),
    'entries_policies',
      (select coalesce(jsonb_agg(p.cmd order by p.cmd), '[]'::jsonb)
       from pg_catalog.pg_policies p where p.schemaname = 'public' and p.tablename = 'entries'),
    'authenticated_statement_timeout',
      (select split_part(cfg, '=', 2)
       from pg_catalog.pg_db_role_setting s
       join pg_catalog.pg_roles r on r.oid = s.setrole
       cross join lateral unnest(s.setconfig) as cfg
       where r.rolname = 'authenticated' and cfg like 'statement_timeout=%' limit 1))
$$;
revoke execute on function public.schema_audit() from public, anon, authenticated;
grant execute on function public.schema_audit() to service_role;
