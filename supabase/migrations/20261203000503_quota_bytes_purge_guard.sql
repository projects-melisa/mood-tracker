-- Round 2 (D22): quotas count live rows and bytes, purge guard in the database, default privileges for functions,
-- instant-based reminder window, forget_my_data erases the per-user counters. Applied migrations are untouched.

-- ---------------------------------------------------------------------------------------------------------------
-- Per-user quota: live rows, live bytes, tombstones.
--   n      live rows            limit 20,000 (about ten check-ins a day for five years)
--   bytes  live content bytes   limit 20 MiB  (private.entry_bytes: 100 bytes per row + UTF-8 length of the note and of
--                               every emotion and tag, 4 bytes each for array overhead)
--   d      tombstone rows       limit 40,000  (a tombstone is ~130 bytes; they are purged after 30 days, and the limit
--                               stops "insert a million tombstones" from being a way around the other two)
-- A live row that becomes a tombstone moves from n/bytes to d. Counters are kept by statement-level triggers and checked
-- once at the end of sync_entries, on the NET effect of the batch: a batch that deletes as much as it adds passes at the
-- limit, and a batch that does not raise a counter above its limit is never refused.
-- ---------------------------------------------------------------------------------------------------------------
alter table private.entry_quota add column if not exists bytes bigint not null default 0;
alter table private.entry_quota add column if not exists d     int    not null default 0;

create or replace function private.entry_bytes(p_note text, p_emotions text[], p_tags text[]) returns bigint
language sql immutable set search_path = '' as $$
  select 100 + octet_length(coalesce(p_note, ''))
       + coalesce((select sum(octet_length(x) + 4) from unnest(p_emotions) as x), 0)
       + coalesce((select sum(octet_length(x) + 4) from unnest(p_tags) as x), 0)
$$;
revoke all on function private.entry_bytes(text, text[], text[]) from public, anon, authenticated;

delete from private.entry_quota;
insert into private.entry_quota (user_id, n, bytes, d)
select e.user_id,
       count(*) filter (where e.deleted_at is null),
       coalesce(sum(private.entry_bytes(e.note, e.emotions, e.tags)) filter (where e.deleted_at is null), 0),
       count(*) filter (where e.deleted_at is not null)
from public.entries e group by e.user_id;

create or replace function private.entries_quota_ins() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into private.entry_quota as q (user_id, n, bytes, d)
  select r.user_id,
         count(*) filter (where r.deleted_at is null),
         coalesce(sum(private.entry_bytes(r.note, r.emotions, r.tags)) filter (where r.deleted_at is null), 0),
         count(*) filter (where r.deleted_at is not null)
  from new_rows r group by r.user_id
  on conflict (user_id) do update set n = q.n + excluded.n, bytes = q.bytes + excluded.bytes, d = q.d + excluded.d;
  return null;
end $$;
revoke all on function private.entries_quota_ins() from public, anon, authenticated;

create or replace function private.entries_quota_upd() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  with x as (
    select w.user_id,
           sum((w.deleted_at is null)::int - (o.deleted_at is null)::int) as dn,
           sum(case when w.deleted_at is null then private.entry_bytes(w.note, w.emotions, w.tags) else 0 end
             - case when o.deleted_at is null then private.entry_bytes(o.note, o.emotions, o.tags) else 0 end) as db,
           sum((w.deleted_at is not null)::int - (o.deleted_at is not null)::int) as dd
    from old_rows o join new_rows w on w.user_id = o.user_id and w.id = o.id
    group by w.user_id)
  update private.entry_quota q
     set n = greatest(q.n + x.dn, 0), bytes = greatest(q.bytes + x.db, 0), d = greatest(q.d + x.dd, 0)
    from x where q.user_id = x.user_id;
  return null;
end $$;
revoke all on function private.entries_quota_upd() from public, anon, authenticated;

create or replace function private.entries_quota_del() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  with x as (
    select r.user_id,
           count(*) filter (where r.deleted_at is null) as dn,
           coalesce(sum(private.entry_bytes(r.note, r.emotions, r.tags)) filter (where r.deleted_at is null), 0) as db,
           count(*) filter (where r.deleted_at is not null) as dd
    from old_rows r group by r.user_id)
  update private.entry_quota q
     set n = greatest(q.n - x.dn, 0), bytes = greatest(q.bytes - x.db, 0), d = greatest(q.d - x.dd, 0)
    from x where q.user_id = x.user_id;
  return null;
