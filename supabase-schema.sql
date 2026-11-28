create table if not exists public.finance_sync (
  user_id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  updated_at timestamptz not null default now()
);

alter table public.finance_sync enable row level security;

revoke all on public.finance_sync from public, anon;
grant select, insert, update on public.finance_sync to authenticated;

drop policy if exists "Users can read their own finance sync row" on public.finance_sync;
create policy "Users can read their own finance sync row"
  on public.finance_sync for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert their own finance sync row" on public.finance_sync;
create policy "Users can insert their own finance sync row"
  on public.finance_sync for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update their own finance sync row" on public.finance_sync;
create policy "Users can update their own finance sync row"
  on public.finance_sync for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
