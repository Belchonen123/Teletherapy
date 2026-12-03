import type { MockClearinghouseScenarioKey } from "./types";

export type MockScenarioConfig = {
  key: MockClearinghouseScenarioKey;
  title: string;
  file999: "accepted" | "rejected";
  claimAck: "accepted" | "rejected" | "partial" | "pending";
  era:
    | "paid"
    | "partial"
    | "denied_auth"
    | "denied_eligibility"
    | "denied_coding"
    | "unmatched"
    | "overpayment"
    | "none";
  rejectionCategory?: string;
  rejectionReason?: string;
};

export const MOCK_CLEARINGHOUSE_SCENARIOS: Record<
  MockClearinghouseScenarioKey,
  MockScenarioConfig
> = {
  accept_clean: {
    key: "accept_clean",
    title: "Accept clean claim",
    file999: "accepted",
    claimAck: "accepted",
    era: "paid",
  },
  reject_file_syntax_999: {
    key: "reject_file_syntax_999",
    title: "Reject file syntax at 999",
    file999: "rejected",
    claimAck: "pending",
    era: "none",
    rejectionCategory: "file_syntax",
    rejectionReason: "Mock 999 rejected the synthetic file envelope.",
  },
  reject_claim_invalid_subscriber_277ca: {
    key: "reject_claim_invalid_subscriber_277ca",
    title: "Reject invalid subscriber at 277CA",
    file999: "accepted",
    claimAck: "rejected",
    era: "none",
    rejectionCategory: "subscriber",
    rejectionReason: "Invalid subscriber/member ID in synthetic claim.",
  },
  reject_claim_missing_auth_277ca: {
    key: "reject_claim_missing_auth_277ca",
    title: "Reject missing auth at 277CA",
    file999: "accepted",
    claimAck: "rejected",
    era: "none",
    rejectionCategory: "authorization",
    rejectionReason: "Prior authorization missing in synthetic claim.",
  },
  reject_claim_invalid_modifier_277ca: {
    key: "reject_claim_invalid_modifier_277ca",
    title: "Reject invalid modifier at 277CA",
    file999: "accepted",
    claimAck: "rejected",
    era: "none",
    rejectionCategory: "coding",
    rejectionReason: "Modifier conflict in synthetic claim.",
  },
  partial_batch_acceptance: {
    key: "partial_batch_acceptance",
    title: "Partial batch acceptance",
    file999: "accepted",
    claimAck: "partial",
    era: "partial",
    rejectionCategory: "subscriber",
    rejectionReason: "One synthetic claim rejected while others accepted.",
  },
  delayed_277ca: {
    key: "delayed_277ca",
    title: "Delayed 277CA",
    file999: "accepted",
    claimAck: "pending",
    era: "none",
  },
  payer_paid_full_835: {
    key: "payer_paid_full_835",
    title: "Payer paid full",
    file999: "accepted",
    claimAck: "accepted",
    era: "paid",
  },
  payer_partial_patient_resp_835: {
    key: "payer_partial_patient_resp_835",
    title: "Partial paid with patient responsibility",
    file999: "accepted",
    claimAck: "accepted",
    era: "partial",
  },
  payer_denied_auth_835: {
    key: "payer_denied_auth_835",
    title: "Payer denied auth",
    file999: "accepted",
    claimAck: "accepted",
    era: "denied_auth",
  },
  payer_denied_eligibility_835: {
    key: "payer_denied_eligibility_835",
    title: "Payer denied eligibility",
    file999: "accepted",
    claimAck: "accepted",
    era: "denied_eligibility",
  },
  payer_denied_coding_835: {
    key: "payer_denied_coding_835",
    title: "Payer denied coding",
    file999: "accepted",
    claimAck: "accepted",
    era: "denied_coding",
  },
  duplicate_claim: {
    key: "duplicate_claim",
    title: "Duplicate claim",
    file999: "accepted",
    claimAck: "rejected",
    era: "none",
    rejectionCategory: "duplicate",
    rejectionReason: "Duplicate synthetic claim detected.",
  },
  unmatched_era: {
    key: "unmatched_era",
    title: "Unmatched ERA",
    file999: "accepted",
    claimAck: "accepted",
    era: "unmatched",
  },
  overpayment_risk: {
    key: "overpayment_risk",
    title: "Overpayment risk",
    file999: "accepted",
    claimAck: "accepted",
    era: "overpayment",
  },
};

export function getMockClearinghouseScenario(
  key: MockClearinghouseScenarioKey = "accept_clean",
) {
  return (
    MOCK_CLEARINGHOUSE_SCENARIOS[key] ??
    MOCK_CLEARINGHOUSE_SCENARIOS.accept_clean
  );
}