end $$;
revoke all on function private.entries_quota_del() from public, anon, authenticated;

drop trigger if exists entries_quota_upd on public.entries;
create trigger entries_quota_upd after update on public.entries
  referencing old table as old_rows new table as new_rows for each statement execute function private.entries_quota_upd();

-- sync_entries as in 0500, with the quota checked on the net effect of the batch.
-- Errors the client maps: 54000 entry_quota (hint rows | bytes | tombstones), P0001 sync_rate_limited, 42501, 22023.
create or replace function public.sync_entries(p_rows jsonb) returns setof public.entries
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid()); v_ids uuid[]; v_calls int;
  b_n int; b_bytes bigint; b_d int; a_n int; a_bytes bigint; a_d int;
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

  select coalesce(q.n, 0), coalesce(q.bytes, 0), coalesce(q.d, 0) into b_n, b_bytes, b_d
  from (select 1) one left join private.entry_quota q on q.user_id = v_uid;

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

  select coalesce(q.n, 0), coalesce(q.bytes, 0), coalesce(q.d, 0) into a_n, a_bytes, a_d
  from (select 1) one left join private.entry_quota q on q.user_id = v_uid;
  if a_n > 20000 and a_n > b_n then
    raise exception 'entry_quota' using errcode = '54000', hint = 'rows';
  end if;
  if a_bytes > 20971520 and a_bytes > b_bytes then
    raise exception 'entry_quota' using errcode = '54000', hint = 'bytes';
  end if;
  if a_d > 40000 and a_d > b_d then
    raise exception 'entry_quota' using errcode = '54000', hint = 'tombstones';
  end if;

  return query select * from public.entries e where e.user_id = v_uid and e.id = any(v_ids);
end $$;
revoke execute on function public.sync_entries(jsonb) from public, anon, authenticated;
grant execute on function public.sync_entries(jsonb) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- forget_my_data also erases the per-user counters (timestamps and counts only). Deleting push_test_state does let a
-- user reset the 60 s test-push limit, but only by erasing everything else first and then consenting again, which
-- give_consent caps at 20 per 24 h; the limit protects the user's own devices from the user, so that is acceptable.
-- ---------------------------------------------------------------------------------------------------------------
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
  delete from private.push_test_state where user_id = v_uid;
  delete from private.sync_rate where user_id = v_uid;
  delete from private.entry_quota where user_id = v_uid;
end $$;
revoke execute on function public.forget_my_data() from public, anon, authenticated;
grant execute on function public.forget_my_data() to authenticated;

