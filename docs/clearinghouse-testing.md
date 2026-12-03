# Clearinghouse Testing

_Status: local/sandbox operating guide. Do not put secrets in this document._

## Safety Contract

The clearinghouse layer fails closed. Mock and sandbox validation are allowed for
synthetic data only. Production payer submission is disabled until a future
launch-readiness gate explicitly approves it.

Default behavior:

- `CLEARINGHOUSE_MODE=mock` in local development when unset.
- `CLAIMS_TEST_ONLY=true` unless explicitly set to `false`.
- `ALLOW_PRODUCTION_CLAIMS=false` unless explicitly set to `true`.

Production submission remains blocked unless all of these are true:

- `NODE_ENV=production`
- `CLEARINGHOUSE_MODE=production`
- `ALLOW_PRODUCTION_CLAIMS=true`
- `CLAIMS_TEST_ONLY=false`
- vendor credentials are present
- `CLEARINGHOUSE_LAUNCH_READINESS_APPROVED=true`

Even with those flags, production use still requires executed vendor agreements,
BAA/compliance review, payer enrollment, transaction enrollment, sampled test
reconciliation, billing leadership approval, and a rollback plan. Do not use
real PHI in mock, sandbox, demo, seed, or replay flows.

## Environment Variables

Common:

```text
CLEARINGHOUSE_MODE=mock
CLEARINGHOUSE_VENDOR=mock
CLAIMS_TEST_ONLY=true
ALLOW_PRODUCTION_CLAIMS=false
CLEARINGHOUSE_LAUNCH_READINESS_APPROVED=false
```

Supported modes:

- `disabled`
- `mock`
- `optum_sandbox`
- `stedi_test`
- `availity_demo`
- `production`

### Mode Summary

`disabled`

- No clearinghouse adapter should run.
- Useful for deployments where billing claims UI should remain read-only.

`mock`

- Default local/test mode.
- No external network calls.
- Use synthetic fixtures only.
- Best first path for 999, 277CA, 835, ERA, denial, and replay testing.

`optum_sandbox`

- External Optum sandbox validation only in current implementation.
- Requires synthetic/canned test data and sandbox credentials.
- Does not prove payer adjudication or payment.

`stedi_test`

- Safe scaffold for Stedi test clearinghouse work.
- Requires `STEDI_ENV=test` and a test API key before any future test call.
- Do not submit production payer claims from this mode.

`availity_demo`

- Safe scaffold for future Availity demo/onboarding.
- Requires demo credentials.
- Not connected to production clearinghouse workflows.

`production`

- Must fail closed unless every production gate is explicitly set.
- Not allowed for local testing, synthetic seed work, replay lab work, or demos.

### Optum Sandbox Validation

```text
CLEARINGHOUSE_MODE=optum_sandbox
CLEARINGHOUSE_VENDOR=optum
CLAIMS_TEST_ONLY=true
ALLOW_PRODUCTION_CLAIMS=false
OPTUM_ENV=sandbox
OPTUM_CLIENT_ID=<secret>
OPTUM_CLIENT_SECRET=<secret>
```

The app also accepts local aliases used during setup:

- `OPTUM_SANDBOX_CLIENT_ID`
- `OPTUM_SANDBOX_CLIENT_SECRET`
- `CLEARINGHOUSE_CLIENT_ID`
- `CLEARINGHOUSE_CLIENT_SECRET`

Paste credentials into `.env.local`, never into source files, docs, screenshots,
or review exports. Restart `npm run dev` after changing `.env.local` so server
actions reload the values.

### Stedi Test

```text
CLEARINGHOUSE_MODE=stedi_test
CLEARINGHOUSE_VENDOR=stedi
CLAIMS_TEST_ONLY=true
ALLOW_PRODUCTION_CLAIMS=false
STEDI_ENV=test
STEDI_API_KEY=<secret>
```

### Availity Demo

```text
CLEARINGHOUSE_MODE=availity_demo
CLEARINGHOUSE_VENDOR=availity
CLAIMS_TEST_ONLY=true
ALLOW_PRODUCTION_CLAIMS=false
AVAILITY_ENV=demo
AVAILITY_CLIENT_ID=<secret>
AVAILITY_CLIENT_SECRET=<secret>
```

## Optum Sandbox Validation

Optum Professional Claims V3 has a validation endpoint:

```text
https://sandbox-apigw.optum.com/medicalnetwork/professionalclaims/v3/validation
```

This endpoint validates syntax/format and does not send the claim to the payer.
The app uses OAuth2 client credentials through:

