-- Round 3c (appsec r3 S1): restoring the default global quota limit is always allowed.
-- Before: set_global_quota_limit refused every call, null included, once a real account existed, so an override left
-- behind by an interrupted test run would have started production with the tripwire already tripped, and only manual SQL
-- could clear it. Restoring the default can only raise the limit to 300 MiB, so it needs no guard. Lowering the limit
-- keeps the guard (no real account may exist, checked under a share lock on auth.users).
create or replace function public.set_global_quota_limit(p_bytes bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_bytes is null then
    delete from private.settings where key = 'global_quota_bytes';
    return;
  end if;
  lock table auth.users in share mode;
  if exists (select 1 from auth.users u where u.email is null or lower(u.email) !~ '@rasa\.test$') then
    raise exception 'global_limit_override_refused' using errcode = 'P0001';
  end if;
  insert into private.settings as s (key, value) values ('global_quota_bytes', p_bytes)
  on conflict (key) do update set value = excluded.value;
end $$;
revoke execute on function public.set_global_quota_limit(bigint) from public, anon, authenticated;
grant execute on function public.set_global_quota_limit(bigint) to service_role;

-- Operator view: adds `override` (null when nothing is stored in private.settings), so the pre-launch check can see
-- that no test override is left, even one that is not below the default.
create or replace function public.global_quota_usage() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'live_rows',  coalesce(sum(q.n), 0),
    'live_bytes', coalesce(sum(q.bytes), 0),
    'tombstones', coalesce(sum(q.d), 0),
    'used',       coalesce(sum(q.bytes), 0) + 200 * coalesce(sum(q.d), 0),
    'limit',      private.global_quota_limit(),
    'override',   (select s.value from private.settings s where s.key = 'global_quota_bytes'))
  from private.entry_quota q
$$;
revoke execute on function public.global_quota_usage() from public, anon, authenticated;
grant execute on function public.global_quota_usage() to service_role;