create or replace function public.account_footprint(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  return jsonb_build_object(
    'entries',            (select count(*) from public.entries where user_id = p_user),
    'user_settings',      (select count(*) from public.user_settings where user_id = p_user),
    'consents',           (select count(*) from public.consents where user_id = p_user),
    'push_subscriptions', (select count(*) from public.push_subscriptions where user_id = p_user),
    'reminder_log',       (select count(*) from public.reminder_log where user_id = p_user),
    'entry_quota',        (select count(*) from private.entry_quota where user_id = p_user),
    'sync_rate',          (select count(*) from private.sync_rate where user_id = p_user),
    'push_test_state',    (select count(*) from private.push_test_state where user_id = p_user),
    'auth_users',         (select count(*) from auth.users where id = p_user),
    'auth_sessions',      (select count(*) from auth.sessions where user_id = p_user),
    'auth_identities',    (select count(*) from auth.identities where user_id = p_user),
    'auth_refresh_tokens', (select count(*) from auth.refresh_tokens where user_id = p_user::text),
    'auth_audit_log',     (select count(*) from auth.audit_log_entries
                            where payload->>'actor_id' = p_user::text or payload->'traits'->>'user_id' = p_user::text));
end $$;
revoke execute on function public.account_footprint(uuid) from public, anon, authenticated;
grant execute on function public.account_footprint(uuid) to service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- purge_old(p_now): a clock more than a minute ahead is refused while any account that is not @rasa.test exists. The
-- check and the purge share one transaction, and the accounts table is locked against sign-ups in between. The
-- parameterless purge_old() that cron runs is unchanged.
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.purge_old(p_now timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_now > clock_timestamp() + interval '1 minute' then
    lock table auth.users in share mode;
    if exists (select 1 from auth.users u where u.email is null or lower(u.email) !~ '@rasa\.test$') then
      raise exception 'purge_future_refused' using errcode = 'P0001';
    end if;
  end if;
  perform private.purge_old_at(p_now);
end $$;
revoke execute on function public.purge_old(timestamptz) from public, anon, authenticated;
grant execute on function public.purge_old(timestamptz) to service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- Functions created later are not executable by PUBLIC (and so not by anon or authenticated) unless a migration grants
-- it. 0502 removed the Supabase per-schema grants; PostgreSQL's own default (EXECUTE to PUBLIC) needs this global form.
-- ---------------------------------------------------------------------------------------------------------------
alter default privileges for role postgres revoke execute on functions from public;
do $$
begin
  alter default privileges for role supabase_admin revoke execute on functions from public;
exception when insufficient_privilege then
  null;
end $$;

-- Operator self-check: adds who can execute public functions and whether new functions are public by default.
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
    'public_functions_executable_by_anon',
      (select coalesce(jsonb_agg(f.proname order by f.proname), '[]'::jsonb)
       from pg_catalog.pg_proc f
       where f.pronamespace = 'public'::regnamespace and has_function_privilege('anon', f.oid, 'execute')),
    'public_functions_executable_by_authenticated',
      (select coalesce(jsonb_agg(f.proname order by f.proname), '[]'::jsonb)
       from pg_catalog.pg_proc f
       where f.pronamespace = 'public'::regnamespace and has_function_privilege('authenticated', f.oid, 'execute')),
    'new_functions_public_execute_by_default',
      (not exists (select 1 from pg_catalog.pg_default_acl d
                   where d.defaclrole = 'postgres'::regrole and d.defaclnamespace = 0 and d.defaclobjtype = 'f')
       or exists (select 1 from pg_catalog.pg_default_acl d
                  where d.defaclrole = 'postgres'::regrole and d.defaclnamespace = 0 and d.defaclobjtype = 'f'
                    and d.defaclacl::text ~ '(^\{|,)=X/')),
    'authenticated_statement_timeout',
      (select split_part(cfg, '=', 2)
       from pg_catalog.pg_db_role_setting s
       join pg_catalog.pg_roles r on r.oid = s.setrole
       cross join lateral unnest(s.setconfig) as cfg
       where r.rolname = 'authenticated' and cfg like 'statement_timeout=%' limit 1))
$$;
revoke execute on function public.schema_audit() from public, anon, authenticated;
grant execute on function public.schema_audit() to service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- Reminder window on instants, not wall-clock time (t08 F4). A slot is due when the instant it falls on is within
-- p_window before p_now. On the night clocks go forward, a run that is a few minutes late still finds 01:55 (the wall
-- clock would show an hour has passed). Nonexistent local times are still skipped and the log key still de-duplicates a
-- repeated autumn hour.
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.claim_due_reminders(
  p_now timestamptz default clock_timestamp(), p_window interval default '10 minutes', p_limit int default 1000)
returns table (user_id uuid, lang text, local_date date, slot text)
language sql volatile security definer set search_path = '' as $$
  with cand as (
    select s.user_id, s.lang, s.tz, s.skip_if_logged, d.local_date, t.slot,
           d.local_date + t.slot::time as slot_local
    from public.user_settings s
    cross join lateral unnest(s.reminder_times) as t(slot)
    cross join lateral (values ((p_now at time zone s.tz)::date), ((p_now at time zone s.tz)::date - 1)) as d(local_date)
    where cardinality(s.reminder_times) > 0
      and exists (select 1 from public.push_subscriptions p where p.user_id = s.user_id)
      and private.consent_active(s.user_id)
  ), due as (
    select c.user_id, c.local_date, c.slot, c.tz, (c.slot_local at time zone c.tz) as slot_at,
           (c.skip_if_logged and c.slot >= '12:00' and exists (
              select 1 from public.entries e
              where e.user_id = c.user_id and e.deleted_at is null
                and e.ts >= (c.local_date::timestamp at time zone c.tz)
                and e.ts <  ((c.local_date + 1)::timestamp at time zone c.tz))) as skip
    from cand c
    where (c.slot_local at time zone c.tz) <= p_now and (c.slot_local at time zone c.tz) > p_now - p_window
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
