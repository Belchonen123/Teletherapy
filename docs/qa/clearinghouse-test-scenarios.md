# Clearinghouse Test Scenarios

Use these scenarios only with synthetic claims and sandbox/test modes. Do not use real PHI, production payer IDs, real member IDs, or live patient claim data.

Synthetic identifiers must be obvious:

- Patient names: `Test Patient Alpha`, `Test Patient Beta`
- Providers: `Dr. Demo Provider`, `Example Behavioral Clinic`
- Member IDs: `TEST-MBR-000001`
- External claim IDs: `synth-<scenario>-<sequence>`

## Seeded Replay Scenarios

| Scenario key                         | Expected 999 | Expected 277CA | Expected 835 | Purpose                                               |
| ------------------------------------ | ------------ | -------------- | ------------ | ----------------------------------------------------- |
| `accept_clean_paid_full`             | accepted     | accepted       | paid         | Clean claim lifecycle through full payment.           |
| `reject_file_syntax_999`             | rejected     | pending        | review       | File-level rejection; claims must not age as AR.      |
| `reject_invalid_subscriber_277ca`    | accepted     | rejected       | review       | Claim-level delivery failure requiring review/repair. |
| `era_partial_patient_responsibility` | accepted     | accepted       | partial      | Patient responsibility calculation path.              |
| `era_denied_auth`                    | accepted     | accepted       | denied       | Denial handoff path for missing authorization.        |

## Mock Clearinghouse Simulator Scenarios

The deterministic simulator supports these scenario keys through
`claimTransactions:submitBatchToMockClearinghouse`,
`claimTransactions:fetchMock999`, `claimTransactions:fetchMock277CA`,
`claimTransactions:fetchMock835`, and
`claimTransactions:runMockClearinghouseScenario`.

| Scenario key                            | Lifecycle outcome                                              |
| --------------------------------------- | -------------------------------------------------------------- |
| `accept_clean`                          | 999 accepted, 277CA accepted, 835 paid.                        |
| `reject_file_syntax_999`                | 999 rejected; batch and claims are blocked before 277CA.       |
| `reject_claim_invalid_subscriber_277ca` | 999 accepted; 277CA rejects claim for subscriber mismatch.     |
| `reject_claim_missing_auth_277ca`       | 999 accepted; 277CA rejects claim for missing auth.            |
| `reject_claim_invalid_modifier_277ca`   | 999 accepted; 277CA rejects claim for modifier conflict.       |
| `partial_batch_acceptance`              | 999 accepted; one claim accepted and one rejected.             |
| `delayed_277ca`                         | 999 accepted; 277CA remains pending.                           |
| `payer_paid_full_835`                   | Claim accepted and paid in full on 835.                        |
| `payer_partial_patient_resp_835`        | Claim accepted with patient responsibility on 835.             |
| `payer_denied_auth_835`                 | Claim accepted, then denied on 835 for auth.                   |
| `payer_denied_eligibility_835`          | Claim accepted, then denied on 835 for eligibility.            |
| `payer_denied_coding_835`               | Claim accepted, then denied on 835 for coding.                 |
| `duplicate_claim`                       | 277CA duplicate rejection.                                     |
| `unmatched_era`                         | 835 line cannot be matched to a claim and remains review.      |
| `overpayment_risk`                      | 835 overpayment line is marked review; no refund is automated. |

## Claim Replay Lab Scenario Picker

`/staff/billing/replay-lab` exposes the simulator scenarios below as
staff/admin test controls. These remain synthetic-only and disabled when
production mode is active or claim test-only mode is off.

