# Smoke Test Checklist

## Worker-layer foundation

Prompt 1 adds the AI Virtual Worker foundation tables. Verify the generated Convex data model includes:

- `agentWorkers`
- `agentTools`
- `agentPrompts`
- `agentActions`
- `agentEscalations`
- `memoryEpisodic`
- `memorySemantic`
- `memoryProcedural`

Validation commands:

```powershell
npx convex dev --once --typecheck disable
npm run lint
npm run build
```

## Clara two-attempt scrubber loop

Verify the dedicated scenarios in `docs/qa/clara-two-attempt-scrubber.md`.
The important regressions are: no more than two deterministic repairs, no
auto-change to CPT/diagnosis/auth/subscriber ambiguity, and Agent Inbox routing
when blockers remain.

## Dina denial replay

Verify the dedicated scenarios in `docs/qa/dina-denial-replay.md`.
Denied and partially denied ERA lines should create `denialReplayOutcomes`,
draft-only appeal/corrected-claim tasks, Agent Inbox escalation, and visible
evidence packets on the denial detail page.

## Maya sandbox inbound calls

Prompt 10 adds the sandbox front-door worker.

Verify:

- `POST /api/retell/inbound-webhook` accepts a synthetic payload when `RETELL_WEBHOOK_SECRET` is unset.
- A green transcript creates `callSessions`, `leads`, `intakeLinks`, `communicationEvents`, `auditEvents`, and `agentActions` rows without sending a real SMS.
- A red transcript creates an urgent `agentEscalations` row linked from the call session and visible in `/staff/agent-inbox`.
- `/staff/maya` renders recent call sessions and leads.
- `/staff/maya` shows Retell connection status without exposing API keys.
- Live Retell phone-number connection is admin-only and requires `RETELL_API_KEY`, `RETELL_PHONE_NUMBER`, `RETELL_FRONTDESK_AGENT_ID`, `RETELL_PUBLIC_BASE_URL` or `APP_BASE_URL` with public HTTPS, and `RETELL_BAA_CONFIRMED=true`.
- Retell agent creation remains manual; no code path creates Retell agents or sends real SMS in local sandbox mode.

## Patient auth recovery

Patient auth is owned by Clerk. The app must not bypass Clerk MFA or second-factor checks, but it should not strand patients when email one-time codes are delayed or filtered.

Verify:

- `/sign-in` renders the Clerk sign-in panel plus a visible "Didn't receive the code?" recovery card.
- The recovery card tells patients to resend, check spam, keep the page open, and contact the clinic if codes still do not arrive.
- The recovery card warns patients not to include symptoms, diagnoses, insurance IDs, or other PHI in support email.
- The recovery card links to support email/phone only when configured.
- `/settings?tab=security` recommends adding SMS, authenticator app, passkey, or trusted-device backup methods when those options are enabled in Clerk.
- Staff MFA remains enforced; the recovery copy is guidance only and does not bypass any auth gate.

Validation commands:

```powershell
npx convex run devSeed:seedAgentPrompts '{}'
npx convex dev --once --typecheck disable
npm run lint
npm run build
```

## Iris conversational intake layer

Prompt 11 adds the intake session layer and migrates presenting-concern summary generation to Anthropic.

Verify:

- Completing `/patient/intake/presenting-concerns` still saves through the existing route.
- `app/api/intake/presenting-concerns/route.ts` contains no `api.openai.com` call.
- A saved intake writes/updates `intakeSessions` and appends `intakeSteps`.
- Red/yellow risk language creates an Agent Inbox escalation assigned to supervisors.
- Completed intake writes non-PHI `memorySemantic` facts for languages, specialty interests, and symptom count.
- `/staff/intake-queue` renders stalled sessions for staff and rejects patients.

Validation commands:

```powershell
Select-String -Path app\api\intake\presenting-concerns\route.ts -Pattern "api.openai.com"
npx convex run devSeed:seedAgentPrompts '{}'
npx convex dev --once --typecheck disable
npm run lint
npm run build
```

## Ezra coverage worker

Prompt 12 adds sandbox eligibility and authorization review behavior around the existing coverage modules.

Verify:

- `/staff/ezra` renders for staff and rejects signed-out users through Clerk.
- `eligibility.runEzraSandboxReview` writes an `eligibilityChecks` row and an `agentActions` row.
- Non-clear eligibility outcomes create Agent Inbox escalations under worker `ezra`.
- `authorizations.createEzraAuthorizationReview` checks active authorization coverage and escalates missing, expired, expiring, or zero-unit risk.
- The Ezra tool registry includes `run_eligibility`, `check_authorization_status`, and `draft_authorization_request`.
- Existing billing eligibility and authorization pages continue to render.

Validation commands:

```powershell
npx convex run devSeed:seedAgentTools '{}'
npx convex run devSeed:seedAgentWorkers '{}'
npx convex dev --once --typecheck disable
npm run lint
npm run build
curl.exe -I --http1.1 http://127.0.0.1:3011/staff/ezra
```

## Nora booking worker

Prompt 13 adds sandbox matching, visit booking, video-room setup, and reminder scheduling around the existing booking stack.

Verify:

- `/staff/nora` renders for staff and rejects signed-out users through Clerk.
- `nora.rankTherapistsForPatient` saves a `therapistMatchCaches` row and writes a Nora `agentActions` row.
- Low-confidence or empty match sets create an Agent Inbox escalation under worker `nora`.
- `nora.bookSandboxVisit` creates an `appointments` row, a `sessions` row with sandbox Daily room metadata, queues existing appointment reminders, and writes Nora action logs for booking, video room, and reminders.
- The Nora tool registry includes `rank_matches`, `book_appointment`, `create_video_room`, and `schedule_visit_reminders`.

Validation commands:

```powershell
npx convex run devSeed:seedAgentTools '{}'
npx convex run devSeed:seedAgentWorkers '{}'
npx convex dev --once --typecheck disable
npm run lint
npm run build
curl.exe -I --http1.1 http://127.0.0.1:3011/staff/nora
```

## Scribe clinical documentation worker

Prompt 14 adds Scribe sandbox drafting around the existing structured note editor.

Verify:

- `lib/anthropic/notes/structured-note-draft.ts` contains the versioned note-draft prompt.
- `convex/scribe.createSandboxDraft` writes an AI-origin `noteVersions` row from transcript evidence and never signs the note.
- Missing or low-confidence transcript evidence routes to Agent Inbox under worker `scribe`.
- The note editor renders Scribe provenance and still requires every section to be reviewed before `structuredNotes.signFinal`.
- `devSeed:seedAgentPrompts` includes `scribe.structured_note_draft.v1`.

Validation commands:

```powershell
npx convex run devSeed:seedAgentPrompts '{}'
npx convex dev --once --typecheck disable
npm run lint
npm run build
```

## Clara clean-claim billing worker

Prompt 15 adds Clara clean-claim orchestration around the existing billing stack.

Verify:

- `/staff/clara` renders for staff and rejects signed-out users through Clerk.
- `clara.prepareCleanClaimFromSignedNote` refuses unsigned notes, creates an Agent Inbox billing escalation, and logs a Clara action.
- A `signed_final` note creates or reuses a draft charge through `claims.createDraftChargeFromSession`.
- Clara runs `billingBot.runScrub` and escalates scrub blockers under worker `clara`.
- `clara.groupBatchReadyCharges` reviews approved charges and returns only scrub-ready batch candidates.
- `clara.calculateChargePatientResponsibility` logs the patient balance calculation from charge/payment/write-off fields.
- The Clara tool registry includes `build_claim`, `scrub_claim`, `group_claim_batch`, and `calculate_patient_responsibility`.

Validation commands:

```powershell
npx convex run devSeed:seedAgentPrompts '{}'
npx convex run devSeed:seedAgentTools '{}'
npx convex run devSeed:seedAgentWorkers '{}'
npx convex dev --once --typecheck disable
npm run lint
npm run build
curl.exe -I --http1.1 http://127.0.0.1:3011/staff/clara
```

## Dina denial and AR recovery worker

Prompt 16 adds Dina denial classification and recovery orchestration around the existing denials, appeals, and AR stack.

Verify:

