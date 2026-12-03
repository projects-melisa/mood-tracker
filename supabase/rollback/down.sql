-- Rollback for supabase/migrations/20261203*.sql (0100-0400, round 1: 0500-0502, round 2: 0503, round 3: 0504, 0505, 0506, D26: 0600, D29: 0700). DESTRUCTIVE: drops every Rasa table and all data in them.
-- Run by hand in the SQL editor, only before there is production data. After launch, fix forward with a new migration.
-- It does not remove auth users, the Vault secrets, or the extensions (other things may use them).

do $$
begin
  if exists (select 1 from cron.job where jobname = 'rasa-reminders') then perform cron.unschedule('rasa-reminders'); end if;
  if exists (select 1 from cron.job where jobname = 'rasa-purge') then perform cron.unschedule('rasa-purge'); end if;
  if exists (select 1 from cron.job where jobname = 'rasa-purge-devices') then perform cron.unschedule('rasa-purge-devices'); end if;
  if exists (select 1 from cron.job where jobname = 'rasa-purge-throttle') then perform cron.unschedule('rasa-purge-throttle'); end if;
end $$;

drop function if exists public.password_account_create(uuid, text, text, text);
drop function if exists public.password_account_get(text);
drop function if exists public.password_account_of(uuid);
drop function if exists public.password_account_set_hash(uuid, text);
drop function if exists public.login_attempt_allowed(text[], int[], timestamptz);
drop function if exists public.login_attempt_failed(text[], timestamptz);
drop function if exists public.login_attempt_clear(text);
drop function if exists private.purge_login_throttle_at(timestamptz);
drop table if exists private.login_throttle;
drop table if exists private.password_accounts;

drop function if exists public.register_push_device(text, text, text, text, text[], boolean, date);
drop function if exists public.claim_push_device_test(text, text, timestamptz);
drop function if exists public.claim_due_device_reminders(timestamptz, interval, int);
drop function if exists private.purge_push_devices_at(timestamptz);
drop function if exists private.push_device_cap();
drop table if exists public.device_reminder_log;
drop table if exists public.push_devices;

drop function if exists private.invoke_reminders();
drop function if exists public.global_quota_usage();
drop function if exists public.set_global_quota_limit(bigint);
drop function if exists public.purge_old();
drop function if exists private.purge_old_at(timestamptz);
drop function if exists public.claim_push_test(uuid, text, timestamptz);
drop function if exists public.register_push_subscription(uuid, text, text, text);
drop function if exists public.consent_active(uuid);
drop function if exists public.purge_old(timestamptz);
drop function if exists public.schema_audit();
drop function if exists public.account_footprint(uuid);
drop function if exists public.account_footprint(uuid, text);
drop function if exists public.delete_account(uuid, uuid);
drop function if exists private.erase_user(uuid);
drop function if exists public.claim_due_reminders(timestamptz, interval, int);
drop function if exists public.forget_my_data();
drop function if exists public.give_consent(int, text, text, boolean, jsonb);
drop function if exists public.sync_entries(jsonb);

drop trigger if exists entries_quota_ins on public.entries;
drop trigger if exists entries_quota_upd on public.entries;
drop trigger if exists entries_quota_del on public.entries;
drop table if exists public.reminder_log;
drop table if exists public.push_subscriptions;
drop table if exists public.consents;
drop table if exists public.user_settings;
drop table if exists public.entries;

drop table if exists private.push_test_state;
drop table if exists private.sync_rate;
drop table if exists private.entry_quota;
drop table if exists private.settings;
drop function if exists private.global_quota_limit();
drop function if exists private.entries_quota_upd();
drop function if exists private.entries_quota_del();
drop function if exists private.entry_bytes(text, text[], text[]);
drop function if exists private.entries_quota_ins();
drop function if exists private.custom_access_token_hook(jsonb);
drop function if exists private.consent_active(uuid);
drop function if exists private.current_consent_version();
drop function if exists private.lock_user(uuid);
drop function if exists private.push_sub_limit();
drop function if exists private.user_settings_before_write();
drop function if exists private.entries_before_write();
drop function if exists private.has_consent();
drop function if exists private.min_consent_version();
drop function if exists private.push_endpoint_allowed(text);
drop function if exists private.short_text_array(text[], int, int);
drop function if exists private.valid_hhmm_array(text[]);
drop schema if exists private;

-- Back to the Supabase defaults for objects created later (0502 revoked them).
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on functions to anon, authenticated;
alter default privileges in schema public grant all on sequences to anon, authenticated;
alter default privileges for role postgres grant execute on functions to public;

delete from supabase_migrations.schema_migrations where version in ('20261203000100', '20261203000200', '20261203000300', '20261203000400',
                                                          '20261203000500', '20261203000501', '20261203000502', '20261203000503', '20261203000504', '20261203000505', '20261203000506',
                                                          '20261203000600', '20261203000700');