```text
https://sandbox-apigw.optum.com/apip/auth/v2/token
```

Current implementation:

- server-only action: `validateClaimWithOptumSandbox`
- readiness helper: `getOptumSandboxReadiness`
- adapter: `lib/clearinghouse/optum-adapter.ts`
- auth helper: `lib/clearinghouse/optum-auth.ts`
- synthetic mapper: `lib/clearinghouse/optum-mapper.ts`
- metadata ledger: `clearinghouseTransactions`
- test-grade X12 helpers: `lib/x12/*`

The mapper intentionally sends Optum's canned sandbox patient/provider values.
It may use the internal claim's CPT, modifier, POS, and amount shape, but it
must not send real patient PHI.

The action requires every sandbox gate before it calls Optum:

- `CLEARINGHOUSE_MODE=optum_sandbox`
- `OPTUM_ENV=sandbox`
- `OPTUM_CLIENT_ID` or `OPTUM_SANDBOX_CLIENT_ID`
- `OPTUM_CLIENT_SECRET` or `OPTUM_SANDBOX_CLIENT_SECRET`
- `CLAIMS_TEST_ONLY=true`
- `ALLOW_PRODUCTION_CLAIMS=false`
- synthetic claim external ID beginning with `synth-`

Validation results are recorded in `clearinghouseTransactions` with
`transactionType=validation`, payload hash, safe payload preview, response
status, safe response summary, and Optum trace/correlation ID when returned.
Raw claim PHI is not stored in the transaction preview.

The Claim Replay Lab includes an `Optum Sandbox Readiness` panel. It checks
only local configuration and does not call Optum. The panel shows mode, vendor,
test-only status, production-blocked status, sandbox environment, credential
presence, and the latest validation transaction for the selected synthetic
claim. It never displays credential values.

Readiness requires:

- `CLEARINGHOUSE_MODE=optum_sandbox`
- `CLEARINGHOUSE_VENDOR=optum`
- `CLAIMS_TEST_ONLY=true`
- `ALLOW_PRODUCTION_CLAIMS=false`
- `OPTUM_ENV=sandbox`
- `OPTUM_CLIENT_ID` or `OPTUM_SANDBOX_CLIENT_ID`
- `OPTUM_CLIENT_SECRET` or `OPTUM_SANDBOX_CLIENT_SECRET`

Known sandbox response behavior from the local test run on May 15, 2026:

- Token endpoint returned an access token using client credentials.
- Professional Claims validation returned `status=SUCCESS` and
  `editStatus=SUCCESS`.
- The response included an Optum trace ID, correlation/external transaction ID,
  payer ID `9496`, and payer name `EXTRA HEALTHY INSURANCE`.
- The app persisted only safe metadata: payload hash, safe payload preview,
  validation status, safe response summary, and trace/correlation IDs.
- No claim status was changed to accepted, paid, or adjudicated from validation.

Mapper note from the recorded Optum responses:

- Observed error: none recorded. The two stored Optum sandbox validation
  transactions both returned `SUCCESS`.
- Field changed: `lib/clearinghouse/optum-mapper.ts` now maps default sandbox
  payer ID `9496` to receiver name `EXTRA HEALTHY INSURANCE`, matching the
  payer name returned by Optum, while keeping the internal synthetic payer name
  only in the safe preview.
- Result after patch: the known-good synthetic payload shape is pinned by
  `lib/clearinghouse/__fixtures__/optum-validation-mapper-fixtures.json` and
  `npm run validate:optum-mapper`.
- If a future Optum transaction records a failed validation response, patch only
  the field named by that response and add the observed safe error summary here.

## Local X12 Validation

`lib/x12/build-837p.ts` builds a synthetic/test 837P payload for mock and
sandbox workflows. It is explicitly test-grade only. It is not a full
production-compliant 5010 837P engine and must not be represented as one.

`lib/x12/validate-837p-local.ts` runs local structural checks before any
external sandbox validation. It checks for core envelope and claim/service
segments such as ISA, GS, ST, BHT, CLM, SV1, SE, GE, and IEA, confirms control
numbers are present, and warns when test-mode payloads do not look obviously
synthetic.

Local validation proves only that the generated payload has the basic shape the
app expects. It does not prove payer-specific loop correctness, full X12
compliance, Optum/Stedi/Availity request compatibility, payer acceptance,
adjudication, or payment.

Clearinghouse validation is the next gate:

- local validation: fast structural check inside the app
- Optum sandbox validation: external syntax/format validation, no payer
  submission