- `/staff/dina` renders for staff and rejects signed-out users through Clerk.
- `dina.reviewDeniedClaim` accepts only denied or payer-rejected claims.
- Dina classifies denial metadata into eligibility/auth/coding/documentation/medical necessity/timely filing/other.
- Dina creates or reuses an `appeals` work item through `appeals.upsertForDeniedClaim`.
- Dina assembles an evidence packet from claim, charge, session, note, and authorization records.
- Risky recovery recommendations create Agent Inbox billing escalations under worker `dina`.
- `dina.reviewAgingAr` escalates old open AR claims for timely follow-up.
- The Dina tool registry includes `classify_denial`, `assemble_evidence_packet`, `recommend_recovery_path`, `draft_appeal`, and `draft_procedural_memory`.

Validation commands:

```powershell
npx convex run devSeed:seedAgentPrompts '{}'
npx convex run devSeed:seedAgentTools '{}'
npx convex run devSeed:seedAgentWorkers '{}'
npx convex dev --once --typecheck disable
npm run lint
npm run build
curl.exe -I --http1.1 http://127.0.0.1:3011/staff/dina
```

## Agent prompt registry

Prompt 4 adds prompt modules and the Convex prompt registry.

Verify:

- `convex/agentPrompts.ts` exposes active lookup, staff list, draft creation, and activation.
- `devSeed:seedAgentPrompts` inserts 4 rows on first run and 0 on second run.
- Staff can list prompts.
- Patient-role actors receive `Not authorized.` on `agentPrompts:list`.
- Prompt bodies compile from:
  - `lib/anthropic/billing/prior-auth-narrative.ts`
  - `lib/anthropic/billing/review.ts`
  - `lib/anthropic/marketing/review-response.ts`
  - `lib/anthropic/outcomes/synthesis.ts`

Validation commands:

```powershell
npx convex run devSeed:seedAgentPrompts '{}'
npx convex run agentPrompts:list '{\"actorClerkUserId\":\"codex-local-admin\"}'
npx convex dev --once --typecheck disable
npm run lint
npm run build
```

## Instrumented Anthropic wrapper

Prompt 3 adds the shared Anthropic wrapper and PHI preamble.

Verify:

- `lib/anthropic/preamble.ts` exports `PHI_PREAMBLE`.
- `lib/anthropic/instrumented.ts` exports `instrumentedMessage`.
- `lib/anthropic.ts` re-exports the wrapper, preamble, and pricing helper.
- Missing `ANTHROPIC_API_KEY` or `ANTHROPIC_BAA_CONFIRMED !== "true"` returns a zero-cost fallback with `actionId: null`.
- Successful calls log through the caller-supplied `logAction` callback instead of writing Convex directly.

Validation commands:

```powershell
npx convex dev --once --typecheck disable
npm run lint
npm run build
```

## Agent action logger

Prompt 2 adds the central worker action logger and Anthropic pricing helper.

Verify:

- `convex/agentActions.ts` exposes internal `logAction` and `linkEscalation` mutations.
- `agentActions:listByWorker` returns an empty array before worker activity exists.
- A patient-role actor receives `Not authorized.` on list queries.
- `lib/anthropic/pricing.ts` mirrors the Convex model-cost calculation.

Validation commands:

```powershell
npx convex run agentActions:listByWorker '{\"workerSlug\":\"maya\",\"limit\":5}'
npx convex dev --once --typecheck disable
npm run lint
npm run build
```

## Agent tool and worker registry

Prompt 5 adds the local tool catalog and worker registry.

Verify:

- `devSeed:seedAgentTools` inserts 17 tool rows.
- `devSeed:seedAgentWorkers` inserts 10 inactive worker rows.
- `agentTools:list` returns 17 rows.
- `agentWorkers:list` returns 10 rows with status `inactive` after seed.
- Non-admin actors receive `Not authorized.` on worker status changes.
- `autopilot_sampling` rejects workers without an active prompt or with disabled/deprecated tools.

Validation commands:

```powershell
npx convex run devSeed:seedAgentTools '{}'
npx convex run devSeed:seedAgentWorkers '{}'
npx convex run agentTools:list '{}'
npx convex run agentWorkers:list '{}'
npx convex run agentWorkers:setStatus '{\"actorClerkUserId\":\"codex-local-admin\",\"slug\":\"maya\",\"status\":\"autopilot_sampling\"}'
npx convex dev --once --typecheck disable
npm run lint
npm run build
```

