-- Round 3 (D25): global tripwire. New live entries are refused (54000 entry_quota, hint 'global') while the live
-- content bytes of all users plus 200 bytes per tombstone are above 300 MiB. Applied migrations are untouched.

-- The one place the limit lives. The default is 300 MiB: the Free tier has 500 MB, and this leaves room for indexes,
-- heap bloat, auth and logs. private.settings can only LOWER it (least(...)), and only through
-- public.set_global_quota_limit, which refuses to run while any account that is not @rasa.test exists, so it is a test
-- hook, not a way to change production.
create table if not exists private.settings (
  key   text primary key,
  value bigint not null check (value >= 0)
);
revoke all on private.settings from public, anon, authenticated;

create or replace function private.global_quota_limit() returns bigint
language sql stable security definer set search_path = '' as $$
  select least(314572800::bigint, coalesce((select s.value from private.settings s where s.key = 'global_quota_bytes'), 314572800::bigint))
$$;
revoke all on function private.global_quota_limit() from public, anon, authenticated;

-- Operator view (service role): what the tripwire sees. Use it for the database-size alert.
create or replace function public.global_quota_usage() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'live_rows',     coalesce(sum(q.n), 0),
    'live_bytes',    coalesce(sum(q.bytes), 0),
    'tombstones',    coalesce(sum(q.d), 0),
    'used',          coalesce(sum(q.bytes), 0) + 200 * coalesce(sum(q.d), 0),
    'limit',         private.global_quota_limit())
  from private.entry_quota q
$$;
revoke execute on function public.global_quota_usage() from public, anon, authenticated;
grant execute on function public.global_quota_usage() to service_role;

-- Test hook: lowers the limit (null restores the default). Refused while a real account exists, in the same
-- transaction, with the accounts table locked against sign-ups in between (same pattern as purge_old(p_now)).
create or replace function public.set_global_quota_limit(p_bytes bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  lock table auth.users in share mode;
  if exists (select 1 from auth.users u where u.email is null or lower(u.email) !~ '@rasa\.test$') then
    raise exception 'global_limit_override_refused' using errcode = 'P0001';
  end if;
  if p_bytes is null then
    delete from private.settings where key = 'global_quota_bytes';
  else
    insert into private.settings as s (key, value) values ('global_quota_bytes', p_bytes)
    on conflict (key) do update set value = excluded.value;
  end if;
end $$;
revoke execute on function public.set_global_quota_limit(bigint) from public, anon, authenticated;
grant execute on function public.set_global_quota_limit(bigint) to service_role;

-- sync_entries as in 0503, plus the tripwire after the per-user checks.
create or replace function public.sync_entries(p_rows jsonb) returns setof public.entries
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid()); v_ids uuid[]; v_calls int;
  b_n int; b_bytes bigint; b_d int; a_n int; a_bytes bigint; a_d int; v_total bigint;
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
  -- Global tripwire (D25): all accounts together must not fill the project's database. Only a NEW live entry is refused;
  -- deletes and edits always pass, so a full project can still be tidied up. Reads one small row per user.
  if a_n > b_n then
    select coalesce(sum(q.bytes), 0) + 200 * coalesce(sum(q.d), 0) into v_total from private.entry_quota q;
    if v_total > private.global_quota_limit() then
      raise exception 'entry_quota' using errcode = '54000', hint = 'global';
    end if;
  end if;

  return query select * from public.entries e where e.user_id = v_uid and e.id = any(v_ids);
end $$;
revoke execute on function public.sync_entries(jsonb) from public, anon, authenticated;
grant execute on function public.sync_entries(jsonb) to authenticated;
