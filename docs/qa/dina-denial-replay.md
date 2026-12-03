# Dina Denial Replay Smoke Tests

Dina denial replay converts denied or partially denied 835/remittance lines into a structured recovery handoff. It must never auto-submit appeals, finalize clinical narratives, approve write-offs, issue refunds, or resolve patient disputes.

## Smoke Scenarios

Use synthetic Claim Replay Lab scenarios:

| Scenario | Expected category | Expected recovery lane | Human boundary |
|---|---|---|---|
| ERA denied auth | `authorization` | `retro_auth` | Authorization uncertainty and appeal submission |
| ERA denied eligibility | `eligibility` | `patient_responsibility_review` | Subscriber, coverage, and patient responsibility review |
| ERA denied coding | `coding` | `corrected_claim` | CPT/modifier/POS review before corrected claim |
| Partial patient responsibility | `eligibility` or `other` depending codes | `patient_responsibility_review` | Do not bill patient until staff verifies ERA and coverage |
| Duplicate denial | `duplicate` | `human_investigation` | Prior claim/payment uncertainty |

## Manual Checks

1. Seed synthetic billing scenarios.
2. Run `/staff/billing/replay-lab` with `835 auth denial`, `835 eligibility denial`, and `835 coding denial`.
3. Confirm `remittanceLines` are created and linked to the synthetic claim.
4. Confirm `denialReplayOutcomes` contains:
   - `category`
   - `recoveryLane`
   - `recommendationSummary`
   - `humanOnlyReasons`
   - `evidencePacketJson`
5. Confirm `/staff/billing/denials/[claimId]` shows the Dina denial replay panel.
6. Confirm Agent Inbox has a billing escalation for each ambiguous or human-only recovery path.
7. Confirm `appeals` rows are draft-only when created. Nothing is filed automatically.
8. Confirm `claimEvents`, `auditEvents`, `agentActions`, and `memoryEpisodic` contain non-PHI evidence references.

Validation commands:

```powershell
npx convex dev --once --typecheck disable
npm run lint
npm run build
```