- Stedi test clearinghouse: future test-clearinghouse path after credentials
- production: blocked until launch readiness and compliance gates are approved

## What Validation Proves

Optum validation can prove:

- credentials work
- token generation works
- endpoint access works
- request JSON is structurally acceptable enough for Optum's validation layer
- basic claim totals/service line structure are plausible
- sandbox response parsing and transaction persistence work

Optum validation does not prove:

- payer adjudication
- patient eligibility
- payer submission
- 999, 277CA, or 835 receipt
- medical necessity
- payment
- appeal success
- production readiness
- full production X12 compliance

## Comparing Local Validation And Optum Validation

Use local validation first in the Claim Replay Lab. Local validation checks the
app's test-grade 837P envelope and service-line structure before any external
call. Optum sandbox validation checks the mapped synthetic professional claim
JSON against Optum's sandbox validation endpoint.

A local pass plus an Optum pass means the synthetic shape is ready for more
sandbox testing. It still does not mean payer acceptance, adjudication,
enrollment readiness, or go-live approval.

If local validation passes but Optum fails, treat the Optum response as a mapper
or vendor-shape issue. Do not patch production claim submission around it. If
Optum returns fields not represented in `optum-types.ts`, add typed fields only
after confirming the official docs or sandbox response shape.

## Staff Workflow

1. Confirm the claim uses synthetic data only.
2. Set local Optum sandbox env vars.
3. Restart the local dev server so env changes are loaded.
4. Open `/staff/billing/replay-lab`.
5. Confirm the `Optum Sandbox Readiness` panel says `sandbox ready`.
6. Select a `synth-*` claim or seed synthetic billing scenarios.
7. Click `Validate with Optum Sandbox`.
8. Review the `Clearinghouse` tab on the claim detail page for transaction
   metadata.
9. In the Claim Replay Lab, review the lifecycle timeline for the
   `validation:*` clearinghouse transaction.

For local Optum setup, use:

```text
CLEARINGHOUSE_MODE=optum_sandbox
CLEARINGHOUSE_VENDOR=optum
CLAIMS_TEST_ONLY=true
ALLOW_PRODUCTION_CLAIMS=false
OPTUM_ENV=sandbox
OPTUM_CLIENT_ID=<provided-by-optum>
OPTUM_CLIENT_SECRET=<provided-by-optum>
```

Do not put Optum secrets in source control, docs, review exports, screenshots,
chat, or logs.

## End-to-End Mock Lifecycle Smoke

Run this path before any external sandbox, production clearinghouse, or payer
pilot work. Use only synthetic claims and local/mock mode.

### Environment

Set local test gates:

```text
CLEARINGHOUSE_MODE=mock
CLEARINGHOUSE_VENDOR=mock
CLAIMS_TEST_ONLY=true
ALLOW_PRODUCTION_CLAIMS=false
CLEARINGHOUSE_LAUNCH_READINESS_APPROVED=false
```

Restart the local dev server after changing environment variables.

### Checklist

1. Seed synthetic billing scenarios.
   - Run `claimTransactions:seedClearinghouseReplayScenarios`.
   - If needed, seed synthetic billing data through the existing dev seed
     helpers or Replay Lab.
2. Run Clara scrubber.
   - Use `clara:scrubThenRouteClaim` or the Claim Replay Lab
     `Run Clara scrub loop` action.
   - Expected: clean claims become `clean` or `repaired_clean`; risky claims
     route to human review after no more than two repair attempts.
   - The Claim Replay Lab also has `Run local replay scrub / Generate 837P`.
     That local check is only a lightweight fixture-readiness check for 837P
     preview generation. It is not Clara's full two-attempt repair loop.
3. Generate test 837P.
   - Use Replay Lab or `generate_837p` tool wrapper.
   - Expected: payload hash, safe preview, control numbers, and warnings only.
4. Local validate 837P.
   - Use `validate837PLocal`.
   - Expected: ISA, GS, ST, BHT, CLM, service line, and control-number checks
     pass for clean synthetic payloads.
5. Submit to mock clearinghouse.
   - Use `claimTransactions:submitBatchToMockClearinghouse` or Replay Lab.
   - Expected: 837P transaction row and batch status `submitted`.
6. Ingest 999 accepted.
   - Use `claimTransactions:fetchMock999` or
     `claimTransactions:ingest999Acknowledgment`.
   - Expected: batch status `file_accepted`; claims await 277CA and do not age
     as AR yet.
7. Ingest 277CA accepted.
   - Use `claimTransactions:fetchMock277CA` or
     `claimTransactions:ingest277CAAcknowledgment`.
   - Expected: claim status `accepted_by_clearinghouse`; batch items accepted.
