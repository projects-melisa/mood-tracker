-- Reminders without an account (D26). A push device is one browser's push subscription plus the reminder settings it
-- needs on the server: times, time zone, "skip if logged", and only while that is on, the local date of the last check-in.
-- No user id: the device is the unit. The API is the only writer (service role), and the browser proves it owns a row
-- with the subscription's `auth` secret, which only the browser and this server know (the push service never sees it).
-- The account-based push tables and functions from 0100-0503 stay in place, unused by the app from this release on.
-- Idempotent: safe to re-run.

create table if not exists public.push_devices (
  id               uuid        primary key default gen_random_uuid(),
  endpoint         text        not null unique check (char_length(endpoint) <= 1024 and private.push_endpoint_allowed(endpoint)),
  p256dh           text        not null check (char_length(p256dh) between 80 and 102),
  auth             text        not null check (char_length(auth) between 16 and 34),
  tz               text        not null default 'UTC' check (char_length(tz) <= 64),
  reminder_times   text[]      not null default '{}' check (cardinality(reminder_times) <= 6 and private.valid_hhmm_array(reminder_times)),
  skip_if_logged   boolean     not null default false,
  last_checkin     date,
  failure_count    int         not null default 0,
  last_success_at  timestamptz,
  last_test_at     timestamptz,
  created_at       timestamptz not null default clock_timestamp(),
  updated_at       timestamptz not null default clock_timestamp()
);

create table if not exists public.device_reminder_log (
  device_id   uuid        not null references public.push_devices (id) on delete cascade,
  local_date  date        not null,
  slot        text        not null,
  status      text        not null check (status in ('claimed', 'skipped')),
  claimed_at  timestamptz not null default clock_timestamp(),
  primary key (device_id, local_date, slot)
);

alter table public.push_devices enable row level security;
alter table public.device_reminder_log enable row level security;
revoke all on public.push_devices, public.device_reminder_log from anon, authenticated;
grant all on public.push_devices, public.device_reminder_log to service_role;

-- How many devices the project holds at most. A registration past it is refused (subscription_limit), so a flood of
-- registrations cannot grow the database without bound.
create or replace function private.push_device_cap() returns int language sql immutable as $$ select 20000 $$;
revoke all on function private.push_device_cap() from public, anon, authenticated;

-- Register a device or update its settings. One locked operation:
--   * an endpoint already stored is only updated when the caller presents the same browser keys (else 'forbidden');
--   * a new endpoint is only stored below the cap;
--   * an unknown time zone, bad times, or a last check-in date far from today is a bad request, so the reminder claim
--     can never fail on a stored value.
create or replace function public.register_push_device(
  p_endpoint text, p_p256dh text, p_auth text, p_tz text, p_times text[], p_skip boolean, p_last_checkin date)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_row public.push_devices%rowtype; v_id uuid;
begin
  if p_endpoint is null or char_length(p_endpoint) > 1024 or not private.push_endpoint_allowed(p_endpoint) then
    return jsonb_build_object('result', 'endpoint_not_allowed');
  end if;
  if p_p256dh is null or p_auth is null or p_skip is null
     or p_tz is null or char_length(p_tz) > 64 or not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = p_tz)
     or p_times is null or cardinality(p_times) > 6 or not private.valid_hhmm_array(p_times)
     or (p_last_checkin is not null and (p_last_checkin < current_date - 400 or p_last_checkin > current_date + 2)) then
    return jsonb_build_object('result', 'bad_request');
  end if;

  select * into v_row from public.push_devices d where d.endpoint = p_endpoint for update;
  if found then
    if v_row.auth <> p_auth or v_row.p256dh <> p_p256dh then
      return jsonb_build_object('result', 'forbidden');
    end if;
    update public.push_devices d
      set tz = p_tz, reminder_times = p_times, skip_if_logged = p_skip,
          last_checkin = case when p_skip then p_last_checkin end, updated_at = clock_timestamp()
      where d.id = v_row.id;
    return jsonb_build_object('result', 'ok', 'id', v_row.id, 'created', false);
  end if;

  perform pg_advisory_xact_lock(hashtext('rasa.push_devices.cap'));
  if (select count(*) from public.push_devices) >= private.push_device_cap() then
    return jsonb_build_object('result', 'subscription_limit');
  end if;
  insert into public.push_devices (endpoint, p256dh, auth, tz, reminder_times, skip_if_logged, last_checkin)
    values (p_endpoint, p_p256dh, p_auth, p_tz, p_times, p_skip, case when p_skip then p_last_checkin end)
    on conflict (endpoint) do nothing
    returning id into v_id;
  if v_id is null then
    return jsonb_build_object('result', 'forbidden'); -- registered by a concurrent call a moment ago
  end if;
  return jsonb_build_object('result', 'ok', 'id', v_id, 'created', true);
