-- K9 Archives credit-backed pedigree creation.
-- Apply after 006_admin_pedigree_photo_deletion.sql.
-- A member may keep an unsaved browser draft, but only these trusted RPCs may
-- create or attach pedigree_data. Credit deduction and the root save are atomic.

create table if not exists public.k9_credit_balances (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  balance integer not null default 0 check (balance >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.k9_credit_ledger (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  amount integer not null check (amount <> 0),
  balance_after integer not null check (balance_after >= 0),
  transaction_type text not null check (transaction_type in ('purchase','admin_grant','pedigree_creation','refund','adjustment')),
  reference text,
  request_id uuid,
  dog_id uuid references public.dogs(id) on delete set null,
  generations smallint,
  created_at timestamptz not null default now()
);

create unique index if not exists k9_credit_ledger_request_unique
  on public.k9_credit_ledger(owner_id, request_id)
  where request_id is not null;
create index if not exists k9_credit_ledger_owner_created_idx
  on public.k9_credit_ledger(owner_id, created_at desc);

alter table public.k9_credit_balances enable row level security;
alter table public.k9_credit_ledger enable row level security;
revoke all on public.k9_credit_balances from anon, authenticated;
revoke all on public.k9_credit_ledger from anon, authenticated;

create or replace function public.get_k9_credit_balance()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select b.balance
    from public.k9_credit_balances b
    where b.owner_id = auth.uid()
  ), 0);
$$;
revoke all on function public.get_k9_credit_balance() from public, anon;
grant execute on function public.get_k9_credit_balance() to authenticated;

