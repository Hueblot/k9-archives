-- Allow the authenticated K9 Archives administrator to remove pedigree photos
-- when deleting any member's saved pedigree. Members retain their own-folder rule.
drop policy if exists "K9 admins delete all pedigree photos" on storage.objects;
create policy "K9 admins delete all pedigree photos"
on storage.objects for delete to authenticated
using (
  bucket_id = 'k9-pedigree-photos'
  and (select public.is_k9_admin())
);
