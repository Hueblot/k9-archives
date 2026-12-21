# K9 Archives — database setup

1. Create a project at https://supabase.com/dashboard.
2. In Supabase SQL Editor, run supabase/migrations/001_create_dogs.sql.
3. In Project Settings → API, copy the Project URL and publishable/anon public key.
4. In K9 Archives → Account → Database connection, enter those two public values. Never use a service_role key in the website or share it in chat.

External pedigree imports preserve the source URL and are submitted as pending_review. Public visitors can read approved records only. Public visitors cannot approve, edit, or delete records. A trusted administrator must approve pending records in the Supabase dashboard.

Automated extraction from third-party websites is not enabled by this first foundation. It requires a source's permission/API and separate integrations. Member sign-in, administrator review screens, duplicate/ancestor linking, and provider-backed Google results remain subsequent stages.