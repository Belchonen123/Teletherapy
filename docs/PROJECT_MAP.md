# Project Map

_Last updated: 2026-05-15_

This file is the source of truth for project structure, conventions, and the planned architecture for the Teletherapy AI Virtual Worker build. Agents working on this codebase MUST read this file and `AGENT_RULES.md` before creating, moving, or renaming files.

If anything in a task conflicts with this map, stop and ask for a repo-level decision. Do not invent new top-level directories silently.

---

## Source baseline

This version supersedes the stale `docs/PROJECT_MAP.md` captured in the code review export. The old map still says the project is at “end of prompt 20,” but the exported repo already contains matching/scheduling, video/session, notes, billing, eligibility, denials, AR, compliance, and staff auth work.

Baseline reviewed:

- External code review export generated `2026-05-12 22:10:09 -04:00`.
- Workspace: `C:\Users\belch\Desktop\Codex\Teletherapy`.
- Branch: `integrate/claude-xenodochial-curran`.
- HEAD: `42c750c`.
- Included files: `1104`.

Working assumption: root paths are the live target. `.claude/worktrees/*` paths are review/worktree artifacts unless a task explicitly says to inspect them.

---

## North star

The app is no longer just a teletherapy portal. The target is the book’s AI Virtual Worker operating system:

1. **Interfaces** — voice, SMS, email, patient portal, staff dashboard, video session, payor portal.
2. **Workers** — Maya, Iris, Ezra, Nora, Scribe, Clara, Dina, Ramon.
3. **Tools** — typed actions with schemas, permission scopes, audit rows, and failure modes.
4. **Memory** — episodic, semantic, procedural.
5. **Data** — patients, intakes, appointments, claims, denials, balances, consents.
6. **Vendors** — Retell/Twilio or equivalent, Resend, Daily.co, clearinghouse, Stripe, Browser Use, hosting.
7. **Governance** — Agent Inbox, audit logs, cost meter, launch gates, sampling.

The platform sentence: **role-based agents, typed tools, layered memory, audited actions, cost visibility, patient-facing interfaces, and human governance that scales.**

---

## Build sequence reference

### Legacy 80-prompt sequence

Keep this sequence as historical context only:

- Prompts 1-10: Foundation — built.
- Prompts 11-20: Patient onboarding — built.
- Prompts 21-30: Therapist matching and scheduling — substantially built.
- Prompts 31-40: Telehealth video — substantially built.
- Prompts 41-50: Clinical documentation with AI — partially built.
- Prompts 51-60: Billing and revenue cycle — substantially built/expanded.
- Prompts 61-70: Operations AI / Virtual Workers — **not yet built as a unified worker layer**.
- Prompts 71-80: Mobile, polish, launch — partially represented by compliance docs, but not launch-gated.

### New Codex build sequence

The next build should follow the AI Virtual Worker architecture, not the stale prompt index.

| Sequence | Build block                          |           Status | Primary outcome                                                                                                                                        |
| -------- | ------------------------------------ | ---------------: | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A0       | Stabilize current repo map           |            Built | Updated `docs/PROJECT_MAP.md`, current structure recognized, stale prompt position removed.                                                            |
| A1       | Worker foundation schema             |            Built | `agentWorkers`, `agentTools`, `agentPrompts`, `agentActions`, `agentEscalations`, `agentCost`, `memoryEpisodic`, `memorySemantic`, `memoryProcedural`. |
| A2       | Agent runner + typed tool registry   | Built first pass | `lib/agents/*` runtime enforcing permissions, costs, approval gates, and action logs; billing/denial tools are typed and gated.                       |
| A3       | Ramon / Agent Inbox                  | Built first pass | One staff queue for risky worker exceptions and human review.                                                                                          |
| A4       | Prompt registry + Anthropic preamble | Built first pass | Versioned prompts under `lib/anthropic/*`; PHI preamble and instrumented wrapper present.                                                              |
| A5       | Maya                                 | Built sandbox    | Voice/front-door worker in sandbox mode; Retell phone-number connection is gated by admin, public HTTPS webhook, BAA flag, and manual agent setup.     |
| A6       | Iris                                 | Partial          | Intake/session worker helpers exist, but no dedicated `convex/iris.ts` module yet.                                                                     |
| A7       | Ezra                                 | Partial          | Eligibility/auth worker behavior extends existing eligibility/authorization modules; no dedicated `convex/ezra.ts` module yet.                         |
| A8       | Nora                                 | Built sandbox    | Matching, booking, video-room, reminder worker around current scheduling stack.                                                                         |
| A9       | Scribe                               | Built sandbox    | Clinical documentation assistant drafts only; clinician review/signature remains required.                                                             |
| A10      | Clara                                | Built first pass | Signed-note-to-clean-claim worker.                                                                                                                     |
| A11      | Dina                                 | Built first pass | Denial/appeal/AR recovery worker.                                                                                                                      |
| A12      | Compliance, cost, launch gates       | Built first pass | AI Workforce Ledger, Compliance Console, vendor matrix, launch readiness.                                                                              |
| A13      | Final integration sweep              | Current docs     | Clearinghouse/revenue-cycle smoke checklist documents the end-to-end mock lifecycle and go-live blockers.                                             |

Do **not** jump directly to Maya. Build the worker skeleton first. A charming phone demo without action logs, memory, tool permissions, and escalation is not a product. It is liability wearing cologne.

---

## Current file structure — built or present

The following map reflects files present in the exported repo, not only the stale project map.

### Root / config

- `.gitignore`, `.prettierignore`, `.prettierrc` — formatting and ignore rules.
- `eslint.config.mjs` — Next/TypeScript/Prettier ESLint config.
- `package.json` — scripts: `dev`, `build`, `start`, `lint`, `format`, `format:write`.
- `AGENTS.md` — primary durable Codex instructions for this repo.
- `AGENT_RULES.md` — compatibility pointer for older prompts; summarizes critical healthcare, PHI, AI worker, and claims safety rules and defers to `AGENTS.md`.
- `postcss.config.mjs`, `tsconfig.json`, `next.config.*` if present in repo root.
- `_codex_backups/` — cleanup candidate; do not rely on this as source code.
- `next-*.log` / `dev-*.log` — cleanup candidate; never commit runtime logs.

### app/ — Next.js App Router

#### Public, auth, account, settings

- `app/page.tsx` — public landing page.
- `app/layout.tsx`, `app/globals.css`, `app/app-providers.tsx` — app shell/providers/global styling.
- `app/account/page.tsx` — patient home; staff redirects should go to `/staff`.
- `app/dashboard/page.tsx` — dashboard surface.
- `app/settings/page.tsx`, `app/settings/license/page.tsx` — settings and license surfaces.
- `app/sign-in/[[...sign-in]]/page.tsx`, `app/sign-up/[[...sign-up]]/page.tsx`, `app/sign-out/page.tsx` — patient auth surfaces.
- `app/mfa-required/page.tsx` — staff MFA gate.
- `app/dev/roles/page.tsx` — local development role switcher.

#### Patient workspace

- `app/patient/register/page.tsx` — registration/intake start.
- `app/patient/intake/presenting-concerns/page.tsx` — presenting concerns.
- `app/patient/insurance/page.tsx` — insurance capture.
- `app/patient/consents/page.tsx` — consent forms.
- `app/patient/screenings/page.tsx` — screening hub.
- `app/patient/screenings/phq9/page.tsx`, `app/patient/screenings/gad7/page.tsx`, `app/patient/screenings/cssrs/page.tsx` — clinical screeners.
- `app/patient/find-care/page.tsx`, `app/patient/find-care/[therapistId]/page.tsx` — therapist search/directory.
- `app/patient/matches/page.tsx` — match recommendations.
- `app/patient/book/[therapistId]/page.tsx` — booking flow.
- `app/patient/appointments/page.tsx` — appointment list.
- `app/patient/appointments/[appointmentId]/confirmed/page.tsx` — appointment confirmation.
- `app/patient/appointments/[appointmentId]/manage/page.tsx` — appointment management.
- `app/patient/appointments/[appointmentId]/running-late/page.tsx` — running-late workflow.
- `app/patient/session/[appointmentId]/page.tsx`, `app/patient/session/[appointmentId]/session-client.tsx` — video session surface.
- `app/patient/messages/page.tsx`, `app/patient/messages/messages-client.tsx` — secure messages.
- `app/patient/homework/page.tsx`, `app/patient/homework/[assignmentId]/page.tsx` — homework.
- `app/patient/billing/page.tsx`, `app/patient/billing/ui.tsx` — patient billing readiness/balance/payment surface.
- `app/patient/recordings/page.tsx`, `app/patient/recordings/[fileAssetId]/page.tsx` — recordings.
- `app/patient/treatment-plan/page.tsx` — treatment plan acknowledgement/review.
- `app/patient/dependents/page.tsx`, `app/patient/claim-minor/page.tsx` — dependent/minor flows.
- `app/patient/waitlist/page.tsx`, `app/patient/waitlist/waitlist-client.tsx` — waitlist.
- `app/patient/series-proposals/page.tsx`, `app/patient/series/[seriesId]/confirmed/page.tsx` — recurring-series proposal flow.
- `app/patient/open/route.ts` — patient open route.

