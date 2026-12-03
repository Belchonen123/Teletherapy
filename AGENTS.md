# Codex Instructions

Durable rules for work in this repository. Read this file and `docs/PROJECT_MAP.md` before changing code, schema, routes, billing flows, AI workers, or deployment settings.

`AGENT_RULES.md` does not currently exist. If it is added later, preserve its useful rules and reference it from this file.

## Repo Overview

Teletherapy is a Next.js App Router + Convex + Clerk healthcare app for patient onboarding, staff workflows, scheduling, telehealth sessions, notes, billing, revenue cycle, AI virtual workers, and human governance.

The target architecture is an AI Virtual Worker operating system with audited tools, role guards, memory, cost tracking, launch gates, and Agent Inbox escalation. Healthcare, billing, claims, clinical, crisis, refund, write-off, and legal ambiguity must stay human-reviewed.

## Key Directories

- `app/`: Next.js App Router pages, layouts, route handlers, and server actions.
- `components/`: shared UI components and staff/admin/patient surfaces.
- `convex/`: Convex schema, queries, mutations, actions, generated API bindings, billing, claims, workers, audit, and seed functions.
- `lib/`: shared server/client utilities, AI, agents, billing, clearinghouse, compliance, vendor adapters.
- `docs/`: project map, implementation notes, clearinghouse testing docs, QA/smoke docs.
- `compliance/`: durable compliance and control documentation.
- `_codex_backups/`, `_codex_exports/`, `.claude/`, `.next/`, `.vercel/`, logs: local/generated artifacts. Do not treat as source.

## Commands

From `package.json`:

- `npm run dev`: start local Next dev server.
- `npm run build`: production Next build.
- `npm run start`: start built Next app.
- `npm run lint`: ESLint.
- `npm run format`: Prettier check.
- `npm run format:write`: Prettier write.

Convex:

- `npx convex dev --once --typecheck disable`: push/check Convex functions locally when full repo TypeScript is noisy.
- `npx convex deploy --typecheck=disable`: deploy Convex only when explicitly requested and after reporting typecheck debt.
- Prefer fixing type errors over disabling checks. If checks are disabled for urgency, say so plainly.

## Next.js App Router Conventions

- Use App Router conventions already present under `app/`.
- Keep server actions in existing `app/actions/*` modules when the flow is already action-based.
- Keep route handlers under `app/api/*/route.ts`.
- Use `Link` from `next/link` for internal navigation.
- Do not invent new top-level directories unless `docs/PROJECT_MAP.md` calls for them or the user explicitly approves.
- Reuse existing UI patterns, shadcn/Radix/lucide usage, and staff billing layout conventions.

## Convex Conventions

- Prefer append-only schema changes. Do not rename or delete fields/tables without a migration plan and explicit approval.
- Reuse existing Convex modules before creating new ones. Extend `convex/claims.ts`, `convex/billing.ts`, `convex/era.ts`, `convex/ar.ts`, `convex/appeals.ts`, worker modules, and seed modules when appropriate.
- Keep role guards in Convex functions. Do not trust client-only checks.
- Write audit rows for meaningful staff, AI, billing, claim, clearinghouse, escalation, and patient-data actions.
- Do not hand-edit generated files in `convex/_generated/` except by running Convex codegen/dev commands.
- Seed/dev helpers must be idempotent or safely repeatable.

## Clerk, Auth, And Role Guards

- Staff/admin routes must require Clerk auth and appropriate app role.
- Patient routes must not expose staff, billing, or clinical operations.
- Use existing `appUsers` role conventions: `patient`, `therapist`, `supervisor`, `admin`.
- Treat dev role overrides as local/dev-only helpers. Do not rely on them for production authorization.
- Do not bypass MFA, staff approval, or role-specific gates.

## Billing And Claims Safety

Hard rules:

- Never use real PHI in seed, test, sandbox, mock, replay, or demo flows.
- Never enable production claim submission by default.
- Clearinghouse production mode must fail closed.
- Never submit real production claims unless explicit production gates, credentials, contracts, payer enrollment, compliance approval, and human launch readiness are all satisfied.
- Never store raw decrypted PHI in logs, `agentActions`, audit metadata, clearinghouse previews, prompt logs, console output, or review exports.
- Never auto-submit ambiguous claims.
- Never auto-write-off, auto-refund, or create patient payment plans without human approval.
- Synthetic data must be obvious: names like `Test Patient Alpha`, `Dr. Demo Provider`, payer names containing `TEST`, member IDs like `TEST-MBR-000001`, and external claim IDs like `synth-<scenario>-<sequence>`.

