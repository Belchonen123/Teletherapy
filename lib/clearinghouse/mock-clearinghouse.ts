import { hashX12Payload } from "../x12/hash-payload";
import { getMockClearinghouseScenario } from "./scenarios";
import type {
  Mock277CAClaimStatus,
  Mock277CAResponse,
  Mock835Line,
  Mock835Response,
  Mock999Response,
  Submit837Request,
  Submit837Response,
} from "./types";

function tx(prefix: string, batchId: string, scenarioKey: string) {
  return `${prefix}-${scenarioKey}-${hashX12Payload(batchId).slice(0, 12)}`;
}

function control(prefix: string, value: string) {
  return `${prefix}-${hashX12Payload(value).slice(0, 10)}`;
}

export function submit837ToMockClearinghouse(
  request: Submit837Request,
): Submit837Response {
  const scenario = getMockClearinghouseScenario(request.scenarioKey);
  return {
    batchId: request.batchId,
    externalTransactionId: tx("mock-submit837", request.batchId, scenario.key),
    status: scenario.file999 === "rejected" ? "rejected" : "submitted",
    scenarioKey: scenario.key,
    responseSummary: `Mock clearinghouse received ${request.claims.length} synthetic claim(s) for ${scenario.title}.`,
    parsedJsonSummary: {
      scenarioKey: scenario.key,
      claimCount: request.claims.length,
      payloadHash: request.payloadHash,
      batchControlNumber: request.batchControlNumber,
    },
  };
}

export function createMock999Response(
  request: Submit837Request,
): Mock999Response {
  const scenario = getMockClearinghouseScenario(request.scenarioKey);
  const accepted = scenario.file999 === "accepted";
  return {
    batchId: request.batchId,
    externalTransactionId: tx("mock-999", request.batchId, scenario.key),
    status: accepted ? "accepted" : "rejected",
    rejectionCategory: accepted ? undefined : scenario.rejectionCategory,
    rejectionReason: accepted ? undefined : scenario.rejectionReason,
    rawX12: `ST*999*0001~AK1*HC*${request.batchControlNumber}~AK9*${accepted ? "A" : "R"}~SE*4*0001~`,
    parsedJsonSummary: {
      scenarioKey: scenario.key,
      fileStatus: accepted ? "accepted" : "rejected",
      claimCount: request.claims.length,
    },
  };
}

export function createMock277CAResponse(
  request: Submit837Request,
): Mock277CAResponse {
  const scenario = getMockClearinghouseScenario(request.scenarioKey);
  const claimStatuses: Mock277CAClaimStatus[] = request.claims.map(
    (claim, index) => {
      const rejected =
        scenario.claimAck === "rejected" ||
        (scenario.claimAck === "partial" &&
          index === request.claims.length - 1);
      const pending = scenario.claimAck === "pending";
      return {
        claimId: claim.claimId,
        externalClaimId: claim.externalClaimId,
        status: pending ? "pending" : rejected ? "rejected" : "accepted",
        rejectionCategory: rejected ? scenario.rejectionCategory : undefined,
        rejectionReason: rejected ? scenario.rejectionReason : undefined,
        payerControlNumber:
          rejected || pending
            ? undefined
            : control("PAYER", claim.externalClaimId),
      };
    },
  );

  const status =
    scenario.claimAck === "partial"
      ? "partial"
      : scenario.claimAck === "pending"
        ? "pending"
        : scenario.claimAck === "rejected"
          ? "rejected"
          : "accepted";

  return {
    batchId: request.batchId,
    externalTransactionId: tx("mock-277ca", request.batchId, scenario.key),
    status,
    claimStatuses,
    rawX12: `ST*277*0001~BHT*0085*08*${request.batchControlNumber}~SE*3*0001~`,
    parsedJsonSummary: {
      scenarioKey: scenario.key,
      status,
      claimStatuses,
    },
  };
}

