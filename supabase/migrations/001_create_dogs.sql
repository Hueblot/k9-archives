create extension if not exists pgcrypto;
create table if not exists public.dogs (
 id uuid primary key default gen_random_uuid(), name text not null, breed text not null,
 sex text, date_of_birth date, kennel text, registration text, sire_name text, dam_name text,
 source_url text, source_notes text, source_type text not null default 'external',
 review_status text not null default 'pending_review' check (review_status in ('pending_review','approved','rejected')),
 created_at timestamptz not null default now(),
 pedigree_data jsonb
);
-- Keep existing installations compatible when this migration is re-run.
alter table public.dogs add column if not exists pedigree_data jsonb;
create index if not exists dogs_name_search_idx on public.dogs using gin (to_tsvector('simple', coalesce(name,'') || ' ' || coalesce(breed,'')));
alter table public.dogs enable row level security;
drop policy if exists "Public can view approved dogs" on public.dogs;
create policy "Public can view approved dogs" on public.dogs for select to anon, authenticated using (review_status = 'approved');
drop policy if exists "Public can submit pending dogs" on public.dogs;
create policy "Public can submit pending dogs" on public.dogs for insert to anon, authenticated with check (review_status = 'pending_review');