#### Staff workspace

- `app/staff/page.tsx` — primary staff dashboard.
- `app/staff/daily-schedule-client.tsx` — staff schedule client component.
- `app/staff/appointments/page.tsx` — appointment worklist.
- `app/staff/appointments/[appointmentId]/edit/page.tsx` — appointment edit.
- `app/staff/appointments/[appointmentId]/override/page.tsx` — staff override.
- `app/staff/schedule/page.tsx` — full schedule view.
- `app/staff/availability/page.tsx` — therapist availability management.
- `app/staff/matching/page.tsx` — matching console.
- `app/staff/patients/page.tsx`, `app/staff/patients/[patientId]/page.tsx` — patient panel/chart.
- `app/staff/patients/[patientId]/authorizations/page.tsx`, `app/staff/patients/[patientId]/authorizations/ui.tsx` — patient auths.
- `app/staff/patients/[patientId]/homework/page.tsx` — patient homework.
- `app/staff/patients/[patientId]/recordings/page.tsx` — patient recordings.
- `app/staff/patients/[patientId]/reports/page.tsx`, `app/staff/patients/[patientId]/reports/new/page.tsx` — reports.
- `app/staff/patients/[patientId]/treatment-plan/page.tsx` — treatment planning.
- `app/staff/session/[appointmentId]/page.tsx`, `app/staff/session/[appointmentId]/session-client.tsx` — clinician session cockpit.
- `app/staff/session/[appointmentId]/handoff/page.tsx`, `app/staff/session/[appointmentId]/handoff/ui.tsx` — session handoff.
- `app/staff/notes/page.tsx`, `app/staff/notes/[noteId]/page.tsx`, `app/staff/notes/[noteId]/ui.tsx` — clinical notes queue/editor.
- `app/staff/alerts/page.tsx` — staff alerts/crisis surface.
- `app/staff/supervision/page.tsx` — supervision queue.
- `app/staff/reengagement/page.tsx` — reengagement operations.
- `app/staff/capacity/page.tsx` — capacity surface.
- `app/staff/credentialing/page.tsx`, `app/staff/credentialing/providers/[therapistId]/page.tsx`, `app/staff/credentialing/providers/[therapistId]/ui.tsx` — credentialing.
- `app/staff/therapists/page.tsx`, `app/staff/therapists/profile/page.tsx` — therapist directory/profile management.
- `app/staff/portal/page.tsx` — staff portal.
- `app/staff/recordings/[fileAssetId]/page.tsx` — recording access.
- `app/staff/reports/mandatory/[reportId]/page.tsx` — mandatory report record.
- `app/staff/series-proposals/page.tsx` — recurring-series proposal management.
- `app/staff/dev-tools/page.tsx` — development tools.
- `app/staff/actions/add-note/page.tsx`, `app/staff/actions/message/page.tsx`, `app/staff/actions/start-session/page.tsx` — quick staff actions.
- `app/staff/open/[role]/route.ts` — staff open route.

#### Staff auth

- `app/staff/sign-in/[[...sign-in]]/page.tsx` — staff sign-in.
- `app/staff/sign-in/admin/[[...sign-in]]/page.tsx` — admin sign-in.
- `app/staff/sign-in/supervisor/[[...sign-in]]/page.tsx` — supervisor sign-in.
- `app/staff/sign-in/therapist/[[...sign-in]]/page.tsx` — therapist sign-in.
- `app/staff/sign-in/gate/[role]/page.tsx` — role-specific gate.
- `app/staff/sign-up/[[...sign-up]]/page.tsx` — staff sign-up.
- `app/staff/sign-up/admin/[[...sign-up]]/page.tsx`, `app/staff/sign-up/supervisor/[[...sign-up]]/page.tsx`, `app/staff/sign-up/therapist/[[...sign-up]]/page.tsx` — role-specific sign-up.
- `app/staff/sign-up/claim/[role]/route.ts` — staff role claim.
- `app/staff/sign-up/pending/page.tsx` — pending approval.

#### Admin workspace

- `app/admin/page.tsx` — admin dashboard.
- `app/admin/users/page.tsx` — user/role administration.
- `app/admin/patients/page.tsx`, `app/admin/patients/[patientId]/page.tsx` — admin patient views.
- `app/admin/therapists/page.tsx` — admin therapist management.
- `app/admin/marketing/page.tsx`, `app/admin/marketing/reviews/page.tsx` — marketing/reviews.
- `app/admin/waitlist/page.tsx`, `app/admin/waitlist/waitlist-client.tsx` — waitlist admin.
- `app/admin/reports/cancellations/page.tsx`, `app/admin/reports/no-show-predictions/page.tsx`, `app/admin/reports/notes-aging/page.tsx` — reporting.

#### Billing and revenue cycle surfaces

- `app/staff/billing/page.tsx` — billing dashboard.
- `app/staff/billing/eligibility/page.tsx` — eligibility.
- `app/staff/billing/authorizations/page.tsx` — authorizations.
- `app/staff/billing/authorizations/bot/page.tsx` — authorization bot/packet drafting.
- `app/staff/billing/drafts/page.tsx`, `app/staff/billing/drafts/ui.tsx` — draft charges/claims.
- `app/staff/billing/scrub/page.tsx`, `app/staff/billing/scrub/ui.tsx` — claim scrubber.
- `app/staff/billing/claims/page.tsx`, `app/staff/billing/claims/claims-worklist.tsx`, `app/staff/billing/claims/medicaid-readiness.tsx` — claim worklists/readiness.
- `app/staff/billing/claims/[claimId]/page.tsx`, `app/staff/billing/claims/[claimId]/actions.tsx` — claim detail/actions.
- `app/staff/billing/batches/page.tsx`, `app/staff/billing/batches/ui.tsx` — claim batches.
- `app/staff/billing/era/page.tsx`, `app/staff/billing/era/ui.tsx` — ERA.
- `app/staff/billing/post/page.tsx`, `app/staff/billing/post/ui.tsx` — posting.
- `app/staff/billing/denials/page.tsx`, `app/staff/billing/denials/[claimId]/page.tsx`, `app/staff/billing/denials/[claimId]/ui.tsx` — denials.
- `app/staff/billing/appeals/page.tsx` — appeals.
- `app/staff/billing/ar/page.tsx`, `app/staff/billing/ar/ui.tsx` — accounts receivable.
- `app/staff/billing/statements/page.tsx`, `app/staff/billing/statements/ui.tsx` — statements.
- `app/staff/billing/payment-plans/page.tsx`, `app/staff/billing/payment-plans/ui.tsx` — payment plans.
- `app/staff/billing/adjustments/page.tsx`, `app/staff/billing/adjustments/ui.tsx` — adjustments.
- `app/staff/billing/reports/page.tsx` — billing reports.
- `app/staff/billing/replay-lab/page.tsx` — Claim Replay Lab for synthetic clearinghouse lifecycle QA, persisted expected-vs-actual replay runs, local 837P validation, mock 999/277CA/835 ingestion, Dina handoff visibility, and Optum sandbox readiness.
- `app/staff/billing/patients/[patientId]/page.tsx`, `app/staff/billing/patients/[patientId]/billing-setup.tsx` — patient billing setup.

#### API routes

Current APIs include auth/webhooks, patient registration, insurance, consents, screenings, appointment confirmation/cancellation/reschedule, payments, Stripe webhook, Twilio SMS, Daily token, transcription token, homework, treatment plan export/suggest/acknowledgement, supervision approve/reject, staff patient export, authorization packet PDF, credentialing packet, demo request, feedback, and site chat.

Important known AI-related routes:

- `app/api/intake/presenting-concerns/route.ts` — currently uses OpenAI in the old map/export; migrate PHI content to Anthropic and move prompts to `lib/anthropic/intake/summary.ts`.
- `app/api/site-chat/route.ts` — currently uses OpenAI in the old map/export; migrate or explicitly keep as non-PHI marketing only after vendor review.
- `app/api/homework/reflective-prompt/route.ts` — Anthropic-gated direct fetch appears in the export; move prompt logic into prompt registry.

### app/actions/ — server actions

- `app/actions/admin-users.ts` — admin role management.
- `app/actions/admin-marketing.ts` — marketing admin.
- `app/actions/authorization-bot.ts` — authorization packet generation.
- `app/actions/availability.ts` — availability rules/blocks.
- `app/actions/clinical-alerts.ts` — clinical alert contacts.
- `app/actions/dev-role.ts` — dev role switching.
- `app/actions/mandatory-report.ts` — mandatory reporting.
- `app/actions/matching.ts`, `app/actions/matching-admin.ts` — matching actions.
- `app/actions/recurring.ts`, `app/actions/series.ts` — recurring series.
- `app/actions/reengagement.ts` — reengagement.
- `app/actions/screening-assignments.ts` — screening assignment.
- `app/actions/staff-appointments.ts` — staff appointment overrides.
- `app/actions/therapists.ts` — therapist profile/compliance actions.
- `app/actions/treatment-plan.ts` — treatment plan actions.

