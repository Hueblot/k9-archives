# Supabase project source map

## Deployed Edge Functions

The following source folders mirror the active functions deployed to project `fbijmancwvkkvkewtrcc`:

- `functions/k9-worldwide-search/index.ts` — deployed version 5
- `functions/k9-pedigree-reader/index.ts` — deployed version 7
- `functions/k9-smart-voice/index.ts` — deployed version 4

The Supabase platform supplies `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to Edge Functions. External secrets used by the deployed code include `BRAVE_SEARCH_API_KEY` and `OPENAI_API_KEY`. Configure secrets in Supabase; never commit secret values.

The pedigree reader validates public hostnames and redirects against private/local DNS answers before fetching. DNS rebinding between validation and connection remains a residual SSRF risk; do not describe the reader as fully SSRF-proof until fetches are pinned to the validated address or egress controls are added.

## Migration history warning

Do not run `supabase db push` until the repository migrations and the live project's migration history have been reconciled. The live project currently reports these applied migration records:

- `20261223053204_secure_dog_submission_and_review`
- `20261223053757_optimize_pedigree_read_policies`

The repository also contains legacy numbered migration files `001`–`005`. They are not a one-to-one match for the live migration history. Blindly replaying them could duplicate or conflict with production schema changes. Compare each file against the live schema and establish a clean baseline before enabling automated migration pushes.

`migrations/006_harden_dogs_table_privileges.sql` records the permissions hardening applied during the 2026-12-24 health check. The live database has already been updated and verified; this file is for reproducible future environments and must be incorporated into the reconciled migration sequence.
