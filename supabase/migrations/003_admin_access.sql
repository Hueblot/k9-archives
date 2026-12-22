-- K9 Archives private administrator authorization.
-- Run after 002_member_owned_dogs.sql. This migration does not alter or delete dog records.

create table if not exists public.k9_admins (
  email text primary key,
  created_at timestamptz not null default now(),
  constraint k9_admins_email_normalized check (email = lower(btrim(email)) and position('@' in email) > 1)
);

alter table public.k9_admins enable row level security;
revoke all on table public.k9_admins from anon, authenticated;

insert into public.k9_admins (email)
values ('frenchterriers@gmail.com')
on conflict (email) do nothing;

create or replace function public.is_k9_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.k9_admins a
    where a.email = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

revoke all on function public.is_k9_admin() from public, anon;
-- Anonymous calls safely return false; this is needed because the public approved-records policy also evaluates the helper.
grant execute on function public.is_k9_admin() to anon, authenticated;

-- Admins may inspect all records; members retain their existing owner-only rules.
drop policy if exists "Public and owners can view dogs" on public.dogs;
create policy "Public owners and admins can view dogs"
  on public.dogs for select to anon, authenticated
  using (
    review_status = 'approved'
    or owner_id = (select auth.uid())
    or (select public.is_k9_admin())
  );

-- This policy grants the authorized administrator full record maintenance.
drop policy if exists "K9 admins manage all dog records" on public.dogs;
create policy "K9 admins manage all dog records"
  on public.dogs for all to authenticated
  using ((select public.is_k9_admin()))
  with check ((select public.is_k9_admin()));
