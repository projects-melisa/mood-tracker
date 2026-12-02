-- Round 1 (D19): password sign-in is refused at token issue, and new objects are deny-by-default.

-- Custom Access Token Hook. Rasa signs in with an emailed code or link only. Without this, the email provider also
-- accepts grant_type=password, and a stolen access token could plant a password (PUT /auth/v1/user) for persistence.
-- The hook runs whenever Auth issues a token; it rejects authentication_method = 'password' and passes everything
-- else (otp, magiclink, token_refresh, ...) through untouched. Enabled by [auth.hook.custom_access_token] in
-- supabase/config.toml. Lives in `private` so PostgREST does not expose it; only supabase_auth_admin may run it.
create or replace function private.custom_access_token_hook(event jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  if event->>'authentication_method' = 'password' then
    return jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'password_login_disabled'));
  end if;
  return event;
end $$;
revoke all on function private.custom_access_token_hook(jsonb) from public, anon, authenticated;
grant usage on schema private to supabase_auth_admin;
grant execute on function private.custom_access_token_hook(jsonb) to supabase_auth_admin;

-- Objects created later in public start with no access for the client roles (appsec F11.1); migrations grant what
-- they need. The second block covers the other role that creates objects in Supabase, where this role may not.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
do $$
begin
  alter default privileges for role supabase_admin in schema public revoke all on tables from anon, authenticated;
  alter default privileges for role supabase_admin in schema public revoke all on functions from anon, authenticated;
  alter default privileges for role supabase_admin in schema public revoke all on sequences from anon, authenticated;
exception when insufficient_privilege then
  null;
end $$;