### convex/ — backend modules

#### Core identity, patients, access, files, audit-adjacent

- `convex/schema.ts` — single source of truth for tables/indexes. Append-only unless explicitly approved.
- `convex/auth.ts` — Clerk/user linkage and roles.
- `convex/_lib/actor.ts` — actor helper layer.
- `convex/patientAccess.ts` — patient access / context resolution. Do not duplicate or bypass.
- `convex/patients.ts`, `convex/patientHome.ts`, `convex/patientChart.ts`, `convex/patientTimeline.ts` — patient records/chart/timeline.
- `convex/files.ts` — file metadata/storage attachment.
- `convex/settings.ts` — settings.
- `convex/devSeed.ts` — development seeding.
- `convex/_generated/*` — generated; never edit.

#### Intake, consents, screenings, crisis

- `convex/intake.ts` — intake flow.
- `convex/insurance.ts` — insurance profiles/cards.
- `convex/consents.ts` — consent versions/signatures.
- `convex/screenings.ts` — PHQ-9/GAD-7/C-SSRS responses and scoring.
- `convex/crisis.ts`, `convex/crisisClassifier.ts` — crisis/alert logic.
- `convex/mandatoryReports.ts` — mandatory reporting.
- `convex/diagnoses.ts` — diagnosis support.
- `convex/policies.ts` — policy support.
- `convex/slidingScale.ts` — sliding-scale support.

#### Scheduling, matching, appointment lifecycle

- `convex/therapists.ts` — therapist directory/profiles.
- `convex/availability.ts` — weekly availability, one-off blocks, preferences.
- `convex/matching.ts` — therapist matching.
- `convex/bookings.ts` — booking mutations/queries.
- `convex/appointments.ts`, `convex/appointmentManagement.ts`, `convex/staffAppointments.ts`, `convex/patientAppointments.ts` — appointment lifecycle.
- `convex/staffSchedule.ts` — staff schedule.
- `convex/therapistPatients.ts` — panel management.
- `convex/waitlist.ts` — waitlist.
- `convex/recurring.ts`, `convex/series.ts` — recurring appointments/series.
- `convex/reminders.ts` — reminders.
- `convex/noShowPredictions.ts` — no-show prediction/ops.
- `convex/reengagement.ts` — reengagement campaigns.

#### Video/session/transcripts/recordings

- `convex/video.ts`, `convex/videoRooms.ts` — video room/session support.
- `convex/sessionTools.ts` — session utilities.
- `convex/transcripts.ts` — transcripts.
- `convex/recordings.ts` — recordings.
- `convex/handoff.ts`, `convex/handoffInternal.ts`, `convex/handoffInternalMutations.ts`, `convex/handoffInternalQueries.ts` — session handoff.

#### Clinical documentation, treatment, supervision

- `convex/notes.ts`, `convex/structuredNotes.ts` — clinical notes and structured notes.
- `convex/treatmentPlans.ts` — treatment plans.
- `convex/homework.ts`, `convex/homeworkInternal.ts` — homework.
- `convex/supervision.ts` — supervision review.
- `convex/outcomesBot.ts` — outcomes bot/ops.

#### Billing and revenue cycle

- `convex/billing.ts`, `convex/billingBot.ts`, `convex/billingReports.ts` — billing dashboard/bot/reports.
- `convex/patientBilling.ts` — patient-facing billing.
- `convex/feeSchedule.ts` — fee schedules.
- `convex/eligibility.ts` — eligibility checks/cache.
- `convex/authorizations.ts`, `convex/authorizationBot.ts` — authorizations and auth packet drafting.
- `convex/claims.ts` — claims lifecycle.
- `convex/denials.ts` — denials.
- `convex/appeals.ts` — appeals.
- `convex/ar.ts` — accounts receivable.
- `convex/era.ts` — ERA posting/metrics.
- `convex/superbills.ts` — superbills.

#### Communications, marketing, operations

- `convex/secureMessages.ts` — secure messages.
- `convex/marketingBot.ts` — marketing bot.
- `convex/credentialing.ts` — credentialing.
- `convex/demoRequests.ts` — demo requests.
- `convex/feedback.ts` — feedback.
- `convex/reports.ts` — reports.
- `convex/crons.ts` — scheduled jobs.
- `convex/hello.ts` — placeholder/demo.

### lib/ — shared utilities

- `lib/auth/roles.ts`, `lib/auth/server.ts` — role and server auth helpers.
- `lib/convex-server.ts` — server-side Convex client.
- `lib/field-encryption.ts` — load-bearing field encryption. Do not modify without explicit approval.
- `lib/patient-context.ts`, `lib/patient-context-server.ts` — active patient context.
- `lib/patient-registration.ts`, `lib/patient-insurance.ts` — patient intake helpers.
- `lib/consent-forms.ts`, `lib/consent-pdf.ts` — consent templates/PDF.
- `lib/phq9.ts`, `lib/gad7.ts`, `lib/cssrs.ts` — screening scoring.
- `lib/clinical-tools.ts`, `lib/note-templates.ts`, `lib/treatment-plan-pdf.ts` — clinical helpers.
- `lib/mandatory-reporting.ts`, `lib/mandatory-report-pdf.ts` — mandatory reporting.
- `lib/matching.ts` — matching logic.
- `lib/cpt.ts`, `lib/icd10-mental-health.ts`, `lib/x12.ts` — billing/coding/X12 helpers.
- `lib/prior-auth-pdf.ts` — prior-auth packet PDF.
- `lib/stripe.ts` — Stripe helper.
- `lib/demo-request-schema.ts`, `lib/settings.ts`, `lib/utils.ts` — general helpers.

Current gap: `lib/agents/*`, `lib/anthropic/*`, `lib/payors/*`, `lib/compliance/*`, `lib/retell.ts`, and `lib/browserUse.ts` are not established as the unified AI worker runtime layer. Add them only according to the planned structure below.

### components/

- `components/ui/*` — shadcn primitives. Do not modify directly unless prompt explicitly approves.
- `components/app-nav.tsx` — app navigation.
- `components/auth/*` — auth shell/status/sign-out.
- `components/account-profile-panel.tsx`, `components/settings/settings-client.tsx` — account/settings.
- `components/patient-registration/*`, `components/patient-insurance/*`, `components/patient-consents/*`, `components/patient-screenings/*`, `components/patient-dependents/*` — patient onboarding.
- `components/booking/*`, `components/availability/*`, `components/therapist-directory/*` — booking/availability/directory.
- `components/video/*` — Daily room, prejoin, chat, waiting room.
- `components/homework/*`, `components/treatment-plan/*` — homework/treatment plan.
- `components/staff/*` — staff components, including `patient-chart-editor.tsx`.
- `components/supervision/*` — supervision.
- `components/admin/*` — admin charts/search.
- `components/mandatory-reporting/*` — mandatory reporting.
- `components/site/*`, `components/site-chatbot.tsx` — marketing site/chatbot.

### docs/ and compliance/

- `docs/PROJECT_MAP.md` — this file.
- `docs/auth-checklist.md` — auth/MFA/manual tests.
- `docs/compliance-checklist.md` — pointer to `compliance/`.
- `compliance/checklist.md` — HIPAA readiness checklist.
- `compliance/vendors.md` — vendor inventory and BAA status.
- `compliance/backups-and-recovery.md` — backup/restore control.
- `compliance/breach-response.md` — breach response.
- `compliance/retention-policy.md` — retention policy.
- `compliance/dpa-template.md` — DPA template.

Do not create a new `docs/compliance/*` tree. Compliance docs currently live in root `compliance/` plus `docs/compliance-checklist.md` pointer.

---

## Current git hygiene warning

The export shows many modified and untracked files. Before heavy AI-worker work, Codex should run a planning pass that lists changed files and avoids destructive cleanup.

Known untracked/cleanup candidates from the export include:

- `_codex_backups/`
- `next-3333.err.log`
- `next-3333.out.log`
- any `dev-*.log`, `next-*.log`, `.codex-dev-*`, `.codex-start-*` files.

Do not delete source files casually. Delete logs/backups only when the task explicitly authorizes cleanup.

---

## Critical gaps to close next

### 1. Worker foundation is missing

Add the accountable-labor skeleton before adding more worker behavior:

- `agentWorkers`
- `agentTools`
- `agentPrompts`
- `agentActions`
- `agentEscalations`
- `agentCost`
- `memoryEpisodic`
- `memorySemantic`
- `memoryProcedural`

Book terminology may use snake_case. Convex table names should remain camelCase unless the repo explicitly decides otherwise.

### 2. No unified Agent Inbox yet

There are many queues: alerts, notes, billing, denials, authorizations, AR. The book requires one review cockpit: Ramon / Agent Inbox. Every risky worker action must land there with summary, evidence, recommendation, owner role, SLA, status, and human decision.

### 3. AI prompt architecture is fragmented

Current export shows direct Anthropic fetches in some modules and OpenAI usage in legacy intake/site-chat routes. Move PHI/clinical prompts into `lib/anthropic/<feature>/*` with a shared preamble and version registry. No PHI prompt should live inline inside an API route.

