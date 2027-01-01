# K9 Archives — Technical Architecture and Milestone Plan

Status: Architecture baseline, 2027-01-01
Repository: Hueblot/k9-archives
Production baseline: main
Planning branch: planning/architecture-milestone-001

## 1. Product direction

K9 Archives is a canine research and intelligence platform. It must support reliable, traceable records before adding advanced interpretations. The platform is not a registry and must not imply that user-submitted information is officially verified unless evidence and a verification workflow support that claim.

Brand direction:
- Preserve the supplied gold metallic paw emblem exactly: no redrawing, stretching, simplification, or substitution.
- Black marble / deep charcoal foundation.
- Platinum and chrome for primary surfaces, borders, and typography.
- Electric blue for active controls and analytical emphasis.
- Champagne gold for restrained prestige accents.
- Keep the visual character of the existing pedigree certificate and pedigree workspace while improving responsive layout, readability, and accessibility.

## 2. Current repository baseline (observed)

- Existing application is primarily a single-page HTML/CSS/JavaScript application in index.html.
- Vercel configuration exists; repository homepage is https://k9-archives.vercel.app.
- The browser application calls Supabase REST endpoints directly and contains a browser-safe publishable key. Never move a service-role key or other server secret into browser code.
- Supabase setup documentation and five SQL migrations exist:
  1. dogs archive and public approved-record access
  2. member ownership and row-level security
  3. administrator authorization
  4. private pedigree photo storage
  5. proprietary paid pedigree print storage and order entitlements
- A Supabase Edge Function exists for worldwide search and expects Google Custom Search credentials in server-side environment variables.
- Existing code supports dog records, member accounts, pedigree data, ancestor records, and generation depths. The current schema stores pedigree data as JSONB on dogs.
- The setup guide says credit checkout/balance deductions and paid print delivery are not active until trusted Stripe server functions, webhook verification, and the relevant deployment steps are completed.
- The repository has open draft pull requests, including pedigree layout/generation-depth work. Do not overwrite, close, or merge those as part of this plan. Review and reconcile them before any production-facing change.
- Repository contents do not prove that each SQL migration has been applied to the live Supabase project or that production environment settings are correct. Verify those separately before relying on them.

## 3. Target architecture

### A. Web experience
Keep the existing Vercel-hosted application as the current production shell while we progressively separate responsibilities into maintainable modules. Do not perform a wholesale rewrite as the first step.

Planned application areas:
- Public discovery and dog search
- Dog profile and evidence timeline
- Pedigree Studio (3–10 generations)
- Analysis Room (relationship finder, common ancestors, COI, ancestor contribution, pedigree comparison)
- Member workspace and saved research
- Admin review and record governance
- Later: genetics, health, performance, conformation/gait, breeding decision support, and research reports

### B. Data and backend
Use the existing Supabase project as the initial system of record, subject to a live configuration and migration audit.

Core services:
- PostgreSQL: canonical dog records, relationships, source evidence, health/genetic/performance records, analysis snapshots, and audit events.
- Supabase Auth: member identity and sessions.
- Row Level Security: public, member, reviewer, and administrator access enforcement.
- Supabase Storage: private dog/ancestor media and protected report assets.
- Supabase Edge Functions: privileged workflows and third-party integrations.
- Vercel: web delivery and deployment.

All privileged operations (payment confirmation, paid report release, admin-only integrations, secret-bearing provider calls) must run server-side. The browser must never receive service-role or payment secrets.

### C. Canonical data model — target
Preserve current tables and compatibility while evolving toward normalized entities:
- dogs: identity, breed, sex, date of birth, registration identifiers, record status, owner, and provenance.
- dog_relationships: child dog, parent dog, relationship type (sire/dam), evidence/source, and confidence. Add constraints to prevent a dog being its own ancestor and duplicate parent edges.
- pedigree_snapshots: immutable or versioned pedigree inputs used for a particular analysis/report.
- sources and record_evidence: source URL/name, document reference, submitter, capture date, review status, and verification notes.
- media_assets: private storage path, linked dog, media type, owner, and access classification.
- genetic_tests: laboratory, panel, result, date, evidence, and interpretation version.
- health_events: structured screening or veterinary event, date, result, provider, and evidence.
- litters and breeding_events: sire, dam, dates, offspring links, and outcomes.
- performance_records: titles, working certifications, competition or standardized assessment results, dates, and evidence.
- analysis_runs: algorithm/version, input snapshot, outputs, assumptions, and created_by.
- audit_events: actor, action, entity, timestamp, and before/after metadata where appropriate.

