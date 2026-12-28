create table if not exists public.tb_test_completions (
  user_id uuid not null references auth.users(id) on delete cascade,
  test_key text not null check (length(test_key) between 1 and 1000),
  completed_at timestamptz not null default now(),
  primary key (user_id, test_key)
);
alter table public.tb_test_completions enable row level security;
revoke all on table public.tb_test_completions from anon, authenticated;
grant select, insert, update, delete on table public.tb_test_completions to authenticated;
drop policy if exists "Users can read their own completed tests" on public.tb_test_completions;
create policy "Users can read their own completed tests"
  on public.tb_test_completions for select to authenticated
  using ((select auth.uid()) = user_id);
drop policy if exists "Users can mark their own tests complete" on public.tb_test_completions;
create policy "Users can mark their own tests complete"
  on public.tb_test_completions for insert to authenticated
  with check ((select auth.uid()) = user_id);
drop policy if exists "Users can update their own completed tests" on public.tb_test_completions;
create policy "Users can update their own completed tests"
  on public.tb_test_completions for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
drop policy if exists "Users can unmark their own completed tests" on public.tb_test_completions;
create policy "Users can unmark their own completed tests"
  on public.tb_test_completions for delete to authenticated
  using ((select auth.uid()) = user_id);