8. Ingest 835 paid full.
   - Use `claimTransactions:fetchMock835` or `era:ingestMock835` then
     `era:postEraPayments`.
   - Expected: `remittanceReports` and `remittanceLines` rows exist, claim is
     `paid`, linked charges are paid, and patient balance is zero.
9. Run partial payment scenario.
   - Use `payer_partial_patient_resp_835`.
   - Expected: patient responsibility is calculated from ERA line data; no
     write-off or payment plan is automatic.
10. Run 999 rejection scenario.
    - Use `reject_file_syntax_999`.
    - Expected: batch status `file_rejected`; batch items rejected; claims are
      blocked for review and not AR.
11. Run 277CA rejection scenario.
    - Use `reject_claim_invalid_subscriber_277ca`,
      `reject_claim_missing_auth_277ca`, or
      `reject_claim_invalid_modifier_277ca`.
    - Expected: claim status `rejected_by_clearinghouse`; repair/review
      workflow starts; rejected delivery failures do not age as AR.
12. Run 835 denial scenario.
    - Use `payer_denied_auth_835`, `payer_denied_eligibility_835`, or
      `payer_denied_coding_835`.
    - Expected: Dina denial work item, evidence packet, recovery recommendation,
      and Agent Inbox escalation for risky/ambiguous cases.
13. Verify production mode fails closed.
    - Set production-like flags only in a throwaway local shell and confirm
      `assertNoProductionSubmission()` and `requireSyntheticClaimMode()` block
      test/replay actions unless every production gate is explicitly approved.
    - Restore mock/test-only mode immediately after this check.

### Manual QA Matrix

| Scenario | Input | Expected batch status | Expected claim status | Expected acknowledgment status | Expected remittance result | Expected human review |
| --- | --- | --- | --- | --- | --- | --- |
| Clean paid full | `accept_clean` or `payer_paid_full_835` | `completed` after 835 | `paid` | 999 accepted, 277CA accepted | Paid line, zero patient balance | No |
| Partial patient responsibility | `payer_partial_patient_resp_835` | `completed` or `partially_posted` | accepted/posted with balance | 999 accepted, 277CA accepted | Partial line with patient responsibility | Review if payer/patient balance ambiguity |
| 999 file rejection | `reject_file_syntax_999` | `file_rejected` | `rejected_by_clearinghouse` or blocked review | 999 rejected | No 835 | Yes |
| 277CA invalid subscriber | `reject_claim_invalid_subscriber_277ca` | `partially_accepted` or review | `rejected_by_clearinghouse` | 999 accepted, 277CA rejected | No 835 | Yes |
| 277CA missing auth | `reject_claim_missing_auth_277ca` | `partially_accepted` or review | `rejected_by_clearinghouse` | 999 accepted, 277CA rejected | No 835 | Yes |
| 835 auth denial | `payer_denied_auth_835` | `completed` | `denied` | 999 accepted, 277CA accepted | Denied line with auth CARC/RARC | Yes, Dina handoff |
| 835 eligibility denial | `payer_denied_eligibility_835` | `completed` | `denied` | 999 accepted, 277CA accepted | Denied line with eligibility reason | Yes, Dina handoff |
| 835 coding denial | `payer_denied_coding_835` | `completed` | `denied` | 999 accepted, 277CA accepted | Denied line with coding reason | Yes, coding review |
| Unmatched ERA | `unmatched_era` | review | unchanged or review | 999/277CA may be accepted | Unmatched remittance line | Yes |
| Overpayment risk | `overpayment_risk` | review | review | 999/277CA may be accepted | Overpayment/review line | Yes, no auto-refund |

## Go-Live Checklist

Production claim submission is not allowed until all of the following are
complete and documented:

- BAA/vendor approvals for every PHI or claim-processing vendor.
- Optum, Stedi, or Availity credentials for the intended environment.
- Payer enrollment complete.
- Transaction enrollment complete for 837P, 999, 277CA, and 835 as applicable.
- Synthetic mock lifecycle tests passing for clean, partial, rejected, denied,
  unmatched, and overpayment scenarios.
- External sandbox/test-clearinghouse validation passing with synthetic claims.
- Sampled real pilot claims reconciled manually before automation expands.
- Billing director approval.
- Compliance approval.
- Rollback plan for disabling claim submission and reverting to manual billing.

## Known Limitations

- The X12 builder is test-grade. It is not a full production-compliant 837P
  implementation.
