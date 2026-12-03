# Clara Two-Attempt Scrubber Smoke Tests

Clara's claim repair loop is deterministic and test-only safe. It runs the existing scrubber, applies at most two safe repairs, then routes unresolved or ambiguous claims to Agent Inbox.

Hard boundaries:
- Never auto-change CPT, ICD-10, clinical necessity, patient identity, subscriber/member ambiguity, authorization uncertainty, write-offs, refunds, or payment plans.
- Telehealth POS/modifier repair only runs when an active payer scrub rule explicitly allows it with `allowTelehealthModifierPosRepair: true`.
- Stale eligibility repair only refreshes a prior mock eligible eligibility row. It does not invent coverage.
- A third repair attempt is blocked and routed to human review.

## Manual Smoke Commands

Replace IDs with seeded synthetic records:

```bash
npx convex run clara:scrubThenRouteClaim '{"actorClerkUserId":"codex-local-admin","devRole":"admin","claimId":"<claim id>"}'
```

Expected scenarios:

| Scenario | Setup | Expected result |
|---|---|---|
| Clean claim | Fresh mock eligibility, CPT/ICD-10 present, member/payer present, provider NPI/taxonomy present | `clean`, no escalation |
| Missing taxonomy | Provider record lacks taxonomy | `unsafe_to_repair`, Agent Inbox billing escalation |
| Stale eligibility | Latest mock eligible eligibility row is expired | one mock eligibility refresh repair, then `repaired_clean` if no other blockers |
| Missing auth | Eligibility status is `prior_auth_required` and charge has no auth reference | `unsafe_to_repair`, Agent Inbox billing escalation |
| CPT ambiguity | Charge CPT is blank | `unsafe_to_repair`, CPT unchanged |
| Third attempt blocked | Existing `claimRepairAttempts` shows two repair attempts and blockers remain | `blocked_human_review`, no third repair applied |

Verification checklist:
- `claimEvents` includes `clara_scrub_attempted` and, when applicable, `clara_repair_attempted`.
- `claimRepairAttempts` records `repairAttemptCount`, `repairsApplied`, `scrubFailureReasons`, and `routedToHumanAt` when routed.
- `agentEscalations` has an open billing item for unsafe or exhausted repairs.
- `agentActions` includes a Clara `billing.clean_claim` row.
- `auditEvents` records clean, repair, or human-review routing without raw PHI.
