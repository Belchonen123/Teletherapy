# Agent Rules Compatibility File

Primary instructions live in `AGENTS.md`. Read `AGENTS.md` and
`docs/PROJECT_MAP.md` before changing code, schema, routes, billing flows,
AI workers, clearinghouse settings, or deployment behavior.

This file exists because older prompts and docs still tell Codex to read
`AGENT_RULES.md`. Do not treat this as a replacement for `AGENTS.md`.

## Critical Safety Rules

- Never use real PHI in tests, seed data, mock flows, sandbox flows, replay
  scenarios, screenshots, logs, exports, or code review bundles.
- Use obvious synthetic data for mock and sandbox work only: `Test Patient`,
  `Demo Provider`, payer names containing `TEST`, `TEST-MBR-*` member IDs, and
  synthetic claim IDs.
- Never enable production claim submission by default.
- Clearinghouse production mode must fail closed unless all explicit production
  gates, credentials, contracts, enrollments, compliance approvals, and human
  launch-readiness checks are satisfied.
- Mock clearinghouse and Optum/Stedi/Availity sandbox or demo modes are for
  synthetic testing only. Do not send real claims or real PHI.
- Never store raw decrypted PHI in logs, audit metadata, agent actions,
  prompt logs, clearinghouse previews, or review exports.
- AI must not diagnose, provide therapy, sign clinical notes, finalize medical
  necessity narratives, make autonomous crisis final assessments, issue
  refunds, approve write-offs, create payment plans, submit appeals, or submit
  ambiguous claims.
- Risky clinical, billing, legal, refund, write-off, appeal, crisis, identity,
  COB, authorization, subscriber, payer-policy, and production-clearinghouse
  ambiguity must route to Agent Inbox or an existing human review queue.
- Clara may only apply deterministic billing repairs within policy, with two
  safe attempts maximum before human review.
- Dina may classify, assemble evidence, recommend, or draft, but appeals and
  external submissions require human approval.

## Compatibility Note

If these rules conflict with `AGENTS.md`, `AGENTS.md` wins. Preserve useful
rules here only as short compatibility guidance; keep durable repo instructions
in `AGENTS.md`.
