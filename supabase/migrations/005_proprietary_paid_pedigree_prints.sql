-- K9 Archives proprietary pedigree print assets and paid-copy entitlements.
-- Run after 004_private_pedigree_photos.sql.
-- Master template assets are private and readable only by the K9 Archives administrator.
-- Personalized print files are private and readable only by their purchasing owner.
create table if not exists public.pedigree_print_orders (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  dog_id uuid not null references public.dogs(id) on delete cascade,
  template_generations smallint not null check (template_generations in (3,4,5)),
  amount_cents integer not null check (amount_cents > 0),
  currency text not null default 'usd' check (currency = lower(currency)),
  status text not null default 'pending' check (status in ('pending','paid','failed','refunded')),
  stripe_checkout_session_id text unique,
  stripe_payment_intent_id text unique,
  stripe_event_id text unique,
  output_storage_path text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists pedigree_print_orders_owner_created_idx
  on public.pedigree_print_orders(owner_id, created_at desc);
create index if not exists pedigree_print_orders_dog_idx
  on public.pedigree_print_orders(dog_id);

alter table public.pedigree_print_orders enable row level security;
revoke all on table public.pedigree_print_orders from anon, authenticated;
grant select on table public.pedigree_print_orders to authenticated;

drop policy if exists "Members view own paid print orders" on public.pedigree_print_orders;
create policy "Members view own paid print orders"
  on public.pedigree_print_orders for select to authenticated
  using (owner_id = (select auth.uid()));

-- No client INSERT/UPDATE/DELETE policies are intentionally created.
-- A trusted payment webhook using the Supabase service role must create and
-- update entitlements after verifying Stripe signatures and paid status.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
 ('k9-print-templates','k9-print-templates',false,20971520,array['image/png','image/jpeg','image/svg+xml','application/pdf']),
 ('k9-paid-pedigree-prints','k9-paid-pedigree-prints',false,20971520,array['application/pdf'])
on conflict (id) do update set
 public = false,
 file_size_limit = excluded.file_size_limit,
 allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "K9 administrators read proprietary print templates" on storage.objects;
create policy "K9 administrators read proprietary print templates"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'k9-print-templates'
    and (select public.is_k9_admin())
  );

drop policy if exists "Owners read purchased pedigree print copies" on storage.objects;
create policy "Owners read purchased pedigree print copies"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'k9-paid-pedigree-prints'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
      select 1 from public.pedigree_print_orders o
      where o.owner_id = (select auth.uid())
        and o.status = 'paid'
        and o.output_storage_path = storage.objects.name
    )
  );

-- There are deliberately no anon/authenticated INSERT, UPDATE, or DELETE
-- policies for either print bucket. Trusted server-side code performs writes.
