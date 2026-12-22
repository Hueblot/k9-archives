# K9 Archives — database setup

1. Create or open the K9 Archives project in Supabase.
2. In Supabase SQL Editor, run these migrations **in order**:
   - `supabase/migrations/001_create_dogs.sql`
   - `supabase/migrations/002_member_owned_dogs.sql`
   - `supabase/migrations/003_admin_access.sql`
   - `supabase/migrations/004_private_pedigree_photos.sql`
3. Set the shared project URL and publishable/anon public key in the `K9_PUBLIC_DB` configuration in `index.html` before deployment. These are browser-safe public values; never put a `service_role` secret in the website or a browser.
4. Enable Supabase email/password authentication. Review the email-confirmation setting and configure the site's allowed redirect URLs if email confirmation is enabled.

The migrations create the dog archive, member ownership rules, and backend-enforced administrator access. Migration 003 authorizes the designated administrator email in the private `k9_admins` table. The browser only displays the administrator navigation after the signed-in session passes the `is_k9_admin()` check; Supabase row-level security remains the enforcement layer for record access and changes.

Dog submissions are marked `pending_review`. Public visitors can read approved records; members can read and manage their own records; authorized administrators can review, approve, return to review, and remove records.

The Add a Dog page has two entry methods: voice-assisted entry (default) and manual entry (fallback). Voice recognition depends on the visitor's browser and microphone permission. If browser speech recognition is unavailable, visitors can use their device keyboard microphone or select Manual Entry. Names must be reviewed and corrected before saving.

Dog, sire, dam, and grandparent photographs are uploaded to the private `k9-pedigree-photos` Storage bucket. Migration 004 creates the bucket and limits each signed-in member to files inside their own user-ID folder. The Add a Dog workflow accepts JPG, PNG, and WebP images up to 5 MB each.

Member email/password sign-up and sign-in use Supabase Auth. Email confirmation behavior follows the project's Auth settings. Direct third-party registry verification, a unified provider-backed worldwide search feed, payments, and paid access control are not implemented. Five- and ten-generation balances remain display-only until a verified purchase/credit ledger is implemented.
