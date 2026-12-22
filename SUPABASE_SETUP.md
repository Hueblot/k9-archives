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

Credit pricing is defined as 1 credit for $1.00, 5 credits for $4.00, 10 credits for $8.00, and 20 credits for $16.00. Pedigree creation is priced at 1 credit for 3 generations, 2 credits for 5 generations, and 3 credits for 8 generations. Bulk packages are discounted to $0.80 per credit. The Add a Dog page displays these packages and credit costs; checkout, balance tracking, and credit deductions are not yet active until the Stripe-backed credit ledger and its database migration are deployed.

The Add a Dog page has two entry methods: voice-assisted entry (default) and manual entry (fallback). Voice recognition depends on the visitor's browser and microphone permission. If browser speech recognition is unavailable, visitors can use their device keyboard microphone or select Manual Entry. Names must be reviewed and corrected before saving.

The Add a Dog form is intentionally simple: voice-assisted entry by default, manual correction/fallback, and only the dog's identity, breed, sex, date of whelp, breeder/kennel, registration/ID, sire, and dam. It does not accept photo uploads or source URLs. Optional ancestor photographs, when needed, are added from the pedigree editor after a dog record exists. Those files use the private `k9-pedigree-photos` Storage bucket; migration 004 creates the bucket and limits each signed-in member to files inside their own user-ID folder.

Member email/password sign-up and sign-in use Supabase Auth. Email confirmation behavior follows the project's Auth settings. Direct third-party registry verification, a unified provider-backed worldwide search feed, payments, and paid access control are not implemented. Five- and ten-generation balances remain display-only until a verified purchase/credit ledger is implemented.