- Optum validation is not payer submission, payer acceptance, adjudication, or
  payment.
- The mock clearinghouse simulator is deterministic. It proves application
  lifecycle behavior; it is not a payer guarantee.
- No real PHI belongs in tests, seed data, sandbox requests, replay payloads, or
  docs.
- Production clearinghouse submission remains blocked by default.

## Guardrails

- Never use real PHI in test mode.
- Never use real patient names, DOBs, addresses, subscriber IDs, SSNs, payer IDs,
  diagnosis narratives, or clinical note text in sandbox requests.
- Never paste secrets into docs.
- Never enable production claim submission from a local route.
- Never store raw claim payloads in `clearinghouseTransactions`.
- Use payload hashes and safe previews only.
- Do not treat validation as payer submission.
- Synthetic records must be obvious: `Test Patient`, `Demo Provider`, `TEST`
  payer names, `TEST-MBR-*` member IDs, and `synth-*` external claim IDs.
- Ambiguous billing, COB, subscriber identity, coding, auth, refund, write-off,
  appeal, or policy outcomes must route to human review.

## Config Helpers

The central contract lives in `lib/clearinghouse/config.ts`.

- `getClearinghouseMode()`
- `getConfiguredClearinghouseVendor()`
- `isClaimsTestOnly()`
- `isProductionClaimAllowed()`
- `requireSyntheticClaimMode()`
- `assertNoProductionSubmission()`
- `assertVendorCredentialsForMode()`
- `assertOptumSandboxConfig()`
- `assertStediTestConfig()`
- `assertAvailityDemoConfig()`

Production mode fails closed unless all required env gates and vendor
credentials are present. Non-production vendor modes require `CLAIMS_TEST_ONLY=true`.

## Current Build Status

- Fail-closed clearinghouse config exists.
- Canonical claim batches, batch items, acknowledgments, remittance reports,
  remittance lines, and replay scenario tables exist.
- Test-grade X12 generation and local validation exist.
- Mock clearinghouse simulator supports deterministic 837P, 999, 277CA, and 835
  flows.
- Claim Replay Lab exists for staff/admin test operation.
- Optum sandbox validation is available only under sandbox/test-only gates.
- Stedi test and Availity demo remain safe scaffolds until credentials and
  onboarding details are available.

## Clearinghouse QA Hardening Status

Replay Lab currently exposes the important simulator scenarios:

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

Every Replay Lab scenario run should create a persisted expected-vs-actual QA
record in `clearinghouseReplayRuns` and step rows in
`clearinghouseReplayRunSteps`. The run report should show seed, prepare claim,
Clara scrub, 837P generation, local validation, mock submit, 999, 277CA, 835,
patient responsibility, denial handoff, Agent Inbox escalation, and final
expected-vs-actual statuses.

The mock lifecycle is the authoritative local QA path:

1. Seed synthetic billing scenarios.
2. Run Clara's real scrub loop when testing Clara, or local replay scrub only
   when testing fixture readiness.
3. Generate test-grade 837P and local validation output.
4. Submit to the mock clearinghouse.
5. Ingest 999.
6. Ingest 277CA.
7. Ingest 835.
8. Verify claim status, remittance lines, patient responsibility, denial
   handoff, Agent Inbox escalation, and `agentCost` rows.

Raw EDI and PHI storage policy:

- Do not store raw production 837P, 999, 277CA, or 835 payloads in broad
  database fields, logs, agent action summaries, audit metadata, screenshots,
  or review exports.
- Store payload hashes, short safe previews, deidentified parsed summaries, and
  storage IDs only.
- Legacy fields that can contain raw EDI, including claim `edi837p`/`edi277ca`
  style fields and old ERA payload fields, must be treated as restricted data
  and not surfaced broadly.
- Synthetic replay payloads must remain visibly synthetic and must not contain
  real patient, subscriber, provider, or payer PHI.

Optum status:

- Optum sandbox readiness is visible from Replay Lab and claim detail surfaces.
- The readiness panel checks local configuration only and never displays
  secrets.
- The current Optum connector is validation-only. It does not submit to a
  payer, does not prove adjudication, and must not mark claims accepted, paid,
  or denied.
- A synthetic sandbox validation has been run successfully with the current
  mapper. Future mapper patches must be based on recorded safe Optum error
  summaries, not guesses.

Known limitations:

- X12 builder remains test-grade only.
- Optum remains validation-only.
- Stedi and Availity are scaffold-only until account setup, credentials,
  onboarding, and official payload details are available.
- Production claims remain disabled by default and blocked by fail-closed gates.
