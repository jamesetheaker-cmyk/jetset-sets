-- Q.aggregator accounts. Paste the whole file into Supabase → SQL Editor → New query → Run.
-- Safe to run again.

-- 1. Each listener's follows, saved sets and listening history. One row per account.
create table if not exists public.user_state (
  user_id uuid primary key references auth.users (id) on delete cascade,
  follows text[] not null default '{}',
  saved text[] not null default '{}',
  history jsonb not null default '[]',
  updated_at timestamptz not null default now()
);
alter table public.user_state enable row level security;
drop policy if exists "own row" on public.user_state;
create policy "own row" on public.user_state
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 2. "Delete my account": removes the login and, through the cascade, everything stored for it.
create or replace function public.delete_me() returns void
language sql security definer set search_path = public as $$
  delete from auth.users where id = auth.uid();
$$;
revoke all on function public.delete_me() from public, anon;
grant execute on function public.delete_me() to authenticated;

-- 3. Who may see the user count. Put your own Google address in place of the placeholder below.
create table if not exists public.admins (email text primary key);
alter table public.admins enable row level security;   -- no policies: the app can't read or change it
insert into public.admins (email) values ('YOUR_GOOGLE_EMAIL@gmail.com') on conflict do nothing;

create or replace function public.admin_stats() returns json
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.admins where lower(email) = lower(auth.jwt() ->> 'email')) then
    raise exception 'not an admin';
  end if;
  return json_build_object(
    'accounts', (select count(*) from auth.users),
    'signed_in_7d', (select count(*) from auth.users where last_sign_in_at > now() - interval '7 days'),
    'signed_in_30d', (select count(*) from auth.users where last_sign_in_at > now() - interval '30 days'),
    'active_7d', (select count(*) from public.user_state where updated_at > now() - interval '7 days'),
    'new_7d', (select count(*) from auth.users where created_at > now() - interval '7 days'),
    'follows', (select coalesce(sum(cardinality(follows)), 0) from public.user_state),
    'saved', (select coalesce(sum(cardinality(saved)), 0) from public.user_state)
  );
end $$;
revoke all on function public.admin_stats() from public, anon;
grant execute on function public.admin_stats() to authenticated;

-- 4. A tiny public table the daily keep-alive reads, so the free project isn't paused.
create table if not exists public.ping (id int primary key, at timestamptz default now());
insert into public.ping (id) values (1) on conflict do nothing;
alter table public.ping enable row level security;
drop policy if exists "anyone reads" on public.ping;
create policy "anyone reads" on public.ping for select using (true);