Mock/sandbox order:

1. Internal mock clearinghouse and synthetic replay first.
2. Optum sandbox validation next.
3. Stedi test clearinghouse only after explicit test credentials and mode.
4. Availity demo only as a safe scaffold until onboarding is complete.
5. Production is disabled by default and must remain gated.

## Clearinghouse Rules

- Default testing mode must be `mock` or sandbox/test-only.
- `CLAIMS_TEST_ONLY` should default true.
- `ALLOW_PRODUCTION_CLAIMS` should default false.
- Optum sandbox integration is validation-only unless the user explicitly asks for sandbox submission and code gates prove no production payer transmission.
- Do not fabricate vendor payloads when official request shapes are unknown. Create typed stubs with TODOs instead.
- Do not log raw 837/835/277 payloads if they may contain PHI. Use hashes, safe previews, storage IDs, and metadata summaries.

## AI Worker Rules

- AI workers must operate through typed tools, permission scopes, cost logging, audit events, and Agent Inbox escalation.
- Workers stay in `inactive`, `shadow`, `draft`, `assist`, or approval-gated modes until launch gates are met.
- Never let AI diagnose, provide therapy, sign notes, finalize medical necessity narratives, issue refunds, approve write-offs, or submit ambiguous claims.
- Scribe can draft; clinicians must review and sign.
- Clara can recommend/scrub/repair only deterministic billing issues within policy. Two safe repair attempts maximum, then human review.
- Dina can classify/recommend/draft. Appeals, clinical narratives, policy ambiguity, and external submissions require human approval.
- Maya/Iris crisis signals must escalate; AI must not finalize crisis assessment or replace clinical judgment.

## PHI Rules

- Minimize PHI access and propagation.
- Never print, export, or log decrypted PHI.
- Never put real PHI in prompts unless the approved vendor, BAA, preamble, role guard, and audit path are in place.
- Do not include secrets, `.env.local`, `.env.production.local`, production credentials, or raw PHI in review bundles.
- Use synthetic fixtures for all tests and demos unless the user explicitly authorizes a production-safe, compliant workflow.

## Human Review Boundaries

Always route to Agent Inbox or an existing human review queue for:

- clinical ambiguity, diagnosis, therapy advice, medical necessity, crisis, self-harm, abuse, mandatory reporting;
- billing ambiguity, coding uncertainty, missing/uncertain authorization, subscriber identity mismatch, COB uncertainty, duplicate-claim uncertainty;
- legal, compliance, consent, privacy, patient dispute, refund, overpayment, write-off, payer appeal, external review;
- production clearinghouse submission, production patient communication, or anything irreversible.

## Documentation And QA

- Update `docs/PROJECT_MAP.md` when adding durable architecture, routes, modules, or planned sequence changes.
- Update `docs/qa/smoke-test.md` after meaningful workflow changes.
- Keep `docs/clearinghouse-testing.md` current for billing/clearinghouse modes, env vars, sandbox rules, and go-live blockers.
- Prefer small, reviewable chunks for regulated healthcare/billing work.

## Done When

A task is not done until:

- relevant files are changed locally and unrelated user changes are preserved;
- appropriate commands are run, usually `npm run lint`, `npm run build`, and/or `npx convex dev --once --typecheck disable` depending on scope;
- exact commands and exact failures are reported;
- protected routes, auth redirects, or live pages are verified when user-facing behavior changed;
- no real PHI, secrets, production claims, or unsafe AI actions were introduced;
- docs/QA notes are updated when the change affects durable workflows.

## Deployment

- Do not push or deploy to Vercel unless the user explicitly asks.
- If the user asks to push live, run preflight checks, deploy Convex if backend functions/schema changed, deploy Vercel production, and verify the live URL.
- If typecheck/build gates are bypassed for urgency, disclose it in the final response and treat it as follow-up debt.