### 4. Cost meter is missing

The AI workforce needs a payroll table. Log model cost, voice cost, SMS cost, browser cost, human review minutes, recovered dollars, and workflow outcome. No cost row, no autonomy expansion.

### 5. Worker tools are not centralized

Existing modules perform real work, but there is no common typed tool registry that enforces side-effect permissions. Build `lib/agents/tool-registry.ts` and require every worker tool call to pass through it.

### 6. Compliance/launch gates need product surfaces

Compliance docs exist, but the platform still needs data-backed launch gates, worker status, vendor BAA readiness, prompt/tool approvals, incident/evidence exports, and AI Workforce Ledger dashboards.

### 7. Access-control review remains load-bearing

The export flags row-level PHI access concerns in clinical and billing modules. Any worker work must preserve or strengthen `resolveContextForActor`, role guards, audit logging, and row-level checks. Do not let agent convenience become horizontal escalation with better branding.

---

## Planned file structure — AI Virtual Worker layer

### A1 — Worker foundation schema

Add or extend:

- `convex/schema.ts` — append-only tables and indexes.
- `convex/agentWorkers.ts` — worker registry seed/list/update.
- `convex/agentTools.ts` — tool registry seed/list.
- `convex/agentPrompts.ts` — prompt registry seed/list/versioning.
- `convex/agentActions.ts` — immutable model/tool/human-action log.
- `convex/agentEscalations.ts` — Ramon inbox data layer.
- `convex/agentCost.ts` — cost ledger.
- `convex/memoryEpisodic.ts` — append-only worker/patient/workflow events.
- `convex/memorySemantic.ts` — canonical facts and proposed fact updates.
- `convex/memoryProcedural.ts` — clinic/payor playbooks.

Minimum seeded workers:

- `maya` — Front Door / voice and SMS intake coordinator.
- `iris` — Conversational intake worker.
- `ezra` — Eligibility and authorization worker.
- `nora` — Matching, booking, video-room, and reminder worker.
- `scribe` — Clinical documentation assistant.
- `clara` — Billing and clean-claim worker.
- `dina` — Denial and AR recovery worker.
- `ramon` — Human loop / Agent Inbox coordinator.

Default status for every worker: `shadow`.

### A2 — Agent runtime and typed tool registry

Add:

- `lib/agents/types.ts`
- `lib/agents/runner.ts`
- `lib/agents/tool-registry.ts`
- `lib/agents/model-router.ts`
- `lib/agents/context.ts`
- `lib/agents/redaction.ts`

The runner must:

- Load worker config.
- Build minimum necessary context.
- Enforce tool permissions.
- Block disabled tools.
- Convert approval-required tools into escalations.
- Write `agentActions` for model calls, tool calls, messages, writes, failures, and human decisions.
- Write `agentCost` estimates.
- Never log raw decrypted PHI.

Initial tool contracts:

- `lookupCallerByPhone`
- `createLeadFromCall`
- `updateLeadFromCall`
- `dispatchIntakeSms`
- `runCrisisClassifier`
- `startIntakeSession`
- `createEligibilityTask`
- `runEligibilityCheck`
- `createMatchRecommendations`
- `holdAppointmentSlot`
- `createVideoRoom`
- `draftClinicalNote`
- `buildDraftClaim`
- `scrubDraftClaim`
- `classifyDenial`
- `draftAppealPacket`
- `createHumanEscalation`

### A3 — Ramon / Agent Inbox

Add:

- `app/staff/agent-inbox/page.tsx`
- `components/staff/agent-inbox.tsx`
- `components/staff/agent-inbox-card.tsx`
- `components/staff/agent-evidence-panel.tsx`
- `convex/agentEscalations.ts` functions:
  - `listOpenAgentEscalations`
  - `listAgentEscalationsByStatus`
  - `getAgentEscalationDetail`
  - `resolveAgentEscalation`
  - `reassignAgentEscalation`
  - `addAgentEscalationNote`

Review modes:

- `approve`
- `edit`
- `reject`
- `decide`
- `author`
- `investigate`
- `escalate`
- `close`

Every human decision must write both an action row and an audit/event row where appropriate.

### A4 — Prompt registry and Anthropic modules

Add:

- `lib/anthropic/preamble.ts`
- `lib/anthropic/types.ts`
- `lib/anthropic/site/ava.ts`
- `lib/anthropic/intake/summary.ts`
- `lib/anthropic/maya/intake-call.ts`
- `lib/anthropic/screenings/triage.ts`
- `lib/anthropic/eligibility/benefit-parser.ts`
- `lib/anthropic/notes/soap.ts`
- `lib/anthropic/notes/dap.ts`
- `lib/anthropic/notes/birp.ts`
- `lib/anthropic/notes/intake.ts`
- `lib/anthropic/notes/discharge.ts`
- `lib/anthropic/notes/treatment-plan.ts`
- `lib/anthropic/billing/claim-builder.ts`
- `lib/anthropic/billing/denial-classifier.ts`
- `lib/anthropic/billing/appeal-drafter.ts`
- `lib/anthropic/escalation/summary.ts`

Every prompt module exports:

- `promptKey`
- `version`
- `model`
- input type/schema
- output type/schema
- `buildPrompt()`
- policy notes

Hard rules:

- No AI therapy.
- No AI diagnosis.
- No autonomous final crisis assessment.
- No AI note signing.
- No final clinical necessity narrative without clinician review.
- No invented insurance, member, payor, demographic, or billing data.

### A5 — Maya / Front Door

Add or extend:

- `app/staff/maya/page.tsx`
- `components/staff/maya-console.tsx`
- `convex/maya.ts` or `convex/calls.ts`
- `convex/leads.ts` if no existing lead model fits.
- `retell/maya-inbound-new-patient.json`
- `lib/retell.ts`
- `lib/agents/maya-worker.ts`
- `lib/anthropic/maya/intake-call.ts`

Current Retell connection surfaces:

- `app/api/retell/inbound-webhook/route.ts` receives Retell webhook payloads and sandbox fixtures.
- `app/api/retell/status/route.ts` checks configuration and phone-number binding without exposing secrets.
- `app/api/retell/connect-phone/route.ts` is admin-only and binds the configured phone number to the configured agent/webhook only when a public HTTPS URL and `RETELL_BAA_CONFIRMED=true` are present.
- `app/staff/maya/ui.tsx` shows connection readiness and keeps synthetic webhook testing available.

Maya flow:

1. Inbound call or sandbox transcript.
2. Lookup caller by phone with identity-light handling.
3. Determine new vs returning.
4. Capture lead/intake essentials.
5. Run crisis/risk classifier on every turn.
6. Create/resume intake session.
7. Send/sandbox SMS intake link.
8. Write action/memory/cost rows.
9. Escalate crisis, identity uncertainty, legal/minor complexity, or human request to Ramon.

### A6 — Iris / Conversational intake

Extend existing intake/onboarding modules rather than duplicating:

- `convex/intake.ts`
- `convex/insurance.ts`
- `convex/consents.ts`
- `convex/screenings.ts`
- `components/patient-registration/*`
- `components/patient-insurance/*`
- `components/patient-consents/*`
- `components/patient-screenings/*`

Add:

- `lib/agents/intake-worker.ts`
- `components/intake/conversational-form.tsx` if the current patient registration components cannot handle conversational/resume state.
- `convex/intakeReminders.ts` only if reminders cannot fit in `convex/reminders.ts`.

Iris must support save/resume, OCR confidence labels, risk flags, completion reminders, and handoff to Ezra/Nora.

### A7 — Ezra / Eligibility and authorization

Reuse:

- `convex/eligibility.ts`
- `convex/authorizations.ts`
- `convex/authorizationBot.ts`
- `app/staff/billing/eligibility/page.tsx`
- `app/staff/billing/authorizations/page.tsx`
- `app/staff/billing/authorizations/bot/page.tsx`

Add:

- `lib/agents/ezra-worker.ts`
- `app/staff/ezra/page.tsx`
- `app/actions/ezra.ts`
- `lib/payors/types.ts`
- `lib/payors/sandbox-clearinghouse.ts`
- `lib/payors/portal-evidence.ts`
- `lib/anthropic/eligibility/benefit-parser.ts`

Ezra must normalize benefits, cache eligibility, flag prior authorization, rerun stale eligibility before visits, and escalate conflicts or low-confidence parsed benefits. Prompt 12 implements the first sandbox pass by extending `convex/eligibility.ts` and `convex/authorizations.ts`, writing Ezra `agentActions`, and routing coverage blockers to `/staff/agent-inbox`.

### A8 — Nora / Matching, booking, video rooms, reminders

Reuse:

- `convex/matching.ts`
- `convex/bookings.ts`
- `convex/appointments.ts`
- `convex/videoRooms.ts`
- `convex/reminders.ts`
- `app/patient/find-care/*`
- `app/patient/book/[therapistId]/page.tsx`
- `app/patient/appointments/*`
- `app/staff/matching/page.tsx`
- `app/staff/schedule/page.tsx`

Add:

- `lib/agents/booking-worker.ts`
- `lib/agents/matching-worker.ts`
- `lib/agents/nora-worker.ts`
- `convex/nora.ts`
- `app/staff/nora/page.tsx`
- `app/actions/nora.ts`
- `components/staff/nora-console.tsx` if staff review needs a dedicated worker console.

Nora must rank matches, hold/release slots, book visits, create/sandbox video rooms, schedule reminders at T-48/T-24/T-2/T-15, and route unsafe/mismatched cases to Ramon. Prompt 13 implements the first sandbox pass through `convex/nora.ts`, `/staff/nora`, existing reminder scheduling, sandbox video-room metadata, and Nora `agentActions`.

### A9 — Scribe / Clinical documentation assistant

Reuse:

- `convex/notes.ts`
- `convex/structuredNotes.ts`
- `convex/transcripts.ts`
- `convex/treatmentPlans.ts`
- `convex/homework.ts`
- `app/staff/session/[appointmentId]/page.tsx`
- `app/staff/notes/*`

Add:

- `lib/agents/scribe-worker.ts`
- `components/staff/scribe-panel.tsx`
- `components/staff/ai-draft-provenance.tsx`
- `lib/anthropic/notes/*`
- `convex/scribe.ts`

Scribe drafts only. Clinicians sign. Signed notes are immutable except for addenda. Prompt 14 implements the first sandbox pass by extracting `lib/anthropic/notes/structured-note-draft.ts`, adding `convex/scribe.ts`, rendering provenance and a Scribe draft panel in the note editor, and requiring existing section review before final signature.

### A10 — Clara / Billing and clean claims

Reuse:

- `convex/billing.ts`
- `convex/billingBot.ts`
- `convex/claims.ts`
- `convex/era.ts`
- `convex/patientBilling.ts`
- `convex/feeSchedule.ts`
- `convex/superbills.ts`
- `lib/cpt.ts`
- `lib/icd10-mental-health.ts`
- `lib/x12.ts`
- `app/staff/billing/*`

Add:

- `lib/agents/billing-worker.ts`
- `lib/anthropic/billing/claim-builder.ts`
- `lib/billing/claim-scrubber.ts` if scrubber logic does not already have a reusable home.
- `lib/billing/source-field-map.ts`

Clara must generate draft charges from signed notes, build claims, run scrub rules, group batch-ready claims, track sandbox 999/277CA/835 pathways, calculate patient responsibility, and escalate risky billing decisions.

Prompt 15 implements Clara’s first clean-claim pass by adding `convex/clara.ts`, `app/staff/clara/page.tsx`, `app/actions/clara.ts`, `lib/agents/billing-worker.ts`, `lib/anthropic/billing/claim-builder.ts`, `lib/billing/claim-scrubber.ts`, and `lib/billing/source-field-map.ts`. It reuses the current signed note, session, charge, claim, billing scrub, and patient balance tables instead of creating a parallel billing store. Clara can create/reuse a draft charge from a `signed_final` note, run existing deterministic/AI scrub rules, group approved charges into batch-ready candidates, calculate patient responsibility, log `agentActions`, and route scrub/signature blockers into `agentEscalations`.

### A11 — Dina / Denials and AR recovery

Reuse:

- `convex/denials.ts`
- `convex/appeals.ts`
- `convex/ar.ts`
- `convex/claims.ts`
- `app/staff/billing/denials/*`
- `app/staff/billing/appeals/page.tsx`
- `app/staff/billing/ar/*`

Add:

- `lib/agents/denial-worker.ts`
- `lib/anthropic/billing/denial-classifier.ts`
- `lib/anthropic/billing/appeal-drafter.ts`
- `components/staff/billing/denial-recommendation.tsx` if existing pages cannot render worker output cleanly.

Dina must classify CARC/RARC, recommend corrected claim/auth/appeal/write-off review, assemble evidence packets, track deadlines, and propose procedural-memory updates.

Prompt 16 implements Dina’s first denial/AR recovery pass by adding `convex/dina.ts`, `app/staff/dina/page.tsx`, `app/actions/dina.ts`, `lib/agents/denial-worker.ts`, `lib/anthropic/billing/denial-classifier.ts`, and `lib/anthropic/billing/appeal-drafter.ts`. Dina reuses existing claim denial metadata, appeal work items, AR claim details, Agent Inbox, and action logs. Dina can classify denial metadata, assemble an evidence packet from claim/charge/session/note/auth records, create or reuse an appeal work item, recommend appeal/corrected-claim/auth/eligibility/write-off paths, route risky recovery decisions into Agent Inbox, and draft a procedural-memory playbook suggestion for human review.

### A12 — Compliance, cost, launch gates

Add:

- `app/staff/ai-workforce/page.tsx`
- `components/staff/ai-workforce-ledger.tsx`
- `components/admin/cost-meter.tsx`
- `components/admin/compliance-console.tsx`
- `convex/compliance.ts`
- `convex/vendorMatrix.ts`
- `convex/launchReadiness.ts`
- `lib/compliance/evidence-pack.ts`
- `compliance/agent-controls.md`
- `compliance/vendor-matrix.md`
- `docs/launch-playbook.md`
- `docs/pricing-models.md`
- `docs/qa/smoke-test.md`

Prompt 17 implements the first governance pass by adding `/staff/ai-workforce`,
`/admin/compliance-console`, `convex/aiWorkforce.ts`, `convex/compliance.ts`,
`convex/vendorMatrix.ts`, `convex/launchReadiness.ts`,
`components/staff/ai-workforce-ledger.tsx`,
`components/admin/compliance-console.tsx`, `components/admin/cost-meter.tsx`,
`lib/compliance/evidence-pack.ts`, and `compliance/agent-controls.md`.
The ledger rolls up agent action cost by worker and workflow, flags open
escalation pressure, and compares today's spend against worker cost ceilings.
The compliance console exposes launch gates for prompt/tool readiness, urgent
escalations, PHI vendor readiness, runtime vendor gaps, procedural memory, and
autopilot sampling. These controls are operational guardrails for local launch
review and do not replace legal/compliance approval.

### Clearinghouse testing runway

Prompt C1/C9/C10 first pass adds a fail-closed clearinghouse configuration and
Optum sandbox validation-only path. New files include
`lib/clearinghouse/config.ts`, `lib/clearinghouse/adapter.ts`,
`lib/clearinghouse/optum-auth.ts`, `lib/clearinghouse/optum-adapter.ts`,
`lib/clearinghouse/optum-mapper.ts`, `lib/clearinghouse/types.ts`,
`convex/clearinghouseTransactions.ts`, `app/actions/clearinghouse.ts`, and
`docs/clearinghouse-testing.md`. The claim detail page exposes a disabled-by-
default `Validate with Optum Sandbox` action that only runs when
`CLEARINGHOUSE_MODE=optum_sandbox`, `CLAIMS_TEST_ONLY=true`, and production
claims are not allowed. It sends synthetic sandbox values and records only
payload hashes plus safe response metadata.

Launch modes:

- `shadow`
- `suggest`
- `assist`
- `approval`
- `autopilot_sampling`
- `disabled`

Autopilot is not allowed for clinical diagnosis, crisis assessment, note signing, clinical necessity narratives, write-offs, refunds, disputed balances, or high-risk coding.

---

## Three proof flows

### Flow 1 — Inbound call to booked visit

`Maya -> Iris -> Ezra -> Nora -> Ramon when needed`

Trigger: patient calls after hours or submits front-door request.

Success output:

- Lead/patient identified or created.
- Intake link sent.
- Intake session started/completed.
- Eligibility checked or eligibility task created.
- Appointment matched/booked.
- Video readiness recorded.
- Reminder records created.
- Crisis/identity/legal/coverage uncertainty escalated.

### Flow 2 — Signed note to clean claim

`Scribe -> Clara -> Ramon when needed`

Trigger: clinician signs note.

Success output:

- Draft note provenance preserved.
- Signed note triggers charge/draft claim.
- Claim scrub runs.
- Clean claim moves to batch-ready.
- 999/277CA/835 sandbox pathway tracked.
- Patient responsibility calculated.
- Failed scrub/coding ambiguity/high-dollar exception escalated.

### Flow 3 — Denial to recovery

`Dina -> Clara -> Ramon -> procedural memory`

Trigger: ERA denial posts or AR rule flags account.

Success output:

- Denial classified.
- Evidence packet assembled.
- Recovery path recommended.
- Appeal/corrected-claim task created.
- Human authoring gate enforced for clinical narrative.
- Outcome feeds proposed procedural memory update.

---

## Worker-layer schema guide

Add these tables in `convex/schema.ts` append-only. Table names should follow repo camelCase conventions.

### `agentWorkers`

Purpose: deployed worker registry and permissions.

Minimum fields:

- `slug`
- `displayName`
- `role`
- `status`
- `promptVersionId`
- `allowedToolIds`
- `allowedMemoryScopes`
- `interfaces`
- `humanOwnerRole`
- `defaultEscalationQueue`
- `costCeilingCents`
- `createdAt`
- `updatedAt`

Indexes:

