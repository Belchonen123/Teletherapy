import { createHash } from "node:crypto";

type ChargeInput = {
  cpt: string;
  modifiers?: string[];
  expectedReimbursementCents?: number | null;
  placeOfService?: string | null;
};

export type OptumProfessionalClaimValidationPayload = {
  controlNumber: string;
  tradingPartnerServiceId: string;
  submitter: {
    organizationName: string;
    contactInformation: {
      name: string;
      phoneNumber: string;
    };
  };
  receiver: {
    organizationName: string;
  };
  subscriber: Record<string, unknown>;
  providers: Array<Record<string, unknown>>;
  claimInformation: {
    claimFilingCode: string;
    patientControlNumber: string;
    claimChargeAmount: string;
    placeOfServiceCode: string;
    claimFrequencyCode: "1" | "7";
    signatureIndicator: string;
    planParticipationCode: string;
    benefitsAssignmentCertificationIndicator: string;
    releaseInformationCode: string;
    healthCareCodeInformation: Array<{
      diagnosisTypeCode: string;
      diagnosisCode: string;
    }>;
    serviceFacilityLocation: Record<string, unknown>;
    serviceLines: Array<{
      serviceDate: string;
      professionalService: {
        procedureIdentifier: string;
        lineItemChargeAmount: string;
        procedureCode: string;
        procedureModifier?: string[];
        measurementUnit: string;
        serviceUnitCount: string;
        compositeDiagnosisCodePointers: {
          diagnosisCodePointers: string[];
        };
      };
    }>;
  };
};

export type OptumSyntheticClaimInput = {
  claimId: string;
  externalClaimId?: string | null;
  payerName?: string | null;
  payerId?: string | null;
  claimFrequencyCode?: "1" | "7";
  charges: ChargeInput[];
};

function dollars(cents?: number | null) {
  return ((cents ?? 0) / 100).toFixed(2);
}

function controlNumber(seed: string) {
  const hex = createHash("sha256").update(seed).digest("hex");
  const n = Number.parseInt(hex.slice(0, 8), 16) % 1000000000;
  return String(n).padStart(9, "0");
}

function totalCharge(charges: ChargeInput[]) {
  return charges.reduce(
    (sum, charge) => sum + (charge.expectedReimbursementCents ?? 0),
    0,
  );
}

function optumSandboxReceiverName(payerId: string, fallbackName?: string | null) {
  // Observed from successful Optum sandbox validation on 2026-05-15:
  // tradingPartnerServiceId 9496 returns payerName "EXTRA HEALTHY INSURANCE".
  // Keep the internal synthetic payer display out of the request receiver name
  // for this canned sandbox payer.
  if (payerId === "9496") return "EXTRA HEALTHY INSURANCE";
  return fallbackName?.trim() || "EXTRA HEALTHY INSURANCE";
}

export function buildOptumSyntheticValidationPayload(
  input: OptumSyntheticClaimInput,
) {
  const control = controlNumber(input.externalClaimId ?? input.claimId);
  const payerId = input.payerId ?? "9496";
  const receiverName = optumSandboxReceiverName(payerId, input.payerName);
  const serviceLines = input.charges.map((charge, index) => ({
    serviceDate: "20050514",
    professionalService: {
      procedureIdentifier: "HC",
      lineItemChargeAmount: dollars(charge.expectedReimbursementCents ?? 10000),
      procedureCode: charge.cpt || "90834",
      procedureModifier:
        charge.modifiers && charge.modifiers.length > 0
          ? charge.modifiers.slice(0, 4)
          : undefined,
      measurementUnit: "UN",
      serviceUnitCount: "1",
      compositeDiagnosisCodePointers: {
        diagnosisCodePointers: [String(Math.min(index + 1, 1))],
      },
    },
  }));
  const total = totalCharge(input.charges) || serviceLines.length * 10000;

  const payload: OptumProfessionalClaimValidationPayload = {
    controlNumber: control,
    tradingPartnerServiceId: payerId,
    submitter: {
      organizationName: "REGIONAL PPO NETWORK",
      contactInformation: {
        name: "SUBMITTER CONTACT INFO",
        phoneNumber: "123456789",
      },
    },
    receiver: {
      organizationName: receiverName,
    },
    subscriber: {
      memberId: "0000000001",
      paymentResponsibilityLevelCode: "P",
      firstName: "johnone",
      lastName: "doeOne",
      gender: "M",
      dateOfBirth: "19800102",
      policyNumber: "00001",
      address: {
        address1: "123 address1",
        city: "city1",
        state: "wa",
        postalCode: "981010000",
      },
    },
    providers: [
      {
        providerType: "BillingProvider",
        npi: "1760854442",
        employerId: "123456789",
        organizationName: "HAPPY DOCTORS GROUPPRACTICE",
        address: {
          address1: "000 address1",
          city: "city2",
          state: "tn",
          postalCode: "372030000",
        },
        contactInformation: {
          name: "janetwo doetwo",
          phoneNumber: "0000000001",
        },
      },
      {
        providerType: "RenderingProvider",
        npi: "1942788757",
        firstName: "janetwo",
        lastName: "doetwo",
        middleName: "middletwo",
      },
    ],
    claimInformation: {
      claimFilingCode: "CI",
      patientControlNumber: "12345",
      claimChargeAmount: dollars(total),
      placeOfServiceCode: input.charges[0]?.placeOfService ?? "10",
      claimFrequencyCode: input.claimFrequencyCode ?? "1",
      signatureIndicator: "Y",
      planParticipationCode: "A",
      benefitsAssignmentCertificationIndicator: "Y",
      releaseInformationCode: "Y",
      healthCareCodeInformation: [
        {
          diagnosisTypeCode: "BK",
          diagnosisCode: "F411",
        },
      ],
      serviceFacilityLocation: {
        organizationName: "HAPPY DOCTORS GROUP",
        address: {
          address1: "000 address1",
          city: "city2",
          state: "tn",
          postalCode: "372030000",
        },
      },
      serviceLines,
    },
  };

  const payloadJson = JSON.stringify(payload);
  const payloadHash = createHash("sha256").update(payloadJson).digest("hex");
  const payloadPreview = {
    synthetic: true,
    claimId: input.claimId,
    endpoint: "professionalclaims/v3/validation",
    controlNumber: control,
    payerId,
    payerName: receiverName,
    internalPayerName: input.payerName?.trim() || undefined,
    serviceLineCount: serviceLines.length,
    totalChargeAmount: dollars(total),
  };

  return { payload, payloadHash, payloadPreview };
}
