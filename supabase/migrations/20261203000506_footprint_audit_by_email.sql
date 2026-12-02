-- Round 3d. Two changes: (1) privacy review P-7, (2) code review N4 (D25 changed): the global tripwire also refuses
-- edits that add bytes. Part 1: account_footprint counts audit log rows with the same three criteria erase_user deletes
-- by: actor_id, traits.user_id and the account's email (payload.actor_username, case-insensitive). The email is read from
-- auth.users while the account exists. After the account is erased it can no longer be looked up, so a caller that wants
-- the proof "0 rows" to cover the email criterion passes the address it knew (p_email). Signature widened with a default,
-- so existing calls with only p_user keep working.
drop function if exists public.account_footprint(uuid);
create or replace function public.account_footprint(p_user uuid, p_email text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_email text := lower(coalesce(p_email, (select u.email from auth.users u where u.id = p_user)));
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
                            where payload->>'actor_id' = p_user::text
                               or payload->'traits'->>'user_id' = p_user::text
                               or (v_email is not null and lower(payload->>'actor_username') = v_email)));
end $$;
revoke execute on function public.account_footprint(uuid, text) from public, anon, authenticated;
grant execute on function public.account_footprint(uuid, text) to service_role;

-- Part 2 (N4): sync_entries as in 0504 (consent, rate limit, per-user quota unchanged), with the global tripwire now
-- refusing a batch that raises the user's live rows or live bytes while the project total is over the limit.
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
  -- Global tripwire (D25, changed by N4): all accounts together must not fill the project's database. While it is
  -- tripped, a batch is refused when it raises the user's live rows OR live bytes (a new entry, or an edit that makes a
  -- row bigger). Deletes and edits that do not add bytes pass, so a full project can still be tidied up.
  if a_n > b_n or a_bytes > b_bytes then
    select coalesce(sum(q.bytes), 0) + 200 * coalesce(sum(q.d), 0) into v_total from private.entry_quota q;
    if v_total > private.global_quota_limit() then
      raise exception 'entry_quota' using errcode = '54000', hint = 'global';
    end if;
  end if;

  return query select * from public.entries e where e.user_id = v_uid and e.id = any(v_ids);
end $$;
revoke execute on function public.sync_entries(jsonb) from public, anon, authenticated;
grant execute on function public.sync_entries(jsonb) to authenticated;
