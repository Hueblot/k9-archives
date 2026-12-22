-- Private K9 Archives pedigree photographs.
-- Run after 003_admin_access.sql. Each member can access only files in their own UUID folder.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'k9-pedigree-photos',
  'k9-pedigree-photos',
  false,
  5242880,
  array['image/jpeg','image/png','image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = 5242880,
    allowed_mime_types = array['image/jpeg','image/png','image/webp'];

drop policy if exists "K9 members read own pedigree photos" on storage.objects;
create policy "K9 members read own pedigree photos"
on storage.objects for select to authenticated
using (
  bucket_id = 'k9-pedigree-photos'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists "K9 members upload own pedigree photos" on storage.objects;
create policy "K9 members upload own pedigree photos"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'k9-pedigree-photos'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists "K9 members update own pedigree photos" on storage.objects;
create policy "K9 members update own pedigree photos"
on storage.objects for update to authenticated
using (
  bucket_id = 'k9-pedigree-photos'
  and (storage.foldername(name))[1] = (select auth.uid())::text
)
with check (
  bucket_id = 'k9-pedigree-photos'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists "K9 members delete own pedigree photos" on storage.objects;
create policy "K9 members delete own pedigree photos"
on storage.objects for delete to authenticated
using (
  bucket_id = 'k9-pedigree-photos'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

drop policy if exists "K9 admins read all pedigree photos" on storage.objects;
create policy "K9 admins read all pedigree photos"
on storage.objects for select to authenticated
using (
  bucket_id = 'k9-pedigree-photos'
  and (select public.is_k9_admin())
);
