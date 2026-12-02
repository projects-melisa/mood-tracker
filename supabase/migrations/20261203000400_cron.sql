-- Scheduler (ARCHITECTURE.md §5.1). No secret and no URL in this file.
-- Until the operator stores both Vault secrets below, private.invoke_reminders() returns null and does nothing:
--   select vault.create_secret('https://<production-domain>', 'rasa_app_url');
--   select vault.create_secret('<same value as CRON_SECRET in Vercel>', 'rasa_cron_secret');
-- Idempotent: cron.schedule() with an existing job name replaces that job.

create or replace function private.invoke_reminders() returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_url text; v_secret text; v_id bigint;
begin
  select decrypted_secret into v_url    from vault.decrypted_secrets where name = 'rasa_app_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'rasa_cron_secret';
  if v_url is null or v_secret is null then
    return null;
  end if;
  select net.http_post(
    url     := v_url || '/api/cron/reminders',
    body    := jsonb_build_object('scheduled_at', now()),
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_secret),
    timeout_milliseconds := 10000
  ) into v_id;
  return v_id;
end $$;
revoke all on function private.invoke_reminders() from public, anon, authenticated;

select cron.schedule('rasa-reminders', '* * * * *', 'select private.invoke_reminders()');
select cron.schedule('rasa-purge',     '17 3 * * *', 'select public.purge_old()');
