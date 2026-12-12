begin;
create table public.user_dashboard_preferences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  role text not null check (role in ('gerencia', 'financeiro', 'vendas')),
  layout_config jsonb not null default '{}' check (jsonb_typeof(layout_config) = 'object'),
  updated_at timestamptz not null default now()
);
alter table public.user_dashboard_preferences enable row level security;
revoke all on public.user_dashboard_preferences from anon, authenticated;
grant select, insert, update on public.user_dashboard_preferences to authenticated;
create policy dashboard_preferences_select on public.user_dashboard_preferences
  for select to authenticated using (user_id = (select auth.uid()));
create policy dashboard_preferences_insert on public.user_dashboard_preferences
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy dashboard_preferences_update on public.user_dashboard_preferences
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
commit;
