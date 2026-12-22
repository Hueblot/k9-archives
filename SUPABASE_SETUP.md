# K9 Archives — database setup

1. Create a project at https://supabase.com/dashboard.
2. In Supabase SQL Editor, run supabase/migrations/001_create_dogs.sql. It creates the shared dogs table, row-level security policies, search index, and the `pedigree_data` JSONB field used by the importer. The migration is safe to re-run for the existing table.
3. In Project Settings → API, copy the Project URL and publishable/anon public key.
4. In K9 Archives → Account → Database connection, enter those two public values. Never use a service_role key in the website or share it in chat.

External pedigree imports use the `/api/import-pedigree` serverless route for best-effort extraction from readable public HTML pages. Extraction is not guaranteed: some sites block automated requests or use visual pedigree layouts that require a dedicated reader. Every submitted record is marked `pending_review`; public visitors can read approved records only and cannot approve, edit, or delete records. A trusted administrator must approve pending records in the Supabase dashboard.

Member sign-in, administrator review screens, duplicate/ancestor linking, direct provider-backed Google results, payment processing, and paid access control are not implemented in this version. The current Google buttons open Google Search in a new tab; they do not use the `worldwide-search` Supabase Edge Function.