- `by_slug`
- `by_status`
- `by_owner_status`

### `agentTools`

Purpose: typed tool catalog.

Minimum fields:

- `name`
- `description`
- `inputSchema`
- `outputSchema`
- `permissionScope`
- `sideEffectType`
- `riskClass`
- `requiresApproval`
- `enabled`
- `ownerRole`
- `version`
- `createdAt`
- `updatedAt`

Indexes:

- `by_name`
- `by_enabled`
- `by_riskClass`

### `agentPrompts`

Purpose: versioned prompt registry.

Minimum fields:

- `promptKey`
- `workerSlug`
- `version`
- `model`
- `contentHash`
- `policyNotes`
- `status`
- `approvedBy`
- `approvedAt`
- `createdAt`

Indexes:

- `by_promptKey_version`
- `by_worker_status`
- `by_status`

### `agentActions`

Purpose: immutable action log for every model call, tool call, worker write, message, failure, and human decision.

Minimum fields:

- `workerSlug`
- `entityType`
- `entityId`
- `workflowKey`
- `actionType`
- `toolName`
- `promptKey`
- `promptVersion`
- `model`
- `confidence`
- `inputHash`
- `outputHash`
- `outputSummary`
- `costCents`
- `latencyMs`
- `humanReviewId`
- `createdAt`

Indexes:

- `by_worker_created`
- `by_entity_created`
- `by_workflow_created`
- `by_humanReviewId`

### `agentEscalations`

Purpose: Ramon human-review inbox.

Minimum fields:

- `workerSlug`
- `entityType`
- `entityId`
- `workflowKey`
- `reviewMode`
- `riskClass`
- `urgency`
- `priorityScore`
- `summary`
- `evidenceRefs`
- `recommendedAction`
- `confidence`
- `thresholdUsed`
- `assignedRole`
- `assignedUserId`
- `status`
- `dueAt`
- `createdAt`
- `resolvedAt`
- `resolvedBy`
- `resolutionNotes`

Indexes:

- `by_status_priority`
- `by_owner_status`
- `by_entity`
- `by_worker_status`
- `by_dueAt`

### `agentCost`

Purpose: AI workforce payroll ledger.

Minimum fields:

- `workerSlug`
- `workflowKey`
- `entityType`
- `entityId`
- `modelCostCents`
- `voiceCostCents`
- `smsCostCents`
- `browserCostCents`
- `vendorCostCents`
- `humanMinutes`
- `valueRecoveredCents`
- `outcome`
- `createdAt`

Indexes:

- `by_worker_created`
- `by_workflow_created`
- `by_entity_created`
- `by_outcome_created`

### `memoryEpisodic`

Purpose: append-only event history per entity/worker/workflow.

Minimum fields:

- `entityType`
- `entityId`
- `workerSlug`
- `workflowKey`
- `eventType`
- `channel`
- `summary`
- `sourceRefs`
- `createdAt`

Indexes:

- `by_entity_created`
- `by_worker_created`
- `by_workflow_created`

### `memorySemantic`

Purpose: canonical facts and proposed fact updates.

Minimum fields:

- `entityType`
- `entityId`
- `factKey`
- `factValueHashOrEncrypted`
- `sourceRef`
- `confidence`
- `status`
- `proposedByWorkerSlug`
- `verifiedBy`
- `verifiedAt`
- `updatedAt`

Indexes:

- `by_entity_key`
- `by_status`
- `by_sourceRef`

### `memoryProcedural`

Purpose: clinic and payor playbooks.

Minimum fields:

- `workflowKey`
- `payorKey`
- `ruleKey`
- `ruleText`
- `steps`
- `forbiddenActions`
- `humanOnlyFlags`
- `version`
- `ownerRole`
- `status`
- `effectiveDate`
- `createdAt`
- `retiredAt`

Indexes:

- `by_workflow_payor_status`
- `by_ruleKey_version`
- `by_status`

Optional later tables:

- `agentReviewPolicies`
- `agentReviewOutcomes`
- `agentAssignmentRules`
- `vendorMatrix`
- `launchReadiness`

---

## Cross-cutting conventions

### Auth and access control

- All Convex queries/mutations that touch PHI must resolve the caller through existing auth/context helpers before reading row-level data.
- Prefer `resolveContextForActor`, `resolvePatientIdForActor`, and the established role guards over new helpers.
- Never trust a `patientId` argument from the client without resolving whether the actor can access that patient.
- Staff role families: patient, therapist, supervisor, admin. Therapist/supervisor/admin are staff.
- Staff pages must enforce MFA according to the auth checklist.
- Use `docs/role-access-matrix.md` if present in the repo; otherwise update/create it before broad guard changes.

### Encryption and PHI logging

- All PHI fields stored in Convex must go through the established field-encryption layer.
- Never log decrypted PHI.
- Agent logs must use hashes, source references, summaries, and redacted context bundles.
- Do not modify `lib/field-encryption.ts` without explicit approval.

### Audit logging

- Every mutation that touches PHI must write an audit/action record through the established pattern.
- Every AI worker model call, tool call, message, write, and failure must write `agentActions`.
- Side effects must happen after durable writes where possible.
- If money, PHI, or clinical content moved, the trail must survive.

### AI vendor and prompt rules

- PHI/clinical AI calls must use the approved HIPAA-reviewed model vendor and configuration.
- The current compliance plan prefers Anthropic for PHI and explicitly does not approve OpenAI for PHI without separate vendor review.
- Do not put prompts inline in API routes or Convex functions.
- Prompt templates live under `lib/anthropic/<feature>/*`.
- Prompt versions must be registered in `agentPrompts` before feature rollout.
- Use explicit model strings through approved config/env; do not use placeholder names like `latest` in production behavior.
- AI output must be labeled as draft/recommendation when humans own the final decision.

### Tool and side-effect rules

Every agent tool must declare:

- name
- description
- input schema
- output schema
- permission scope
- side-effect type: `none | message | write | billing | clinical | external`
- risk class
- owner role
- approval requirement
- enabled/disabled status
- failure mode

Disabled tools cannot run. Approval-required tools create escalations instead of executing.

### Human boundaries

AI can collect, draft, summarize, route, recommend, and execute low-risk deterministic operations. Humans must own:

- therapy
- diagnosis
- final crisis assessment
- note signing
- clinical necessity narratives
- custody/legal ambiguity
- conflicting coverage judgment
- write-offs
- refunds
- disputed balances
- high-risk coding
- vendor/compliance approval
- incident/breach response

### Messaging rules

- Avoid PHI in SMS/email unless compliance and consent explicitly allow it.
- Include opt-out handling for SMS.
- Avoid PHI in email subject lines.
- Failed SMS/email delivery should log and fall back according to workflow policy, not retry forever.

### Vendor rules

Production PHI must not flow through a vendor until BAA/contract/status is approved and recorded. Current vendor categories include:

- Convex — database/functions/storage.
- Clerk — auth/MFA.
- Daily.co — video.
- Twilio/Telnyx — SMS/voice depending on final selected implementation.
- Resend — email.
- Anthropic — PHI AI if BAA/config approved.
- Stripe — payments.
- AssemblyAI or other transcription vendor — if transcripts/recordings are used.
- Retell or equivalent — voice AI if selected.
- Clearinghouse/payor portal vendors — eligibility/claims.
- Browser automation provider — payor portal fallback.

### Naming conventions

- Convex files: camelCase.
- Convex tables: camelCase plural.
- React components: PascalCase.
- API routes: kebab-case route segments.
- Worker slugs: lowercase snake or kebab only after one convention is chosen; current recommendation: simple lowercase slugs (`maya`, `iris`, `ezra`, `nora`, `scribe`, `clara`, `dina`, `ramon`).
- Workflow keys: dotted lowercase strings (`intake.call`, `eligibility.run`, `booking.hold_slot`, `claim.scrub`, `denial.appeal`).

### Error handling

- Convex errors should use structured payloads.
- API route errors return JSON with `error` and appropriate status code.
- Never expose stack traces to clients.
- Worker errors should write `agentActions` and, where risk/uncertainty is material, `agentEscalations`.

### Testing and validation

Current package scripts:

- `npm run lint`
- `npm run build`
- `npm run format`
- `npm run format:write`

Manual/smoke tests should live in `docs/qa/smoke-test.md`. Create it if missing.

Minimum smoke tests after worker foundation:

- Seed default workers once; no duplicates.
- List workers/tools/prompts.
- Create and resolve an Agent Inbox escalation.
- Log agent action without raw PHI.
- Append episodic memory.
- Record agent cost.

Minimum end-to-end smoke tests after worker rollout:

- Maya call creates lead and risk escalation if needed.
- Iris intake completes and flags risk/legal ambiguity.
- Ezra eligibility conflict escalates.
- Nora books sandbox visit and creates reminder records.
- Scribe draft requires clinician sign-off.
- Clara scrub failure routes to Ramon.
- Dina denial creates evidence packet and appeal/corrected-claim task.
- Cost ledger summarizes worker/workflow cost.
- Compliance/launch gate blocks unsafe autonomy.

---

