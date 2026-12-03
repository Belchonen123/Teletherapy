export type ClaimFrequencyCode = "1" | "7";

export type X12ServiceLineInput = {
  chargeId?: string;
  serviceDateUtcMs: number;
  cpt: string;
  icd10?: string[];
  modifiers?: string[];
  placeOfService?: string | null;
  authNumber?: string | null;
  chargeAmountCents?: number | null;
};

export type Build837PTestPayloadInput = {
  claimControlNumber?: string | number;
  batchControlNumber?: string | number;
  claimFrequencyCode?: ClaimFrequencyCode;
  originalClaimControlNumber?: string | null;
  serviceLines: X12ServiceLineInput[];
  billingProviderName?: string;
  billingProviderNpi?: string;
  receiverName?: string;
};

export type X12ControlNumbers = {
  interchangeControlNumber: string;
  groupControlNumber: string;
  transactionControlNumber: string;
  claimControlNumber: string;
  batchControlNumber: string;
};

export type Build837PTestPayloadResult = {
  payload: string;
  payloadHash: string;
  payloadPreview: string;
  controlNumbers: X12ControlNumbers;
  warnings: string[];
};

export type Validate837PLocalResult = {
  ok: boolean;
  errors: string[];
  warnings: string[];
  segmentCount: number;
  serviceLineCount: number;
};