end $$;
revoke execute on function public.register_push_device(text, text, text, text, text[], boolean, date) from public, anon, authenticated;
grant execute on function public.register_push_device(text, text, text, text, text[], boolean, date) to service_role;

-- Test push: owner check and a 60 s limit per device in one locked operation.
create or replace function public.claim_push_device_test(p_endpoint text, p_auth text, p_now timestamptz) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare v_row public.push_devices%rowtype;
begin
  select * into v_row from public.push_devices d where d.endpoint = p_endpoint and d.auth = p_auth for update;
  if not found then return jsonb_build_object('result', 'not_found'); end if;
  if v_row.last_test_at is not null and v_row.last_test_at > p_now - interval '60 seconds' then
    return jsonb_build_object('result', 'rate_limited');
  end if;
  update public.push_devices d set last_test_at = p_now where d.id = v_row.id;
  return jsonb_build_object('result', 'ok', 'id', v_row.id, 'endpoint', v_row.endpoint, 'p256dh', v_row.p256dh, 'auth', v_row.auth);
end $$;
revoke execute on function public.claim_push_device_test(text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.claim_push_device_test(text, text, timestamptz) to service_role;

-- Due reminders, claimed so each (device, local date, slot) is returned once (at-most-once, as claim_due_reminders).
-- Same window, DST and backlog rules as claim_due_reminders in 0503. A slot from 12:00 is skipped when "skip if logged"
-- is on and the device reported a check-in on that local date. One row per device, even when two slots fall in one run.
create or replace function public.claim_due_device_reminders(
  p_now timestamptz default clock_timestamp(), p_window interval default '10 minutes', p_limit int default 200)
returns table (id uuid, endpoint text, p256dh text, auth text, failure_count int)
language sql volatile security definer set search_path = '' as $$
  with cand as (
    select d.id, d.tz, d.skip_if_logged, d.last_checkin, l.local_date, t.slot,
           l.local_date + t.slot::time as slot_local
    from public.push_devices d
    cross join lateral unnest(d.reminder_times) as t(slot)
    cross join lateral (values ((p_now at time zone d.tz)::date), ((p_now at time zone d.tz)::date - 1)) as l(local_date)
    where cardinality(d.reminder_times) > 0
  ), due as (
    select c.id, c.local_date, c.slot,
           (c.skip_if_logged and c.slot >= '12:00' and c.last_checkin is not null and c.last_checkin >= c.local_date) as skip
    from cand c
    where (c.slot_local at time zone c.tz) <= p_now and (c.slot_local at time zone c.tz) > p_now - p_window
      and ((c.slot_local at time zone c.tz) at time zone c.tz) = c.slot_local
      and not exists (select 1 from public.device_reminder_log r
                      where r.device_id = c.id and r.local_date = c.local_date and r.slot = c.slot)
    order by (c.slot_local at time zone c.tz), c.id, c.slot
    limit p_limit
  ), ins as (
    insert into public.device_reminder_log as r (device_id, local_date, slot, status)
    select due.id, due.local_date, due.slot, case when due.skip then 'skipped' else 'claimed' end from due
    on conflict do nothing
    returning r.device_id, r.status
  )
  select d.id, d.endpoint, d.p256dh, d.auth, d.failure_count
  from public.push_devices d
  where d.id in (select ins.device_id from ins where ins.status = 'claimed')
$$;
revoke execute on function public.claim_due_device_reminders(timestamptz, interval, int) from public, anon, authenticated;
grant execute on function public.claim_due_device_reminders(timestamptz, interval, int) to service_role;

-- Retention: the claim log for 7 days; a device that has not been delivered to or updated by its app for 90 days.
create or replace function private.purge_push_devices_at(p_now timestamptz) returns void
language sql volatile security definer set search_path = '' as $$
  delete from public.device_reminder_log where claimed_at < p_now - interval '7 days';
  delete from public.push_devices where greatest(coalesce(last_success_at, created_at), updated_at) < p_now - interval '90 days';
$$;
revoke all on function private.purge_push_devices_at(timestamptz) from public, anon, authenticated;

select cron.schedule('rasa-purge-devices', '29 3 * * *', 'select private.purge_push_devices_at(now())');