## Files agents must never modify without explicit approval

- `lib/field-encryption.ts`
- `convex/patientAccess.ts`
- `convex/_generated/*`
- `middleware.ts`
- production compliance docs in `compliance/*` when changes affect legal/compliance posture
- `convex/schema.ts` destructive changes — schema changes are allowed only append-only unless explicitly approved

Caution files:

- `lib/auth/server.ts`
- `lib/auth/roles.ts`
- `components/ui/*`
- `app/layout.tsx`
- payment/webhook routes
- clerk webhook routes
- video token routes

---

## Data flows to preserve

### Patient intake flow — built/extend

1. Patient signs up.
2. Clerk webhook creates/updates Convex user/patient records.
3. Patient lands in patient workspace.
4. Registration/intake writes demographics, insurance, consents, screenings.
5. PHI fields are encrypted.
6. Mutations write audit records.
7. Risk screeners create clinical alerts/escalations.
8. Staff dashboard surfaces alerts.

Iris should extend this flow; do not replace it with a separate intake island.

### Appointment/session flow — built/extend

1. Patient views therapist/match options.
2. Booking flow checks availability and policies.
3. Appointment is scheduled/confirmed.
4. Video room/token flow supports telehealth session.
5. Session events support notes and billing.
6. Clinician ends session and note workflow begins.

Nora should extend this flow; do not create a disconnected booking system.

### Note/billing flow — built/extend

1. Session completes.
2. Note draft/editor queue supports clinician documentation.
3. Clinician signs.
4. Billing modules prepare charges/claims.
5. Scrubber/claims/ERA/denials/AR pages handle revenue cycle.

Scribe, Clara, and Dina should extend this flow; do not create parallel claim/note stores unless a schema decision explicitly approves it.

---

## State machines

### Worker status

`shadow -> suggest -> assist -> approval -> autopilot_sampling`

Alternative:

- any status -> `disabled`
- any status -> `shadow` after incident/regression

Autopilot is blocked unless:

- prompt version approved
- tools approved
- cost ceiling set
- escalation policy active
- smoke tests pass
- sampling policy active
- compliance/vendor gates cleared

### Agent escalation status

`open -> in_review -> approved | edited | rejected | escalated | closed`

Rules:

- Sensitive classes cannot be bulk-approved.
- Clinical/billing/legal exceptions require named reviewer.
- Resolution writes action/audit rows.

### Clinical note status

`draft -> pending_signature -> signed`

Alternative:

- `draft -> discarded`
- `pending_signature -> overdue`

Rules:

- AI cannot sign.
- Signed notes are immutable; corrections are addenda.

### Claim lifecycle

`draft -> scrubbed -> ready_for_batch -> submitted -> acknowledged -> paid`

Alternative:

- `scrubbed -> failed_scrub -> human_review`
- `submitted -> rejected`
- `acknowledged -> denied -> denial_rework`

Rules:

- No direct jump from unsigned/unsourced encounter to ready claim.
- Failed scrub after safe repair attempts escalates.
- Clinical necessity/coding ambiguity escalates.

### Crisis/clinical risk

`detected -> open -> acknowledged -> contact_attempted -> contact_made -> resolved`

Alternative:

- `open -> escalated_911`
- `contact_attempted -> unable_to_reach`

Rules:

- AI never final-assesses crisis.
- Human resolves.
- Every transition writes history.

---

## AI prompt registry

### Active / existing to migrate

- Site chatbot Ava — currently route-level. Move to `lib/anthropic/site/ava.ts`; non-PHI only unless vendor review says otherwise.
- Intake clinical summary — currently route-level and identified as PHI-sensitive. Move to `lib/anthropic/intake/summary.ts` and Anthropic-only after BAA/config gate.
- Homework reflective prompt — route-level Anthropic direct fetch appears in export. Move to `lib/anthropic/homework/reflective-prompt.ts` if it remains AI-generated.
- Matching ranker — Anthropic-style ranking appears in exported code. Move prompt schema/output into `lib/anthropic/matching/ranker.ts` if retained.
- Authorization packet drafting — direct Anthropic logic appears in `convex/authorizationBot.ts`. Move reusable prompt into `lib/anthropic/eligibility/auth-packet.ts` or `lib/anthropic/billing/auth-packet.ts`.
- Billing scrub/appeals — Anthropic logic appears in billing modules. Move prompts into `lib/anthropic/billing/*`.

### Planned prompt modules

- `lib/anthropic/preamble.ts`
- `lib/anthropic/intake/summary.ts`
- `lib/anthropic/maya/intake-call.ts`
- `lib/anthropic/screenings/triage.ts`
- `lib/anthropic/eligibility/benefit-parser.ts`
- `lib/anthropic/notes/soap.ts`
- `lib/anthropic/notes/dap.ts`
- `lib/anthropic/notes/birp.ts`
- `lib/anthropic/notes/intake.ts`
- `lib/anthropic/notes/discharge.ts`
- `lib/anthropic/notes/treatment-plan.ts`
- `lib/anthropic/billing/claim-builder.ts`
- `lib/anthropic/billing/claim-scrub-explainer.ts`
- `lib/anthropic/billing/denial-classifier.ts`
- `lib/anthropic/billing/appeal-drafter.ts`
- `lib/anthropic/escalation/summary.ts`

Do not ship an AI feature that is not listed here or added to this registry.

---

## Role access guidance

Use existing guards and update/create `docs/role-access-matrix.md` when adding new surfaces.

Initial recommendations:

| Surface               | Guard                                                                                |
| --------------------- | ------------------------------------------------------------------------------------ |
| `/staff/agent-inbox`  | staff; row/filter by role/risk; billing-only items admin unless configured otherwise |
| `/staff/ai-workforce` | supervisor/admin for visibility; admin for status changes                            |
| `/staff/maya`         | supervisor/admin or operational/admin until safe                                     |
| `/staff/billing/*`    | admin/billing role if billing role exists; current repo appears admin-centric        |
| `/staff/notes/*`      | therapist/supervisor/admin with patient scope                                        |
| `/staff/supervision`  | supervisor/admin                                                                     |
| `/admin/*`            | admin                                                                                |
| patient routes        | patient with active patient/dependent context                                        |

Never add worker dashboards that leak PHI across patient panels.

---

## Decision log

Append-only. Do not edit past decisions; supersede them.

- **2026-04-XX — Convex chosen over Supabase.** Convex provides real-time reactivity and simpler operations than self-managed Postgres. HIPAA/BAA status must be validated before production PHI. Schema changes must remain append-only unless explicitly approved.
- **2026-04-XX — Anthropic preferred for PHI AI calls.** The compliance plan prefers one PHI AI vendor path to reduce BAA/config complexity. OpenAI is not approved for PHI in the current repo without separate review. Legacy OpenAI usage in site/intake routes must be migrated or constrained to non-PHI.
- **2026-04-XX — Daily.co selected for video.** Daily.co is the planned telehealth vendor. Use room names/tokens safely; avoid storing long-lived video URLs.
- **2026-04-XX — Insurance separate from patients.** Insurance changes independently and requires stricter handling. Keep multiple insurance profiles possible.
- **2026-04-XX — Staff workspace lives at `/staff`.** Patient workspace lives at `/account` and `/patient/*`. Staff should not see patient-only UI by role accident.
- **2026-04-XX — Field-level encryption is load-bearing.** Do not bypass or casually edit `lib/field-encryption.ts`.
- **2026-05-14 — Project map reset to current exported repo.** The prior map’s “end of prompt 20” status is stale. Scheduling, video, notes, billing, eligibility, AR, and compliance work now exist in code and must be treated as built/partial rather than planned.
- **2026-05-14 — AI Virtual Worker architecture is now the build spine.** The next phase prioritizes worker registry, memory, tools, prompts, actions, escalations, and costs before individual worker glamor. Build the rails first or every agent inherits chaos.
- **2026-05-14 — Ramon / Agent Inbox is mandatory infrastructure.** Human review is not a compliance slogan; it is a product surface. Every risky worker action needs evidence, recommendation, owner, SLA, and resolution logging.
- **2026-05-14 — Cost ledger required before autonomy expansion.** The AI workforce needs measurable unit economics. Every model/tool/voice/SMS/browser/human-review cost should be logged by workflow and outcome.
- **2026-05-14 — Existing modules must be extended before parallel systems are invented.** Clara extends current billing modules; Nora extends matching/bookings/video; Ezra extends eligibility/authorizations; Scribe extends notes/transcripts/treatment plans. Do not build duplicate islands because it feels cleaner in a prompt.
- **2026-05-14 — Claim clearinghouse lifecycle is first-class.** `claimBatches`, `claimBatchItems`, `claimAcknowledgments`, `remittanceReports`, `remittanceLines`, and `clearinghouseReplayScenarios` track the batch -> 837P -> 999 -> 277CA -> 835 lifecycle without overwriting `claims` as the only source of truth.
- **2026-05-14 — Agent cost is now a first-class operational ledger.** `agentCost` mirrors AI worker actions and sandbox/vendor workflow costs by worker, workflow, entity, model/vendor, and outcome. It supports pricing and ROI analysis, not financial accounting, and must not contain raw PHI.
- **2026-05-14 — Billing worker tools are runner-typed.** `lib/agents/tool-registry.ts` now defines typed Clara/Dina tools for claim build, scrub, batch queue, 837P generation, sandbox validation, mock clearinghouse submit/ack/ERA ingestion, denial classification, and human escalation. High-risk financial state changes remain approval-gated and continue to execute in Convex mutations until the worker modules are fully runner-native.
- **2026-05-14 — Clearinghouse smoke docs now gate revenue-cycle work.** `docs/clearinghouse-testing.md`, `docs/qa/smoke-test.md`, and `docs/qa/clearinghouse-test-scenarios.md` define the required mock lifecycle: synthetic seed -> Clara scrub -> test 837P -> local validation -> mock 999/277CA/835 -> paid/partial/rejected/denied outcomes -> Dina/Ramon human handoff -> production fail-closed check.
- **2026-05-15 — Clearinghouse QA hardening status.** Claim Replay Lab scenario coverage now exposes the mock simulator's important delivery, adjudication, denial, unmatched ERA, overpayment, delayed 277CA, and partial batch paths. Persisted `clearinghouseReplayRuns` and `clearinghouseReplayRunSteps` record expected-vs-actual QA results. Clara scrub visibility distinguishes the real `clara:scrubThenRouteClaim` two-attempt loop from local replay scrub checks. Mock lifecycle support covers synthetic 837P submission, 999, 277CA, 835/remittance, claim state, Dina denial handoff, Agent Inbox escalation, and agentCost rows. Parser regression fixtures exist for 999, 277CA, and 835 under `lib/x12/__fixtures__` with `npm run validate:x12-parsers`. Optum sandbox readiness is visible in Replay Lab and claim detail; the current live Optum validation path is validation-only, safely gated, and has recorded successful synthetic sandbox validation. Stedi and Availity remain scaffold-only. Raw EDI/PHI storage must stay hash/preview/storage-ID based with no broad raw payload logging. Tool registry items now carry owner, implementation status, risk class, side effect, approval, and enabled/disabled metadata. `AGENT_RULES.md` exists only as a compatibility file and points to `AGENTS.md`.