| UI label | Mock scenario key | Expected 999 | Expected 277CA | Expected 835 | Expected human review |
| --- | --- | --- | --- | --- | --- |
| Clean paid full | `payer_paid_full_835` | accepted | accepted | paid in full | none |
| Partial patient responsibility | `payer_partial_patient_resp_835` | accepted | accepted | partial with patient responsibility | only if balance ambiguity appears |
| 999 file reject | `reject_file_syntax_999` | rejected | none | none | billing review before retry |
| 277CA invalid subscriber | `reject_claim_invalid_subscriber_277ca` | accepted | rejected | none | subscriber/member review |
| 277CA missing auth | `reject_claim_missing_auth_277ca` | accepted | rejected | none | authorization review |
| 277CA invalid modifier | `reject_claim_invalid_modifier_277ca` | accepted | rejected | none | coding review |
| Partial batch acceptance | `partial_batch_acceptance` | accepted | partial; final claim item rejected | only accepted items should proceed | rejected item review |
| Delayed 277CA | `delayed_277ca` | accepted | pending | none until accepted 277CA | no immediate review; follow-up only if pending exceeds policy |
| 835 auth denial | `payer_denied_auth_835` | accepted | accepted | denied for authorization | Dina handoff |
| 835 eligibility denial | `payer_denied_eligibility_835` | accepted | accepted | denied for eligibility | coverage review |
| 835 coding denial | `payer_denied_coding_835` | accepted | accepted | denied for coding | coding review |
| Duplicate claim | `duplicate_claim` | accepted | rejected duplicate | none | duplicate investigation |
| Unmatched ERA | `unmatched_era` | accepted | accepted | unmatched remittance review | billing match review |
| Overpayment risk | `overpayment_risk` | accepted | accepted | overpayment review | refund/overpayment human gate |

Note: `partial_batch_acceptance` is a multi-claim simulator behavior. If the
lab is run with one selected claim, that selected claim represents the rejected
item path; multi-claim batch testing should use the Convex batch functions
directly until the UI supports selecting multiple claims.

## Persisted Replay Lab QA Runs

Every `Run selected scenario` action creates a persistent QA report:

- `clearinghouseReplayRuns` stores the scenario, expected-versus-actual batch,
  claim, 999, 277CA, 835, and human-review outcomes.
- `clearinghouseReplayRunSteps` stores step-level evidence for seed, prepare
  claim, Clara scrub loop, test 837P generation, local validation, mock submit,
  999, 277CA, 835, denial handoff, patient responsibility, and Agent Inbox
  escalation checks.
- Replay runs also record an `agent_cost` step after mock lifecycle execution.
  It verifies that the mock clearinghouse actions left `agentCost` ledger rows
  on the synthetic claim batch. These rows are expected to be zero-dollar mock
  costs, but they prove the operational cost ledger path was exercised.
- The Replay Lab shows the latest run per scenario, a pass/fail/partial badge,
  expected-versus-actual status text, and failed step details.

Replay QA runs are synthetic-only. They are disabled when
`CLEARINGHOUSE_MODE=production` or `CLAIMS_TEST_ONLY=false`.

## Manual Smoke Checklist

1. Set `CLEARINGHOUSE_MODE=mock`, `CLEARINGHOUSE_VENDOR=mock`,
   `CLAIMS_TEST_ONLY=true`, and `ALLOW_PRODUCTION_CLAIMS=false`.
2. Seed replay scenarios with `claimTransactions:seedClearinghouseReplayScenarios`.
3. Seed or select synthetic billing claims. External claim IDs must start with
   `synth-`.
4. Run Clara scrubber through `clara:scrubThenRouteClaim` or the Replay Lab
   `Run Clara scrub loop` action.
   - Verify the result shows `repairAttemptCount`, `repairsApplied`,
     `scrubFailureReasons`, and a final status of `clean`, `repaired_clean`,
     `blocked_human_review`, or `unsafe_to_repair`.
   - The Replay Lab `Run local replay scrub / Generate 837P` action is only a
     lightweight fixture-readiness check for 837P preview generation. It is not
     Clara's full two-attempt repair loop.