## Agent runner and typed dispatcher

Prompt 6 adds the callback-based runner and TypeScript tool registry.

Verify:

- `lib/agents/types.ts` defines worker, tool, action, escalation, and runner callback contracts.
- `lib/agents/tool-registry.ts` mirrors the 17 seeded tool slugs for compile-time safety.
- `lib/agents/runner.ts` refuses inactive model calls with a skipped action log.
- Tool calls are checked against `allowedToolSlugs`, active tool state, approval gates, and hash-only action logs.
- Approval-required tools create an escalation and log an escalated action without invoking the tool.

Validation commands:

```powershell
npx convex dev --once --typecheck disable
npm run lint
npm run build
```

## Instrumented AI call migration

Prompt 7 moves Convex-owned Anthropic HTTP calls behind the shared instrumented wrapper.

Verify:

- `convex/authorizationBot.ts` and `convex/billingBot.ts` use prompt modules plus `instrumentedMessage`.
- Remaining legacy Convex AI call sites use `legacyAnthropicText`, which routes through `instrumentedMessage`.
- `Select-String -Path convex\*.ts -Pattern "api.anthropic.com"` returns no matches.
- Existing deterministic/template fallback behavior remains when the worker is inactive or Anthropic is unavailable.

Validation commands:

```powershell
Select-String -Path convex\*.ts -Pattern "api.anthropic.com"
npx convex dev --once --typecheck disable
npm run lint
npm run build
```

## Agent escalations and memory

Prompt 8 adds Ramon's escalation backend and the three memory helper layers.

Verify:

- `convex/agentEscalations.ts` exposes internal create plus staff queue/detail/assign/review/resolve functions.
- Internal create writes an `agentEscalations` row, an `agentActions` row, and a `memoryEpisodic` row.
- `agentEscalations:listForRole` rejects patient actors.
- `agentEscalations:resolve` writes `auditEvents`.
- `convex/memory.ts` exposes episode, semantic fact, and procedural playbook helpers.
- `memory:factsForEntity` returns active facts only.
- `internal.memory.activePlaybook` returns null for unknown workflow/scope pairs.
- `devSeed:seedMemoryPlaybooks` inserts 5 Michigan payor placeholders for `eligibility.run`.

Validation commands:

```powershell
npx convex run devSeed:seedMemoryPlaybooks '{}'
npx convex run agentEscalations:listForRole '{\"actorClerkUserId\":\"codex-local-admin\",\"role\":\"supervisor\"}'
npx convex run memory:listPlaybooks '{\"actorClerkUserId\":\"codex-local-admin\",\"workflowKey\":\"eligibility.run\"}'
npx convex dev --once --typecheck disable
npm run lint
npm run build
```

## Governance, ledger, and launch gates

Prompt 17 adds the first AI Workforce governance surface.

Verify:

- `/staff/ai-workforce` is staff-protected and renders the AI Workforce Ledger after auth.
- `/admin/compliance-console` is admin-protected and renders launch gates, vendor matrix, cost meter, and control evidence after auth.
- `convex/aiWorkforce.ts` rolls up worker, workflow, outcome, model, and vendor cost from `agentCost`.
- Worker actions that still write `agentActions` directly also mirror a PHI-safe `agentCost` row.
- Escalation paths add `human_review` cost rows without PHI.
- Mock clearinghouse and Optum sandbox validation rows use vendor/model metadata and do not store raw claim payloads or payer responses.
- `agentCost` is treated as an operational pricing/ROI ledger, not financial accounting.
- `lib/agents/tool-registry.ts` exposes typed billing tools for claim build, scrub, batch queue, 837P generation, sandbox validation, mock clearinghouse submission, 999/277CA/835 ingestion, denial classification, and human escalation.
- High-risk financial tools are approval-gated in the registry and seed data.
- Clara/Dina/Scribe/Nora direct Convex mutations include comments explaining why the current write path is not fully runner-native yet.
- Tool wrappers do not enable production clearinghouse submission or store PHI in tool outputs.
- `convex/launchReadiness.ts` blocks launch readiness on urgent escalations, missing prompts, unavailable tools, missing/exceeded cost ceilings, and missing PHI AI vendor readiness.
- `convex/vendorMatrix.ts` reports configured/missing vendors without exposing secret values.
- `compliance/agent-controls.md` documents operational launch modes and hard blocks.