---

## How to use this map

When implementing a new feature:

1. Read this file and `AGENT_RULES.md`.
2. Find the existing module/page that already owns the workflow.
3. Extend before creating a new location.
4. If a new file is needed, place it under the planned structure above.
5. Do not create new top-level directories unless this map adds them.
6. Do not duplicate cross-cutting helpers.
7. Add/registry prompts before shipping AI features.
8. Add worker actions, memory, escalations, and costs for worker behavior.
9. Update this map after the run.
10. Add architectural decisions to the decision log.

For overnight Codex runs:

- Start every prompt with: `Read PROJECT_MAP.md and AGENT_RULES.md before starting.`
- Report changed files.
- Report commands run and failures.
- Update `docs/qa/smoke-test.md` when flows change.
- Move completed planned items into built/current sections.

---

## Codex prompt order for next work

Use these in order:

1. Planning pass only — inventory current repo and confirm smallest safe chunk.
2. Worker foundation schema.
3. Agent runner and typed tool registry.
4. Ramon / Agent Inbox.
5. Prompt registry and Anthropic preamble.
6. Maya in shadow/sandbox mode.
7. Iris conversational intake.
8. Ezra eligibility/auth.
9. Nora matching/booking/video/reminders.
10. Scribe clinical draft assistant.
11. Clara clean-claim worker.
12. Dina denial/AR worker.
13. Compliance/cost/launch gates.
14. Final integration sweep.

The first three are boring on purpose. Boring rails make safe trains.

### AI Workforce prompt roadmap

Imported from `C:\Users\belch\Downloads\CURSOR_PROMPTS_AI_WORKFORCE.md` on 2026-05-14. This is the controlling roadmap for turning the current Teletherapy app into the managed AI workforce described in the AI Virtual Worker architecture.

Rules of engagement:

- Run Prompt 0 first.
- Run Prompts 1-9 before any named worker work.
- Do not jump to Maya before the worker skeleton is in place.
- Treat each prompt as one Cursor/Codex session and roughly one PR.
- If a diff exceeds about 400 lines, stop and split.
- Do not run two Codex threads against the same files concurrently.
- After every implementation prompt, run `npx convex dev --once --typecheck disable`, `npm run lint`, and `npm run build`.
- Keep all workers `inactive` or `shadow` unless an explicit admin workflow changes status and writes audit rows.

| Prompt | Phase      | Roadmap item                                          | Primary outcome                                                                                                                                       |
| -----: | ---------- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
|      0 | Planning   | Planning pass only                                    | Current-state inventory, worker gap map, file-by-file implementation plan, risks, ordered chunks, no code changes.                                    |
|      1 | Foundation | Worker-layer schema                                   | Append `agentWorkers`, `agentTools`, `agentPrompts`, `agentActions`, `agentEscalations`, `memoryEpisodic`, `memorySemantic`, and `memoryProcedural`.  |
|      2 | Foundation | Action logger and cost calculator                     | Add `convex/agentActions.ts` with action logging, model/tool cost math, and worker cost rollups.                                                      |
|      3 | Foundation | Instrumented Anthropic wrapper and PHI preamble       | Route AI calls through an instrumented wrapper with pinned models, token/cost tracking, latency, and PHI-safe preamble.                               |
|      4 | Foundation | Prompt registry                                       | Move prompt bodies into `lib/anthropic/<feature>/*`, add `convex/agentPrompts.ts`, and seed approved prompt records.                                  |
|      5 | Foundation | Tool and worker catalogs                              | Add `convex/agentTools.ts`, `convex/agentWorkers.ts`, and seed the tool/worker registry.                                                              |
|      6 | Foundation | Agent runner and typed dispatcher                     | Add `lib/agents/runner.ts` so worker calls enforce permissions, approvals, cost ceilings, and action logs.                                            |
|      7 | Foundation | Refactor existing bots                                | Move current bot/AI surfaces onto the instrumented pipeline without changing product behavior.                                                        |
|      8 | Foundation | Escalations and memory helpers                        | Add `convex/agentEscalations.ts` and `convex/memory.ts` helpers for episodic, semantic, and procedural memory.                                        |
|      9 | Foundation | Ramon Agent Inbox                                     | Build `/staff/agent-inbox` and dual-write existing exception sources into the unified escalation queue.                                               |
|     10 | Workers    | Maya front-door calling worker                        | Sandbox inbound call workflow with lead creation, risk triage, intake link, communication event, and escalation behavior.                             |
|     11 | Workers    | Iris conversational intake worker                     | Extend patient intake with worker-assisted completion, summaries, safety flags, and action logging.                                                   |
|     12 | Workers    | Ezra eligibility and authorization                    | Add sandbox eligibility/auth worker behavior using existing eligibility and authorization modules.                                                    |
|     13 | Workers    | Nora matching, booking, video, reminders              | Extend matching, appointment booking, video-room setup, and reminders through the worker tool layer.                                                  |
|     14 | Workers    | Scribe clinical notes                                 | Add AI-drafted notes with clinician review/sign-off only, provenance, and escalation rules.                                                           |
|     15 | Workers    | Clara clean-claim billing                             | Built first pass: signed-note charge preparation, scrub readiness, batch grouping, patient responsibility, action logs, and billing escalations.      |
|     16 | Workers    | Dina denial and AR recovery                           | Built first pass: denial classification, appeal work item creation, evidence packets, AR follow-up escalations, and procedural learning drafts.       |
|     17 | Governance | Compliance console, AI Workforce Ledger, launch gates | Built first pass: `/staff/ai-workforce`, `/admin/compliance-console`, cost ledger rollups, vendor matrix, launch gates, and cost-ceiling enforcement. |
|     18 | Governance | Final integration sweep and smoke tests               | Audit worker/platform integration and write the end-to-end QA checklist for launch readiness.                                                         |

Final proof flows after Prompt 18:

- Flow A: Call to booked visit - Maya to Iris to Ezra to Nora.
- Flow B: Crisis path - Maya to Ramon.
- Flow C: Signed note to clean claim - Scribe to Clara.
- Flow D: Denial to recovery - Dina to Clara to Ramon.
- Flow E: Workforce ledger end of month - cost, action, escalation, and labor-avoided reporting.

Deliberately deferred until after this roadmap:

- Real Retell inbound agent provisioning and tuning.
- Real clearinghouse adapter.
- Real X12 837P generation and 835 parsing.
- Browser Use fallback for payor portals.
- Final OpenAI removal from `/api/site-chat` after the worker foundation is stable.

2026-05-14 update: Dina denial replay now has `convex/denialReplay.ts`, `lib/billing/denial-classifier.ts`, `lib/billing/denial-evidence.ts`, and `denialReplayOutcomes`. Mock/canonical 835 denial lines create structured recovery handoffs with CARC/RARC classification, evidence references, draft-only appeal/corrected-claim tasks, Agent Inbox escalation, and visible denial-detail recommendations. Appeals are never auto-submitted.