function lineForEra(
  era: ReturnType<typeof getMockClearinghouseScenario>["era"],
  claim: Submit837Request["claims"][number],
  index: number,
): Mock835Line {
  const billed = Math.max(0, claim.billedCents || 15000);
  if (era === "partial") {
    return {
      claimId: claim.claimId,
      externalClaimId: claim.externalClaimId,
      serviceDate: claim.serviceDate,
      cpt: claim.cpt,
      billedCents: billed,
      allowedCents: billed,
      paidCents: Math.round(billed * 0.7),
      adjustmentCents: 0,
      patientResponsibilityCents: billed - Math.round(billed * 0.7),
      carcCodes: ["PR-1"],
      rarcCodes: [],
      status: "partial",
    };
  }
  if (
    era === "denied_auth" ||
    era === "denied_eligibility" ||
    era === "denied_coding"
  ) {
    const codes =
      era === "denied_auth"
        ? ["CO-197"]
        : era === "denied_eligibility"
          ? ["CO-109"]
          : ["CO-16"];
    return {
      claimId: claim.claimId,
      externalClaimId: claim.externalClaimId,
      serviceDate: claim.serviceDate,
      cpt: claim.cpt,
      billedCents: billed,
      allowedCents: 0,
      paidCents: 0,
      adjustmentCents: billed,
      patientResponsibilityCents: 0,
      carcCodes: codes,
      rarcCodes: [],
      status: "denied",
    };
  }
  if (era === "unmatched") {
    return {
      externalClaimId: `UNMATCHED-${index + 1}`,
      serviceDate: claim.serviceDate,
      cpt: claim.cpt,
      billedCents: billed,
      allowedCents: billed,
      paidCents: Math.round(billed * 0.8),
      status: "unmatched",
    };
  }
  if (era === "overpayment") {
    return {
      claimId: claim.claimId,
      externalClaimId: claim.externalClaimId,
      serviceDate: claim.serviceDate,
      cpt: claim.cpt,
      billedCents: billed,
      allowedCents: billed,
      paidCents: billed + 5000,
      adjustmentCents: -5000,
      patientResponsibilityCents: 0,
      carcCodes: [],
      rarcCodes: ["N830"],
      status: "overpayment",
    };
  }
  return {
    claimId: claim.claimId,
    externalClaimId: claim.externalClaimId,
    serviceDate: claim.serviceDate,
    cpt: claim.cpt,
    billedCents: billed,
    allowedCents: billed,
    paidCents: billed,
    adjustmentCents: 0,
    patientResponsibilityCents: 0,
    carcCodes: [],
    rarcCodes: [],
    status: "paid",
  };
}

export function createMock835Response(
  request: Submit837Request,
): Mock835Response {
  const scenario = getMockClearinghouseScenario(request.scenarioKey);
  const lines =
    scenario.era === "none"
      ? []
      : request.claims.map((claim, index) =>
          lineForEra(scenario.era, claim, index),
        );
  const totalPaidCents = lines.reduce((sum, line) => sum + line.paidCents, 0);
  return {
    batchId: request.batchId,
    externalTransactionId: tx("mock-835", request.batchId, scenario.key),
    eraTraceId: control("ERA", `${request.batchId}-${scenario.key}`),
    checkOrEftNumber: control("EFT", request.batchId),
    payerName: "Mock Payer TEST",
    totalPaidCents,
    status: lines.some(
      (line) => line.status === "unmatched" || line.status === "overpayment",
    )
      ? "review"
      : lines.some((line) => line.status === "partial")
        ? "partially_posted"
        : "posted",
    lines,
    rawX12: `ST*835*0001~BPR*I*${(totalPaidCents / 100).toFixed(2)}*C*ACH~SE*3*0001~`,
    parsedJsonSummary: {
      scenarioKey: scenario.key,
      totalPaidCents,
      lineCount: lines.length,
      statuses: lines.map((line) => line.status),
    },
  };
}