Validation commands:

```powershell
npx convex dev --once --typecheck disable
npm run lint
npm run build
```

## Optum sandbox validation

Verify:

- `.env.local` has `CLEARINGHOUSE_MODE=optum_sandbox`, `OPTUM_ENV=sandbox`,
  `CLAIMS_TEST_ONLY=true`, and `ALLOW_PRODUCTION_CLAIMS=false`.
- The claim detail page shows `Validate with Optum Sandbox`.
- The action refuses to run if the clearinghouse mode is not `optum_sandbox`.
- The request uses synthetic sandbox patient/provider values, not real PHI.
- `clearinghouseTransactions:listForClaim` shows a validation transaction after
  a sandbox validation attempt.

Validation commands:

```powershell
npx convex dev --once --typecheck disable
npm run lint
npm run build
curl.exe -I --max-time 10 http://localhost:3011/staff/billing/claims
```

## Revenue-cycle clearinghouse lifecycle

Run this complete smoke before any production clearinghouse or payer work.

Setup:

- Set `CLEARINGHOUSE_MODE=mock`.
- Set `CLEARINGHOUSE_VENDOR=mock`.
- Set `CLAIMS_TEST_ONLY=true`.
- Set `ALLOW_PRODUCTION_CLAIMS=false`.
- Restart the local dev server after env changes.

Checklist:

- Run verification commands:
  - `npm run lint`
  - `npm run build`
  - `npx convex dev --once --typecheck disable`
- Seed synthetic billing scenarios.
- Seed or refresh Replay Lab scenarios.
- Run Clara scrubber.
- Generate 837P.
- Local validate 837P.
- Submit to mock clearinghouse.
- Ingest 999 accepted.
- Ingest 277CA accepted.
- Ingest 835 paid full.
- Verify claim status is `paid`.
- Verify `remittanceReports` and `remittanceLines` rows exist.
- Verify patient balance is zero for paid-full scenario.
- Run partial payment scenario.
- Verify patient responsibility is calculated from remittance data.
- Run 999 rejection.
- Verify batch status is `file_rejected`.
- Run 277CA rejection.
- Verify claim is rejected by clearinghouse and does not age as AR.
- Run 835 denial.
- Verify Dina denial work item exists.
- Verify appeal/recovery recommendation exists and no appeal is auto-submitted.
- Verify Agent Inbox escalation for risky cases.
- Verify `agentCost` rows exist for mock clearinghouse, Clara, Dina, or human-review paths when those flows run.
- Verify Optum sandbox readiness panel reports either `sandbox ready`, `mock mode active`, `credentials missing`, or `unsafe configuration` without displaying secrets.
- Verify production mode fails closed.

Manual QA table:

| Scenario | Input | Expected batch status | Expected claim status | Expected acknowledgment status | Expected remittance result | Expected human review |
| --- | --- | --- | --- | --- | --- | --- |
| Clean paid full | `accept_clean` or `payer_paid_full_835` | `completed` after 835 | `paid` | 999 accepted, 277CA accepted | Paid line, zero patient balance | No |
| Partial payment | `payer_partial_patient_resp_835` | `completed` or review | accepted/posted with balance | 999 accepted, 277CA accepted | Partial line with patient responsibility | Only if ambiguous |
| 999 rejection | `reject_file_syntax_999` | `file_rejected` | blocked/rejected delivery | 999 rejected | None | Yes |
| 277CA invalid subscriber | `reject_claim_invalid_subscriber_277ca` | `partially_accepted` or review | `rejected_by_clearinghouse` | 999 accepted, 277CA rejected | None | Yes |
| 277CA missing auth | `reject_claim_missing_auth_277ca` | `partially_accepted` or review | `rejected_by_clearinghouse` | 999 accepted, 277CA rejected | None | Yes |
| 835 auth denial | `payer_denied_auth_835` | `completed` | `denied` | 999 accepted, 277CA accepted | Denied line, auth category | Yes |
| 835 eligibility denial | `payer_denied_eligibility_835` | `completed` | `denied` | 999 accepted, 277CA accepted | Denied line, eligibility category | Yes |
| 835 coding denial | `payer_denied_coding_835` | `completed` | `denied` | 999 accepted, 277CA accepted | Denied line, coding category | Yes |
| Unmatched ERA | `unmatched_era` | review | unchanged/review | 999/277CA may be accepted | Unmatched line remains review | Yes |
| Overpayment risk | `overpayment_risk` | review | review | 999/277CA may be accepted | Overpayment line; no refund | Yes |

