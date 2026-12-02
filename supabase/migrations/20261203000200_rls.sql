-- Row level security and grants (ARCHITECTURE.md §1.5). Deny by default: anon gets nothing.
-- Idempotent: policies are dropped and recreated.

alter table public.entries            enable row level security;
alter table public.user_settings      enable row level security;
alter table public.consents           enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.reminder_log       enable row level security;

revoke all on public.entries, public.user_settings, public.consents,
              public.push_subscriptions, public.reminder_log from anon, authenticated;
grant select, insert, update, delete on public.entries       to authenticated;
grant select, update, delete         on public.user_settings to authenticated;
grant select                         on public.consents      to authenticated;
-- No endpoint or keys for the client (PR-25); list columns explicitly, select * is refused.
grant select (id, created_at, last_success_at) on public.push_subscriptions to authenticated;
grant all on public.entries, public.user_settings, public.consents, public.push_subscriptions, public.reminder_log to service_role;

drop policy if exists entries_select_own on public.entries;
create policy entries_select_own on public.entries for select to authenticated
  using ((select auth.uid()) = user_id);
drop policy if exists entries_insert_own_consented on public.entries;
create policy entries_insert_own_consented on public.entries for insert to authenticated
  with check ((select auth.uid()) = user_id and (select private.has_consent()));
drop policy if exists entries_update_own_consented on public.entries;
create policy entries_update_own_consented on public.entries for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and (select private.has_consent()));
drop policy if exists entries_delete_own on public.entries;
create policy entries_delete_own on public.entries for delete to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists user_settings_select_own on public.user_settings;
create policy user_settings_select_own on public.user_settings for select to authenticated
  using ((select auth.uid()) = user_id);
drop policy if exists user_settings_update_own_consented on public.user_settings;
create policy user_settings_update_own_consented on public.user_settings for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id and (select private.has_consent()));
drop policy if exists user_settings_delete_own on public.user_settings;
create policy user_settings_delete_own on public.user_settings for delete to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists consents_select_own on public.consents;
create policy consents_select_own on public.consents for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists push_subscriptions_select_own on public.push_subscriptions;
create policy push_subscriptions_select_own on public.push_subscriptions for select to authenticated
  using ((select auth.uid()) = user_id);
