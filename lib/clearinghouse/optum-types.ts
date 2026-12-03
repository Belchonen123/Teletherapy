export type OptumTokenResponse = {
  access_token?: string;
  token_type?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
};

export type OptumValidationResponse = {
  status?: string;
  error?: string;
  error_description?: string;
  message?: string;
  controlNumber?: string;
  tradingPartnerServiceId?: string;
  editStatus?: string;
  claimReference?: {
    correlationId?: string;
    submitterId?: string;
    customerClaimNumber?: string;
    patientControlNumber?: string;
    timeOfResponse?: string;
    claimType?: string;
    formatVersion?: string;
    rhclaimNumber?: string;
  };
  meta?: {
    submitterId?: string;
    senderId?: string;
    billerId?: string;
    traceId?: string;
    applicationMode?: string;
  };
  payer?: {
    payerName?: string;
    payerID?: string;
  };
  errors?: unknown;
};