-- The only supported way to grant credits. A verified payment webhook should
-- call this with the service role; the K9 administrator may also grant credits.
create or replace function public.grant_k9_credits(
  p_owner_id uuid,
  p_amount integer,
  p_reference text default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_balance integer;
begin
  if coalesce(auth.role(), '') <> 'service_role'
     and (auth.uid() is null or not public.is_k9_admin()) then
    raise exception 'K9_ADMIN_REQUIRED';
  end if;
  if p_owner_id is null or p_amount is null or p_amount <= 0 then
    raise exception 'K9_INVALID_CREDIT_GRANT';
  end if;

  insert into public.k9_credit_balances(owner_id, balance)
  values (p_owner_id, p_amount)
  on conflict (owner_id) do update
    set balance = public.k9_credit_balances.balance + excluded.balance,
        updated_at = now()
  returning balance into v_balance;

  insert into public.k9_credit_ledger(owner_id, amount, balance_after, transaction_type, reference)
  values (p_owner_id, p_amount, v_balance, 'admin_grant', nullif(btrim(p_reference), ''));

  return v_balance;
end;
$$;
revoke all on function public.grant_k9_credits(uuid, integer, text) from public, anon, authenticated;
grant execute on function public.grant_k9_credits(uuid, integer, text) to authenticated, service_role;

-- Atomically creates a new pedigree record or attaches a first pedigree to an
-- existing dog. Existing saved pedigrees may be edited without a second charge.
create or replace function public.save_k9_pedigree(
  p_dog_id uuid,
  p_record jsonb,
  p_request_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
  v_generations integer;
  v_cost integer;
  v_balance integer;
  v_paid integer := 0;
  v_charge integer := 0;
  v_dog_id uuid;
  v_existing_dog public.dogs%rowtype;
  v_saved public.dogs%rowtype;
  v_prior_dog_id uuid;
  v_charged boolean := false;
begin
  if v_owner is null then raise exception 'K9_SIGN_IN_REQUIRED'; end if;
  if p_record is null or jsonb_typeof(p_record) <> 'object'
     or jsonb_typeof(p_record->'pedigree_data') <> 'object' then
    raise exception 'K9_PEDIGREE_DATA_REQUIRED';
  end if;
  if p_request_id is null then raise exception 'K9_REQUEST_ID_REQUIRED'; end if;

  v_generations := coalesce((p_record->'pedigree_data'->>'requested_generations')::integer, 3);
  if v_generations < 3 or v_generations > 10 then raise exception 'K9_INVALID_GENERATION_COUNT'; end if;
  v_cost := case when v_generations <= 5 then 1 else 2 end;

  select l.dog_id into v_prior_dog_id
  from public.k9_credit_ledger l
  where l.owner_id = v_owner and l.request_id = p_request_id
    and l.transaction_type = 'pedigree_creation';
  if v_prior_dog_id is not null then
    select * into v_saved from public.dogs d where d.id = v_prior_dog_id and d.owner_id = v_owner;
    if found then return to_jsonb(v_saved); end if;
  end if;

  if p_dog_id is null then
    -- A new dog and its pedigree are one paid transaction.
    select b.balance into v_balance
    from public.k9_credit_balances b
    where b.owner_id = v_owner
    for update;
    if not found then v_balance := 0; end if;
    if v_balance < v_cost then
      raise exception using
        message = 'K9_INSUFFICIENT_CREDITS',
        detail = jsonb_build_object('required', v_cost, 'available', v_balance)::text,
        errcode = 'P0001';
    end if;
    update public.k9_credit_balances
      set balance = balance - v_cost, updated_at = now()
      where owner_id = v_owner
      returning balance into v_balance;
    v_charged := true;

    insert into public.dogs(
      owner_id, name, breed, sex, date_of_birth, kennel, registration,
      sire_name, dam_name, source_url, source_notes, source_type,
      review_status, pedigree_data
    ) values (
      v_owner,
      nullif(btrim(p_record->>'name'), ''),
      nullif(btrim(p_record->>'breed'), ''),
      nullif(btrim(p_record->>'sex'), ''),
      nullif(p_record->>'date_of_birth', '')::date,
      nullif(btrim(p_record->>'kennel'), ''),
      nullif(btrim(p_record->>'registration'), ''),
      nullif(btrim(p_record->>'sire_name'), ''),
      nullif(btrim(p_record->>'dam_name'), ''),
      nullif(btrim(p_record->>'source_url'), ''),
      nullif(btrim(p_record->>'source_notes'), ''),
      coalesce(nullif(p_record->>'source_type', ''), 'manual'),
      'pending_review',
      p_record->'pedigree_data'
    ) returning * into v_saved;
    v_dog_id := v_saved.id;

    insert into public.k9_credit_ledger(
      owner_id, amount, balance_after, transaction_type, request_id, dog_id, generations
    ) values (v_owner, -v_cost, v_balance, 'pedigree_creation', p_request_id, v_dog_id, v_generations);
    return to_jsonb(v_saved);
  end if;

  select * into v_existing_dog
  from public.dogs d
  where d.id = p_dog_id and d.owner_id = v_owner
  for update;
  if not found then raise exception 'K9_DOG_NOT_FOUND_OR_NOT_OWNED'; end if;

  if v_existing_dog.pedigree_data is null then
    v_charge := v_cost;
  else
    -- Existing pedigrees created before this ledger was introduced remain
    -- grandfathered. For credit-tracked pedigrees, only charge a tier increase.
    select coalesce(sum(-l.amount), 0)::integer into v_paid
    from public.k9_credit_ledger l
    where l.owner_id = v_owner and l.dog_id = p_dog_id
      and l.transaction_type = 'pedigree_creation' and l.amount < 0;
    if v_paid > 0 then v_charge := greatest(0, v_cost - v_paid); end if;
  end if;

  if v_charge > 0 then
    select b.balance into v_balance
    from public.k9_credit_balances b
    where b.owner_id = v_owner
    for update;
    if not found then v_balance := 0; end if;
    if v_balance < v_charge then
      raise exception using
        message = 'K9_INSUFFICIENT_CREDITS',
        detail = jsonb_build_object('required', v_charge, 'available', v_balance)::text,
        errcode = 'P0001';
    end if;
    update public.k9_credit_balances
      set balance = balance - v_charge, updated_at = now()
      where owner_id = v_owner
      returning balance into v_balance;
    v_charged := true;
  end if;

  update public.dogs
  set pedigree_data = p_record->'pedigree_data',
      sire_name = nullif(btrim(p_record->>'sire_name'), ''),
      dam_name = nullif(btrim(p_record->>'dam_name'), '')
  where id = p_dog_id and owner_id = v_owner
  returning * into v_saved;

  if v_charged then
    insert into public.k9_credit_ledger(
      owner_id, amount, balance_after, transaction_type, request_id, dog_id, generations
    ) values (v_owner, -v_charge, v_balance, 'pedigree_creation', p_request_id, p_dog_id, v_generations);
  end if;
  return to_jsonb(v_saved);
end;
$$;
revoke all on function public.save_k9_pedigree(uuid, jsonb, uuid) from public, anon;
grant execute on function public.save_k9_pedigree(uuid, jsonb, uuid) to authenticated;

-- Updates post-save metadata (photo paths and indexed ancestor IDs) without
-- charging a second time for an already-created pedigree.
create or replace function public.save_k9_pedigree_metadata(
  p_dog_id uuid,
  p_pedigree_data jsonb
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_current_depth integer;
  v_new_depth integer;
begin
  if auth.uid() is null then raise exception 'K9_SIGN_IN_REQUIRED'; end if;
  if p_pedigree_data is null or jsonb_typeof(p_pedigree_data) <> 'object' then
    raise exception 'K9_PEDIGREE_DATA_REQUIRED';
  end if;
  select coalesce((d.pedigree_data->>'requested_generations')::integer, 3)
    into v_current_depth
  from public.dogs d
  where d.id = p_dog_id and d.owner_id = auth.uid()
    and d.pedigree_data is not null
  for update;
  if not found then raise exception 'K9_SAVED_PEDIGREE_NOT_FOUND'; end if;
  v_new_depth := coalesce((p_pedigree_data->>'requested_generations')::integer, 3);
  if v_new_depth <> v_current_depth then
    raise exception 'K9_GENERATION_CHANGE_REQUIRES_CREDIT_SAVE';
  end if;
  update public.dogs set pedigree_data = p_pedigree_data
  where id = p_dog_id and owner_id = auth.uid();
  return true;
end;
$$;
revoke all on function public.save_k9_pedigree_metadata(uuid, jsonb) from public, anon;
grant execute on function public.save_k9_pedigree_metadata(uuid, jsonb) to authenticated;

-- Ancestor index records are included in the root pedigree's generation charge.
-- Each path is scoped to its root record so same-named dogs are never merged.
create or replace function public.save_k9_pedigree_ancestor(
  p_root_dog_id uuid,
  p_record jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
  v_root public.dogs%rowtype;
  v_existing public.dogs%rowtype;
  v_saved public.dogs%rowtype;
  v_path text;
  v_expected_name text;
begin
  if v_owner is null then raise exception 'K9_SIGN_IN_REQUIRED'; end if;
  select * into v_root from public.dogs
  where id = p_root_dog_id and owner_id = v_owner and pedigree_data is not null;
  if not found then raise exception 'K9_ROOT_PEDIGREE_NOT_FOUND'; end if;

  v_path := nullif(p_record->'pedigree_data'->>'pedigree_node_path', '');
  if v_path is null or v_path !~ '^(sire|dam)(_sire|_dam){0,8}

  select * into v_existing from public.dogs d
  where d.owner_id = v_owner and d.source_type = 'pedigree_ancestor'
    and d.pedigree_data->>'source_record_id' = p_root_dog_id::text
    and d.pedigree_data->>'pedigree_node_path' = v_path
  limit 1;
  if found then return to_jsonb(v_existing); end if;

  insert into public.dogs(
    owner_id, name, breed, sex, date_of_birth, kennel, registration,
    sire_name, dam_name, source_url, source_notes, source_type,
    review_status, pedigree_data
  ) values (
    v_owner,
    nullif(btrim(p_record->>'name'), ''),
    nullif(btrim(p_record->>'breed'), ''),
    nullif(btrim(p_record->>'sex'), ''),
    nullif(p_record->>'date_of_birth', '')::date,
    nullif(btrim(p_record->>'kennel'), ''),
    nullif(btrim(p_record->>'registration'), ''),
    nullif(btrim(p_record->>'sire_name'), ''),
    nullif(btrim(p_record->>'dam_name'), ''),
    nullif(btrim(p_record->>'source_url'), ''),
    nullif(btrim(p_record->>'source_notes'), ''),
    'pedigree_ancestor',
    'pending_review',
    p_record->'pedigree_data'
  ) returning * into v_saved;
  return to_jsonb(v_saved);
end;
$$;
revoke all on function public.save_k9_pedigree_ancestor(uuid, jsonb) from public, anon;
grant execute on function public.save_k9_pedigree_ancestor(uuid, jsonb) to authenticated;

-- Close direct REST write paths that could bypass credit consumption. The
-- security-definer RPCs above are the only member paths for pedigree_data.
drop policy if exists "Public can submit pending dogs" on public.dogs;
create policy "Public can submit pending dogs without pedigrees"
  on public.dogs for insert to anon, authenticated
  with check (
    review_status = 'pending_review'
    and pedigree_data is null
    and (
      (auth.uid() is null and owner_id is null)
      or (auth.uid() is not null and owner_id = (select auth.uid()))
    )
  );

drop policy if exists "Members can update own dogs" on public.dogs;
create policy "Members update own records without writing pedigrees"
  on public.dogs for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

drop policy if exists "K9 admins manage all dog records" on public.dogs;
drop policy if exists "K9 admins view all dog records" on public.dogs;
create policy "K9 admins view all dog records"
  on public.dogs for select to authenticated
  using ((select public.is_k9_admin()));

drop policy if exists "K9 admins update dog records without writing pedigrees" on public.dogs;
create policy "K9 admins update dog records without writing pedigrees"
  on public.dogs for update to authenticated
  using ((select public.is_k9_admin()))
  with check ((select public.is_k9_admin()));

drop policy if exists "K9 admins delete all dog records" on public.dogs;
create policy "K9 admins delete all dog records"
  on public.dogs for delete to authenticated
  using ((select public.is_k9_admin()));


-- Pedigree JSON is intentionally excluded from direct REST column privileges.
-- The security-definer functions above are the only member write path for it.
revoke insert, update on public.dogs from anon, authenticated;
grant insert (
  owner_id, name, breed, sex, date_of_birth, kennel, registration,
  sire_name, dam_name, source_url, source_notes, source_type, review_status
) on public.dogs to anon, authenticated;
grant update (
  name, breed, sex, date_of_birth, kennel, registration,
  sire_name, dam_name, source_url, source_notes, source_type, review_status
) on public.dogs to authenticated;

-- Pedigree deletion is intentionally separate from dog deletion and does not
-- refund the credit already spent to create the pedigree.
create or replace function public.delete_k9_pedigree(p_dog_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'K9_SIGN_IN_REQUIRED'; end if;
  update public.dogs
  set pedigree_data = null, sire_name = null, dam_name = null
  where id = p_dog_id
    and (owner_id = auth.uid() or public.is_k9_admin());
  if not found then raise exception 'K9_DOG_NOT_FOUND_OR_NOT_AUTHORIZED'; end if;
  return true;
end;
$$;
revoke all on function public.delete_k9_pedigree(uuid) from public, anon;
grant execute on function public.delete_k9_pedigree(uuid) to authenticated;

     or p_record->'pedigree_data'->>'source_record_id' is distinct from p_root_dog_id::text then
    raise exception 'K9_ANCESTOR_PATH_REQUIRED';
  end if;
  if array_length(string_to_array(v_path, '_'), 1) + 1 >
     coalesce((v_root.pedigree_data->>'requested_generations')::integer, 3) then
    raise exception 'K9_ANCESTOR_PATH_EXCEEDS_PAID_DEPTH';
  end if;
  if nullif(btrim(p_record->>'name'), '') is null then
    raise exception 'K9_ANCESTOR_NAME_REQUIRED';
  end if;
  v_expected_name := case
    when v_path in ('sire','dam') then v_root.pedigree_data->'pedigree'->>v_path
    else v_root.pedigree_data->'ancestors'->>v_path
  end;
  if nullif(btrim(v_expected_name), '') is distinct from nullif(btrim(p_record->>'name'), '') then
    raise exception 'K9_ANCESTOR_NAME_DOES_NOT_MATCH_ROOT_PEDIGREE';
  end if;
  perform pg_advisory_xact_lock(hashtext(v_owner::text || ':' || p_root_dog_id::text || ':' || v_path)::bigint);

  select * into v_existing from public.dogs d
  where d.owner_id = v_owner and d.source_type = 'pedigree_ancestor'
    and d.pedigree_data->>'source_record_id' = p_root_dog_id::text
    and d.pedigree_data->>'pedigree_node_path' = v_path
  limit 1;
  if found then return to_jsonb(v_existing); end if;

  insert into public.dogs(
    owner_id, name, breed, sex, date_of_birth, kennel, registration,
    sire_name, dam_name, source_url, source_notes, source_type,
    review_status, pedigree_data
  ) values (
    v_owner,
    nullif(btrim(p_record->>'name'), ''),
    nullif(btrim(p_record->>'breed'), ''),
    nullif(btrim(p_record->>'sex'), ''),
    nullif(p_record->>'date_of_birth', '')::date,
    nullif(btrim(p_record->>'kennel'), ''),
    nullif(btrim(p_record->>'registration'), ''),
    nullif(btrim(p_record->>'sire_name'), ''),
    nullif(btrim(p_record->>'dam_name'), ''),
    nullif(btrim(p_record->>'source_url'), ''),
    nullif(btrim(p_record->>'source_notes'), ''),
    'pedigree_ancestor',
    'pending_review',
    p_record->'pedigree_data'
  ) returning * into v_saved;
  return to_jsonb(v_saved);
end;
$$;
revoke all on function public.save_k9_pedigree_ancestor(uuid, jsonb) from public, anon;
grant execute on function public.save_k9_pedigree_ancestor(uuid, jsonb) to authenticated;

-- Close direct REST write paths that could bypass credit consumption. The
-- security-definer RPCs above are the only member paths for pedigree_data.
drop policy if exists "Public can submit pending dogs" on public.dogs;
create policy "Public can submit pending dogs without pedigrees"
  on public.dogs for insert to anon, authenticated
  with check (
    review_status = 'pending_review'
    and pedigree_data is null
    and (
      (auth.uid() is null and owner_id is null)
      or (auth.uid() is not null and owner_id = (select auth.uid()))
    )
  );

drop policy if exists "Members can update own dogs" on public.dogs;
create policy "Members update own records without writing pedigrees"
  on public.dogs for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

drop policy if exists "K9 admins manage all dog records" on public.dogs;
drop policy if exists "K9 admins view all dog records" on public.dogs;
create policy "K9 admins view all dog records"
  on public.dogs for select to authenticated
  using ((select public.is_k9_admin()));

drop policy if exists "K9 admins update dog records without writing pedigrees" on public.dogs;
create policy "K9 admins update dog records without writing pedigrees"
  on public.dogs for update to authenticated
  using ((select public.is_k9_admin()))
  with check ((select public.is_k9_admin()));

drop policy if exists "K9 admins delete all dog records" on public.dogs;
create policy "K9 admins delete all dog records"
  on public.dogs for delete to authenticated
  using ((select public.is_k9_admin()));


-- Pedigree JSON is intentionally excluded from direct REST column privileges.
-- The security-definer functions above are the only member write path for it.
revoke insert, update on public.dogs from anon, authenticated;
grant insert (
  owner_id, name, breed, sex, date_of_birth, kennel, registration,
  sire_name, dam_name, source_url, source_notes, source_type, review_status
) on public.dogs to anon, authenticated;
grant update (
  name, breed, sex, date_of_birth, kennel, registration,
  sire_name, dam_name, source_url, source_notes, source_type, review_status
) on public.dogs to authenticated;

-- Pedigree deletion is intentionally separate from dog deletion and does not
-- refund the credit already spent to create the pedigree.
create or replace function public.delete_k9_pedigree(p_dog_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'K9_SIGN_IN_REQUIRED'; end if;
  update public.dogs
  set pedigree_data = null, sire_name = null, dam_name = null
  where id = p_dog_id
    and (owner_id = auth.uid() or public.is_k9_admin());
  if not found then raise exception 'K9_DOG_NOT_FOUND_OR_NOT_AUTHORIZED'; end if;
  return true;
end;
$$;
revoke all on function public.delete_k9_pedigree(uuid) from public, anon;
grant execute on function public.delete_k9_pedigree(uuid) to authenticated;