5. Generate test 837P using the Replay Lab or `generate_837p` tool wrapper.
6. Run local 837P validation using `validate837PLocal`.
7. Create a synthetic claim batch with `claimTransactions:createClaimBatch`.
8. Add synthetic claims with `claimTransactions:addClaimsToBatch`.
9. Submit the batch with `claimTransactions:submitBatchToMockClearinghouse`.
10. Ingest a file-level 999 with `claimTransactions:fetchMock999` or
    `claimTransactions:ingest999Acknowledgment`.
    - `accept_clean` should move the batch to `file_accepted` and leave claims awaiting 277CA.
    - `reject_file_syntax_999` should move the batch to `file_rejected`, mark batch items `rejected`, and keep those claims out of AR.
11. Ingest claim-level 277CA with `claimTransactions:fetchMock277CA` or
    `claimTransactions:ingest277CAAcknowledgment`.
    - accepted claims should move to `accepted_by_clearinghouse`.
    - rejected claims should move to `rejected_by_clearinghouse`.
    - `partial_batch_acceptance` should move the batch to `partially_accepted`.
12. Ingest mock 835 with `claimTransactions:fetchMock835` or the ERA posting
    functions.
13. Verify paid-full claims move to `paid`, remittance lines exist, and patient
    balance is zero.
14. Verify partial-payment scenarios calculate patient responsibility.
15. Verify 835 denial scenarios create Dina denial/recovery work and Agent
    Inbox escalation where required.
16. Inspect `claimTransactions:getClaimLifecycle` and verify the timeline shows
    batch, 837P, 999, 277CA, 835/remittance, claim event, and clearinghouse
    transaction records.
17. Verify production mode fails closed before any external sandbox or payer
    work.

## Manual QA Matrix

| Scenario | Input | Expected batch status | Expected claim status | Expected acknowledgment status | Expected remittance result | Expected human review |
| --- | --- | --- | --- | --- | --- | --- |
| Clean paid full | `accept_clean` or `payer_paid_full_835` | `completed` after 835 | `paid` | 999 accepted, 277CA accepted | Paid line, zero patient balance | No |
| Partial payment | `payer_partial_patient_resp_835` | `completed` or review | accepted/posted with balance | 999 accepted, 277CA accepted | Partial line with patient responsibility | Only if payer/patient balance ambiguity |
| 999 rejection | `reject_file_syntax_999` | `file_rejected` | `rejected_by_clearinghouse` or blocked review | 999 rejected | None | Yes |
| 277CA invalid subscriber | `reject_claim_invalid_subscriber_277ca` | `partially_accepted` or review | `rejected_by_clearinghouse` | 999 accepted, 277CA rejected | None | Yes |
| 277CA missing auth | `reject_claim_missing_auth_277ca` | `partially_accepted` or review | `rejected_by_clearinghouse` | 999 accepted, 277CA rejected | None | Yes |
| 277CA invalid modifier | `reject_claim_invalid_modifier_277ca` | `partially_accepted` or review | `rejected_by_clearinghouse` | 999 accepted, 277CA rejected | None | Yes |
| Duplicate claim | `duplicate_claim` | review | `rejected_by_clearinghouse` | 277CA duplicate rejection | None | Yes |
| 835 auth denial | `payer_denied_auth_835` | `completed` | `denied` | 999 accepted, 277CA accepted | Denied line, auth category | Yes, Dina handoff |
| 835 eligibility denial | `payer_denied_eligibility_835` | `completed` | `denied` | 999 accepted, 277CA accepted | Denied line, eligibility category | Yes, Dina handoff |
| 835 coding denial | `payer_denied_coding_835` | `completed` | `denied` | 999 accepted, 277CA accepted | Denied line, coding category | Yes, coding review |
| Unmatched ERA | `unmatched_era` | review | unchanged or review | 999/277CA may be accepted | Unmatched line remains review | Yes |
| Overpayment risk | `overpayment_risk` | review | review | 999/277CA may be accepted | Overpayment line; no refund | Yes |

## 999 / 277CA Parser Smoke Cases

Use `payloadJson` for mock responses returned by the mock clearinghouse helpers, or
`rawX12` for raw acknowledgment fixtures. Do not paste real payer payloads with
PHI into dev logs or docs.