Go-live blockers:

- BAA/vendor approvals.
- Optum, Stedi, or Availity credentials for the intended environment.
- Payer enrollment.
- Transaction enrollment.
- Synthetic tests passing.
- External sandbox or test-clearinghouse tests passing.
- Sampled real pilot claims reconciled.
- Billing director approval.
- Compliance approval.
- Rollback plan.

Known limitations:

- X12 builder is test-grade.
- Optum validation is not payer submission.
- Stedi and Availity are scaffold-only.
- Production claims remain disabled by default.
- Legacy raw EDI fields require restricted handling and should not be exposed in broad UI, logs, screenshots, or review exports.
- Mock simulator is deterministic, not a payer guarantee.
- No real PHI is allowed in tests.

## Clearinghouse QA Hardening Regression

Run this after changes to Replay Lab, mock clearinghouse, X12 parsers, Optum
mapping/readiness, Clara scrub, Dina denial handoff, or agent tool registry.

Validation commands:

```powershell
npm run lint
npm run build
npx convex dev --once --typecheck disable
npm run validate:x12-parsers
npm run validate:optum-mapper
```

Replay Lab regression checklist:

- Set `CLEARINGHOUSE_MODE=mock`, `CLEARINGHOUSE_VENDOR=mock`,
  `CLAIMS_TEST_ONLY=true`, and `ALLOW_PRODUCTION_CLAIMS=false`.
- Seed synthetic billing scenarios.
- Run every Replay Lab scenario:
  - `accept_clean`
  - `partial_batch_acceptance`
  - `delayed_277ca`
  - `payer_paid_full_835`
  - `payer_partial_patient_resp_835`
  - `reject_file_syntax_999`
  - `reject_claim_invalid_subscriber_277ca`
  - `reject_claim_missing_auth_277ca`
  - `reject_claim_invalid_modifier_277ca`
  - `payer_denied_auth_835`
  - `payer_denied_eligibility_835`
  - `payer_denied_coding_835`
  - `duplicate_claim`
  - `unmatched_era`
  - `overpayment_risk`
- Confirm each scenario creates a `clearinghouseReplayRuns` row and step rows
  for seed, prepare claim, scrub, 837P, local validation, mock submit, 999,
  277CA, 835, denial handoff, patient responsibility, and Agent Inbox checks as
  applicable.
- Verify 999 rejection moves the batch to `file_rejected` and does not age as
  AR.
- Verify 277CA rejection moves claims to `rejected_by_clearinghouse` and routes
  repair/review instead of AR.
- Verify paid 835 creates `remittanceReports`, `remittanceLines`, paid claim
  state, and zero patient balance for paid-full cases.
- Verify partial 835 calculates patient responsibility from remittance data.
- Verify denied 835 creates Dina denial handoff, evidence references, recovery
  recommendation, and no auto-submitted appeal.
- Verify unmatched ERA remains review-only.
- Verify overpayment risk creates human review and never auto-refunds.
- Verify risky paths create Agent Inbox escalations.
- Verify `agentCost` rows are present for worker/vendor workflow costs and do
  not contain PHI.
- Verify Optum sandbox readiness is visible and disabled unless all sandbox
  gates pass.
- Verify raw EDI policy: only hashes, safe previews, deidentified summaries, or
  storage IDs are shown in broad timelines.

Tool registry regression checklist:

- `lib/agents/tool-registry.ts` tools have `ownerWorker`,
  `implementationStatus`, `riskClass`, `sideEffectType`, `requiresApproval`,
  and `enabled`.
- Stub and disabled tools are not enabled.
- `requires_convex_mutation` tools explain that durable writes remain in Convex.
- Production claim submission, refund, write-off, appeal submission, clinical
  narrative, and medical necessity paths require approval or remain disabled.