Migration strategy: introduce normalized relationship/evidence tables incrementally, backfill from existing pedigree_data JSONB, validate parity, then make normalized records canonical. Do not remove the existing JSONB field until migration and rollback criteria are satisfied.

## 4. Analysis integrity rules

- Missing data is unknown, never a positive health or genetic result.
- Every calculated result records its inputs, algorithm version, generation depth, and limitations.
- COI must use a documented pedigree method (Wright path method or a validated equivalent), identify common ancestors, and disclose incomplete pedigree depth. Do not label a result as a complete genetic diversity measurement.
- Ancestor contribution, AVK, and pedigree completeness must define their denominators and treatment of repeated ancestors.
- Genetic or health interpretations must cite an appropriate laboratory report or authoritative reference and must not be presented as a veterinary diagnosis.
- AI-generated conclusions must separate facts, inference, and uncertainty.
- Public search results and imported records must retain source attribution and review status.

## 5. Security and governance

- Apply least-privilege RLS policies and test them for anonymous, member, reviewer, and administrator roles.
- Keep administrator authorization in server-enforced policies; hiding UI controls is not security.
- Validate uploads by MIME type, size, ownership, and storage path.
- Keep private media and paid reports in private buckets with short-lived signed access where appropriate.
- Never expose service-role keys, Stripe secrets, or provider API keys in the browser or repository.
- Keep record corrections and approvals auditable.
- Establish consent, takedown, and data correction processes for submitted or imported records.

## 6. First working development milestone — M001

Title: Trusted Dog Records + Pedigree Integrity

Goal: Make the existing dog/pedigree foundation dependable before expanding into additional analysis categories.

Deliverables:
1. Audit the current main branch and open pedigree pull requests; identify the canonical code path without merging unreviewed work.
2. Build a documented schema map for the current dogs and pedigree_data JSONB structures.
3. Define and implement a normalized dog_relationships migration in a separate reviewed change, including parent role, uniqueness, self-parent prevention, indexes, RLS, and provenance fields.
4. Add a safe backfill path from existing pedigree_data to relationship rows, with dry-run counts and duplicate/conflict reporting.
5. Make pedigree rendering read from a single adapter that can use normalized rows while preserving current saved-pedigree compatibility.
6. Add automated tests for 3–10 generation display, missing ancestors, duplicate ancestors/common ancestors, parent-role correctness, and malformed/cyclic relationship input.
7. Add calculation fixtures for pedigree completeness and COI, including a hand-checkable example and incomplete-pedigree behavior.
8. Add a visible provenance state to dog/ancestor records: user-submitted, imported, reviewed, or verified, without conflating those states.

Acceptance criteria:
- Existing production flows remain intact.
- No production database migration is applied until reviewed against the live schema and backed up.
- A dry run reports how many current pedigree nodes can be migrated and which records need manual resolution.
- Existing 3–10 generation pedigrees render consistently.
- Tests demonstrate that missing ancestors do not become zero-risk or verified claims.
- No secrets are added to source control.
- Deployment occurs only after review and an explicit production release decision.

## 7. Next milestones

- M002: Pedigree analysis engine (COI, common ancestors, ancestor contribution, AVK, completeness, comparison).
- M003: Evidence-backed dog archive search and record review workflows.
- M004: Genetics and health record integration.
- M005: Breeding analysis and litter outcome tracking.
- M006: Performance, temperament, conformation, and gait records.
- M007: Research reporting, AI assistant, APIs, and partner integrations.

## 8. Release discipline

Work on feature branches and review pull requests. Preserve the current main branch and production site until a change passes tests and the user approves release. Maintain database backups and a tested rollback path for every schema change.
