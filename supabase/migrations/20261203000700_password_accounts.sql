-- Email and password sign-in kept in Rasa's own tables (D29), next to Google sign-in through Supabase Auth.
--
-- The password is checked by the API, never by Supabase Auth: private.password_accounts holds the address the person
-- signs in with and a scrypt hash. Each password account has its own auth.users row under a placeholder address
-- (pw-<uuid>@users.rasa.invalid) that never receives mail. The API turns a correct password into an ordinary Supabase
-- session for that row (admin magic link, verified on the server; no email is sent), so RLS, sync, consent and account
-- deletion work unchanged. Because the auth.users address is a placeholder, a password account is never merged with a
-- Google account that has the same address: without email verification, merging would let anyone who registers
-- someone else's address read that person's data once they sign in with Google.
--
-- Failed sign-ins are counted per address and per network address, both stored only as keyed hashes made by the API,
-- and dropped after a day. Idempotent: safe to re-run.

create table if not exists private.password_accounts (
  user_id        uuid        primary key references auth.users (id) on delete cascade,
  email          text        not null unique check (char_length(email) between 3 and 254 and email = lower(email)),
  auth_email     text        not null unique check (auth_email ~ '^pw-[0-9a-f-]{36}@users\.rasa\.invalid$'),
  password_hash  text        not null check (password_hash ~ '^scrypt\$' and char_length(password_hash) <= 300),
  created_at     timestamptz not null default clock_timestamp(),
  updated_at     timestamptz not null default clock_timestamp()
);

create table if not exists private.login_throttle (
  key           text        primary key check (char_length(key) <= 100),
  failures      int         not null default 0,
  window_start  timestamptz not null default clock_timestamp()
);

revoke all on private.password_accounts, private.login_throttle from public, anon, authenticated;

-- A new account. 'email_taken' when the address already has a password account (also for a concurrent registration).
create or replace function public.password_account_create(p_user uuid, p_email text, p_auth_email text, p_hash text) returns text
language plpgsql volatile security definer set search_path = '' as $$
begin
  insert into private.password_accounts (user_id, email, auth_email, password_hash)
    values (p_user, lower(p_email), p_auth_email, p_hash)
    on conflict do nothing;
  return case when found then 'ok' else 'email_taken' end;
end $$;

create or replace function public.password_account_get(p_email text)
returns table (user_id uuid, auth_email text, password_hash text)
language sql stable security definer set search_path = '' as $$
  select a.user_id, a.auth_email, a.password_hash from private.password_accounts a where a.email = lower(p_email)
$$;

create or replace function public.password_account_of(p_user uuid)
returns table (email text, auth_email text, password_hash text)
language sql stable security definer set search_path = '' as $$
  select a.email, a.auth_email, a.password_hash from private.password_accounts a where a.user_id = p_user
$$;

create or replace function public.password_account_set_hash(p_user uuid, p_hash text) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
begin
  update private.password_accounts set password_hash = p_hash, updated_at = clock_timestamp() where user_id = p_user;
  return found;
end $$;

-- Throttle: every key must be under its limit of failures in the current 15-minute window.
create or replace function public.login_attempt_allowed(p_keys text[], p_limits int[], p_now timestamptz) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (
    select 1 from unnest(p_keys, p_limits) as k(key, lim)
    join private.login_throttle t on t.key = k.key
    where t.window_start > p_now - interval '15 minutes' and t.failures >= k.lim)
$$;

create or replace function public.login_attempt_failed(p_keys text[], p_now timestamptz) returns void
language sql volatile security definer set search_path = '' as $$
  insert into private.login_throttle as t (key, failures, window_start)
    select k, 1, p_now from unnest(p_keys) as k
  on conflict (key) do update
    set failures = case when t.window_start > p_now - interval '15 minutes' then t.failures + 1 else 1 end,
        window_start = case when t.window_start > p_now - interval '15 minutes' then t.window_start else p_now end
$$;

create or replace function public.login_attempt_clear(p_key text) returns void
language sql volatile security definer set search_path = '' as $$
  delete from private.login_throttle where key = p_key
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.password_account_create(uuid, text, text, text)', 'public.password_account_get(text)',
    'public.password_account_of(uuid)', 'public.password_account_set_hash(uuid, text)',
    'public.login_attempt_allowed(text[], int[], timestamptz)', 'public.login_attempt_failed(text[], timestamptz)',
    'public.login_attempt_clear(text)']
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

create or replace function private.purge_login_throttle_at(p_now timestamptz) returns void
language sql volatile security definer set search_path = '' as $$
  delete from private.login_throttle where window_start < p_now - interval '1 day'
$$;
revoke all on function private.purge_login_throttle_at(timestamptz) from public, anon, authenticated;
select cron.schedule('rasa-purge-throttle', '41 3 * * *', 'select private.purge_login_throttle_at(now())');

-- The erasure proof counts the password account too (it goes with auth.users through the cascade).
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
    'password_accounts',  (select count(*) from private.password_accounts where user_id = p_user),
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
