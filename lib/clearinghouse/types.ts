export type ValidationResult = {
  ok: boolean;
  vendor: string;
  mode: string;
  status: string;
  editStatus?: string;
  externalTransactionId?: string;
  traceId?: string;
  payerId?: string;
  payerName?: string;
  responseSummary: string;
  rawResponse: unknown;
};

export type ProfessionalClaimValidationInput = {
  claimId: string;
  payload: Record<string, unknown>;
  payloadHash: string;
  payloadPreview: Record<string, unknown>;
};

export type SubmissionResult = {
  ok: boolean;
  status: string;
  responseSummary: string;
};

export type MockClearinghouseScenarioKey =
  | "accept_clean"
  | "reject_file_syntax_999"
  | "reject_claim_invalid_subscriber_277ca"
  | "reject_claim_missing_auth_277ca"
  | "reject_claim_invalid_modifier_277ca"
  | "partial_batch_acceptance"
  | "delayed_277ca"
  | "payer_paid_full_835"
  | "payer_partial_patient_resp_835"
  | "payer_denied_auth_835"
  | "payer_denied_eligibility_835"
  | "payer_denied_coding_835"
  | "duplicate_claim"
  | "unmatched_era"
  | "overpayment_risk";

export type MockClaimSummary = {
  claimId: string;
  externalClaimId: string;
  billedCents: number;
  cpt?: string;
  serviceDate?: string;
};

export type Submit837Request = {
  batchId: string;
  batchControlNumber: string;
  scenarioKey?: MockClearinghouseScenarioKey;
  payloadHash: string;
  payloadPreview?: string;
  claims: MockClaimSummary[];
};

export type Submit837Response = {
  batchId: string;
  externalTransactionId: string;
  status: "submitted" | "rejected";
  scenarioKey: MockClearinghouseScenarioKey;
  responseSummary: string;
  parsedJsonSummary: Record<string, unknown>;
};

export type Mock999Response = {
  batchId: string;
  externalTransactionId: string;
  status: "accepted" | "rejected";
  rejectionCategory?: string;
  rejectionReason?: string;
  rawX12?: string;
  parsedJsonSummary: Record<string, unknown>;
};

export type Mock277CAClaimStatus = {
  claimId: string;
  externalClaimId: string;
  status: "accepted" | "rejected" | "pending";
  rejectionCategory?: string;
  rejectionReason?: string;
  payerControlNumber?: string;
};

export type Mock277CAResponse = {
  batchId: string;
  externalTransactionId: string;
  status: "accepted" | "rejected" | "partial" | "pending";
  claimStatuses: Mock277CAClaimStatus[];
  rawX12?: string;
  parsedJsonSummary: Record<string, unknown>;
};

export type Mock835Line = {
  claimId?: string;
  externalClaimId: string;
  serviceDate?: string;
  cpt?: string;
  billedCents: number;
  allowedCents?: number;
  paidCents: number;
  adjustmentCents?: number;
  patientResponsibilityCents?: number;
  carcCodes?: string[];
  rarcCodes?: string[];
  status:
    | "paid"
    | "partial"
    | "denied"
    | "cob"
    | "overpayment"
    | "unmatched"
    | "review";
};

export type Mock835Response = {
  batchId: string;
  externalTransactionId: string;
  eraTraceId: string;
  checkOrEftNumber?: string;
  payerName?: string;
  totalPaidCents: number;
  status: "received" | "parsed" | "posted" | "partially_posted" | "review";
  lines: Mock835Line[];
  rawX12?: string;
  parsedJsonSummary: Record<string, unknown>;
};
