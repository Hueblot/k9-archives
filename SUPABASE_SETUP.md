# K9 Archives — database setup

1. Create or open the K9 Archives project in Supabase.
2. In Supabase SQL Editor, run these migrations **in order**:
   - `supabase/migrations/001_create_dogs.sql`
   - `supabase/migrations/002_member_owned_dogs.sql`
   - `supabase/migrations/003_admin_access.sql`
   - `supabase/migrations/004_private_pedigree_photos.sql`
   - `supabase/migrations/005_proprietary_paid_pedigree_prints.sql`
3. Set the shared project URL and publishable/anon public key in the `K9_PUBLIC_DB` configuration in `index.html` before deployment. These are browser-safe public values; never put a `service_role` secret in the website or a browser.
4. Enable Supabase email/password authentication. Review the email-confirmation setting and configure the site's allowed redirect URLs if email confirmation is enabled.

The migrations create the dog archive, member ownership rules, and backend-enforced administrator access. Migration 003 authorizes the designated administrator email in the private `k9_admins` table. The browser only displays the administrator navigation after the signed-in session passes the `is_k9_admin()` check; Supabase row-level security remains the enforcement layer for record access and changes.

Dog submissions are marked `pending_review`. Public visitors can read approved records; members can read and manage their own records; authorized administrators can review, approve, return to review, and remove records.

Credit packages are 1 credit for $1.00, 5 credits for $4.00, and 15 credits for $10.00. Pedigree creation costs 1 credit for 1–5 generations and 2 credits for 6–10 generations. The Add a Dog page displays these packages and creation costs; checkout, balance tracking, and credit deductions are not yet active until the Stripe-backed credit ledger and its database migration are deployed.

The Add a Dog page has two entry methods: voice-assisted entry (default) and manual entry (fallback). Voice recognition depends on the visitor's browser and microphone permission. If browser speech recognition is unavailable, visitors can use their device keyboard microphone or select Manual Entry. Names must be reviewed and corrected before saving.

The Add a Dog form is intentionally simple: voice-assisted entry by default, manual correction/fallback, and only the dog's identity, breed, sex, date of whelp, breeder/kennel, registration/ID, sire, and dam. It does not accept photo uploads or source URLs. Optional ancestor photographs, when needed, are added from the pedigree editor after a dog record exists. Those files use the private `k9-pedigree-photos` Storage bucket; migration 004 creates the bucket and limits each signed-in member to files inside their own user-ID folder.

Member email/password sign-up and sign-in use Supabase Auth. Email confirmation behavior follows the project's Auth settings. Direct third-party registry verification, a unified provider-backed worldwide search feed, payments, and paid access control are not implemented. Five- and ten-generation balances remain display-only until a verified purchase/credit ledger is implemented.


## Proprietary paid pedigree printing

Migration 005 creates two private Storage buckets:
- `k9-print-templates`: proprietary master artwork. Authenticated members have no access; only the backend-authorized K9 Archives administrator can read it.
- `k9-paid-pedigree-prints`: personalized PDF copies. Members can read only a file belonging to their own account when a matching print order is marked paid.

The migration also creates `pedigree_print_orders`. Members can read their own order status, but cannot create, modify, or mark an order paid from the browser. Trusted server-side payment code must verify Stripe webhook signatures and a successful payment before it writes a paid entitlement and stores the personalized PDF. There are intentionally no public or member write policies for either print bucket.

The website's previous free browser-print path has been removed. The pedigree detail view now routes members to the locked Print Studio; it does not generate or release a PDF. A watermarked view-only pedigree preview is shown in the archive. Screenshots and photographs of a screen cannot be fully prevented by a website.

**Activation is not complete just by applying this migration.** The migration must be run in the live Supabase project, the Stripe checkout and signed-webhook server functions must be configured with server-only secrets and deployed, and a successful test payment must be verified before paid print delivery is enabled. Until then, Print Studio remains fail-closed and no print-ready copy is issued. Never place Stripe secret keys or the Supabase service-role key in `index.html`.
