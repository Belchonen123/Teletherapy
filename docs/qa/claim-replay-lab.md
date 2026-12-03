# Claim Replay Lab QA

The Claim Replay Lab lives at `/staff/billing/replay-lab`. It is a staff-only
surface for synthetic billing QA and founder demos. It must remain test-mode
only.

## Safety Rules

- Never use real PHI in replay scenarios.
- Never run replay actions when `CLEARINGHOUSE_MODE=production`.
- Never run replay actions when `CLAIMS_TEST_ONLY=false`.
- Never treat local 837P validation as production X12 compliance.
- Never auto-refund, auto-write off, or bypass human review for ambiguous
  billing, subscriber, authorization, coding, legal, refund, or overpayment
  cases.

## Manual Smoke

1. Set local env to test mode:
   - `CLEARINGHOUSE_MODE=mock`
   - `CLEARINGHOUSE_VENDOR=mock`
   - `CLAIMS_TEST_ONLY=true`
   - `ALLOW_PRODUCTION_CLAIMS=false`
2. Open `/staff/billing/replay-lab` as staff/admin.
3. Click **Seed scenarios**.
4. Select **Clean paid full**.
5. Click **Run selected scenario**.
6. Verify the timeline includes:
   - `replay_scrubbed`
   - `replay_837p_generated`
   - `mock_837p_submitted`
   - `mock_999_received`
   - `mock_277ca_received`
   - `mock_835_received`
7. Verify batch status reaches `completed` or an accepted/paid equivalent.
8. Verify claim status reaches `paid`.
9. Select **835 auth denial** and run it.
10. Verify claim status reaches `denied`.
11. Click **Create denial work item**.
12. Verify an appeal/denial draft is created through the existing ERA denial
    handoff.

## Required Scenario Coverage

| Scenario | Expected Result |
|---|---|
| Clean paid full | 999 accepted, 277CA accepted, 835 paid |
| Partial patient responsibility | Patient responsibility is shown; no write-off |
| 999 file reject | Batch rejected, claim blocked for review |
| 277CA invalid subscriber | Claim rejected before AR aging |
| 277CA missing auth | Claim rejected and routed to human review |
| 277CA invalid modifier | Claim rejected and routed to coding review |
| 835 auth denial | Denial handoff available |
| 835 eligibility denial | Coverage review required |
| 835 coding denial | Coding review required |
| Duplicate claim | Human investigation required |
| Unmatched ERA | Remittance line remains unmatched/review |
| Overpayment risk | Human refund/overpayment gate required |

## Verification Commands

Run these after meaningful Claim Replay Lab changes:

```bash
npx convex dev --once --typecheck disable
npm run lint
npm run build
```

If `npm run typecheck` is available, run it too and report exact failures.