Regression fixtures live in
`lib/x12/__fixtures__/parser-regression-fixtures.json` and are validated with:

```bash
npm run validate:x12-parsers
```

The fixtures are synthetic-only and pin the normalized parser fields that drive
claim lifecycle behavior: status, control numbers, external claim IDs,
clearinghouse trace IDs, payer control numbers, CARC/RARC codes, paid amounts,
patient responsibility, and ERA denial category. Future Optum/Stedi/Availity
sandbox samples may be added only after deidentification and should keep the
same expected-output shape.

| Scenario                                | Ingest function                        | Expected result                                       |
| --------------------------------------- | -------------------------------------- | ----------------------------------------------------- |
| `accept_clean`                          | `ingest999Acknowledgment`              | Batch `file_accepted`; claims await 277CA.            |
| `reject_file_syntax_999`                | `ingest999Acknowledgment`              | Batch `file_rejected`; all items rejected for review. |
| `accept_clean`                          | `ingest277CAAcknowledgment`            | Claims `accepted_by_clearinghouse`; items accepted.   |
| `reject_claim_invalid_subscriber_277ca` | `ingest277CAAcknowledgment`            | Claim rejected and routed to human review/repair.     |
| `reject_claim_missing_auth_277ca`       | `retryRejectedClaimIfSafe` after 277CA | Human review escalation; no auto-repair.              |
| `reject_claim_invalid_modifier_277ca`   | `retryRejectedClaimIfSafe` after 277CA | Human review escalation for coding ambiguity.         |
| `partial_batch_acceptance`              | `ingest277CAAcknowledgment`            | Batch `partially_accepted`.                           |
| `duplicate_claim`                       | `retryRejectedClaimIfSafe` after 277CA | Human review escalation for duplicate uncertainty.    |

Safe retry behavior is intentionally conservative: deterministic file-level
issues may create a repair suggestion, but subscriber/member mismatch,
authorization, coding/modifier, payer-policy, COB, and duplicate uncertainty
require Agent Inbox or billing human review. Clara may create at most two repair
suggestions before the claim is blocked for human review.

## 835 ERA Posting Smoke Cases

Canonical remittance visibility is stored in `remittanceReports` and
`remittanceLines`. Legacy `eraFiles`, `eraClaimPayments`, and `eraServiceLines`
remain in place for existing ERA pages.

| Scenario                         | Functions                                                                  | Expected result                                                    |
| -------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `payer_paid_full_835`            | `era:ingestMock835` -> `era:postEraPayments`                               | Report/line rows created; claim and linked charges move to paid.   |
| `payer_partial_patient_resp_835` | `era:ingestMock835` -> `era:calculatePatientResponsibilityFromEra` -> post | Patient responsibility calculated from ERA and applied to charges. |
| `payer_denied_auth_835`          | `era:ingestMock835` -> `era:postEraPayments`                               | Claim denied; appeal draft work item created.                      |
| `payer_denied_eligibility_835`   | `era:ingestMock835` -> `era:createDenialWorkItemsFromEra`                  | Denial work item exists; no appeal is submitted.                   |
| `unmatched_era`                  | `era:ingestMock835` -> `era:listUnmatchedEraLines`                         | Line remains unmatched/review.                                     |
| `overpayment_risk`               | `era:ingestMock835` -> `era:postEraPayments`                               | Human escalation; no refund is automated.                          |

Posting guardrails:

- Never auto-write-off from ERA.
- Never auto-refund overpayments.
- Never create clinical facts from a payment file.
- Do not expose raw 835 payloads broadly; use hashes and safe previews in
  timelines.

## Safety Expectations

- Payload previews must be safe summaries only, not raw 837/835/277 payloads with PHI.
- Production mode remains blocked by clearinghouse safety gates.
- Denied, COB, overpayment, unmatched, and ambiguous lines require human review.
- No write-off, refund, appeal submission, or production claim submission is automated by these scenario records.
