# Agent Cost Ledger

The AI Workforce cost ledger is an operational pricing and ROI tool. It is not a financial accounting subledger, payroll system, or claim payment ledger.

## What It Records

`agentCost` records one PHI-safe row per measurable worker cost or avoided/manual review event:

- worker slug and workflow key
- optional entity type and opaque entity id
- model and vendor
- linked `agentActions` id when the row mirrors an action
- cost cents, latency, input units, and output units when available
- outcome: success, failed, escalated, human_review, or avoided
- created timestamp

Do not store raw prompts, transcripts, notes, claim payloads, payer responses, subscriber IDs, member IDs, or decrypted PHI in `agentCost`.

## Current Producers

- `convex/agentActions.ts` mirrors shared action logger rows into `agentCost`.
- Clara scrubber and clean-claim actions mirror direct `agentActions` inserts.
- Dina denial and AR actions mirror direct `agentActions` inserts.
- Scribe sandbox drafting mirrors direct `agentActions` inserts.
- Agent Inbox escalation helper records zero-cost `human_review` rows.
- Mock clearinghouse submit/999/277CA/835/scenario runs record zero-cost vendor rows.
- Optum sandbox validation records zero-cost vendor rows with latency and outcome.

## Dashboard Expectations

`/staff/ai-workforce` should show:

- total cost in the selected window
- cost rows and action count
- human review count
- worker cost totals and daily ceiling pressure
- workflow cost rollups
- cost by outcome
- cost by model/vendor

Human review minutes are reported only when a source records them. Until then the dashboard should say minutes are unavailable.

## Smoke Check

1. Run a Scribe sandbox draft, Clara scrubber action, Dina denial replay, or mock clearinghouse scenario.
2. Open `/staff/ai-workforce`.
3. Confirm the worker and workflow rows include the new cost row.
4. Confirm no `agentCost` row contains raw PHI or claim payload text.

Useful checks:

```bash
npx convex dev --once --typecheck disable
npm run lint
npm run build
```

If a workflow writes `agentActions` directly, it must also mirror a PHI-safe `agentCost` row or move to the shared logger.
