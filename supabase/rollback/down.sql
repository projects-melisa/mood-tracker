-- Rollback for supabase/migrations/20261203*.sql. DESTRUCTIVE: drops every Rasa table and all data in them.
-- Run by hand in the SQL editor, only before there is production data. After launch, fix forward with a new migration.
-- It does not remove auth users, the Vault secrets, or the extensions (other things may use them).

do $$
begin
  if exists (select 1 from cron.job where jobname = 'rasa-reminders') then perform cron.unschedule('rasa-reminders'); end if;
  if exists (select 1 from cron.job where jobname = 'rasa-purge') then perform cron.unschedule('rasa-purge'); end if;
end $$;

drop function if exists private.invoke_reminders();
drop function if exists public.purge_old(timestamptz);
drop function if exists public.schema_audit();
drop function if exists public.account_footprint(uuid);
drop function if exists public.delete_account(uuid, uuid);
drop function if exists private.erase_user(uuid);
drop function if exists public.claim_due_reminders(timestamptz, interval, int);
drop function if exists public.forget_my_data();
drop function if exists public.give_consent(int, text, text, boolean, jsonb);
drop function if exists public.sync_entries(jsonb);

drop table if exists public.reminder_log;
drop table if exists public.push_subscriptions;
drop table if exists public.consents;
drop table if exists public.user_settings;
drop table if exists public.entries;

drop function if exists private.push_sub_limit();
drop function if exists private.user_settings_before_write();
drop function if exists private.entries_before_write();
drop function if exists private.has_consent();
drop function if exists private.min_consent_version();
drop function if exists private.push_endpoint_allowed(text);
drop function if exists private.short_text_array(text[], int, int);
drop function if exists private.valid_hhmm_array(text[]);
drop schema if exists private;

delete from supabase_migrations.schema_migrations where version in ('20261203000100', '20261203000200', '20261203000300', '20261203000400');
