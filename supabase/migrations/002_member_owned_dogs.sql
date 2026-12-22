-- K9 Archives member-owned dog records.
-- Safe to run after 001_create_dogs.sql; does not delete or rewrite existing records.
alter table public.dogs
  add column if not exists owner_id uuid references auth.users(id) on delete cascade;

create index if not exists dogs_owner_created_idx
  on public.dogs (owner_id, created_at desc);

alter table public.dogs enable row level security;

drop policy if exists "Public can view approved dogs" on public.dogs;
drop policy if exists "Public can submit pending dogs" on public.dogs;
drop policy if exists "Members can view own dogs" on public.dogs;
drop policy if exists "Members can insert own dogs" on public.dogs;
drop policy if exists "Members can update own dogs" on public.dogs;
drop policy if exists "Members can delete own dogs" on public.dogs;

-- Approved records remain publicly readable; members can also read their own
-- pending or approved records without exposing another member's submissions.
create policy "Public and owners can view dogs"
  on public.dogs for select to anon, authenticated
  using (review_status = 'approved' or owner_id = (select auth.uid()));

-- Anonymous submissions may be unowned and pending review. Signed-in submissions
-- must be owned by the authenticated user and remain pending until approved.
create policy "Public can submit pending dogs"
  on public.dogs for insert to anon, authenticated
  with check (
    review_status = 'pending_review'
    and (
      (auth.uid() is null and owner_id is null)
      or owner_id = (select auth.uid())
    )
  );

create policy "Members can update own dogs"
  on public.dogs for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy "Members can delete own dogs"
  on public.dogs for delete to authenticated
  using (owner_id = (select auth.uid()));
