import { hashX12Payload } from "./hash-payload";

export type NormalizedRemittanceLineStatus =
  | "paid"
  | "partial"
  | "denied"
  | "cob"
  | "overpayment"
  | "unmatched"
  | "review";

export type Normalized835Line = {
  externalClaimId: string;
  claimId?: string;
  cpt?: string;
  serviceDate?: string;
  billedCents: number;
  allowedCents?: number;
  paidCents: number;
  adjustmentCents?: number;
  patientResponsibilityCents?: number;
  carcCodes: string[];
  rarcCodes: string[];
  status: NormalizedRemittanceLineStatus;
  denialCategory?: string;
};

export type Normalized835Report = {
  payerName?: string;
  traceId: string;
  checkOrEftNumber?: string;
  receivedAt: number;
  totalPaidCents: number;
  lines: Normalized835Line[];
  rawPayloadHash?: string;
  payloadPreview?: string;
  source: "raw_x12" | "mock_json" | "vendor_json";
};

type Adjustment = { group: string; code: string; amountCents: number };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function asString(value: unknown) {
  return typeof value === "string" ? value : undefined;
}

function asNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.round(value)
    : undefined;
}

function asStringArray(value: unknown) {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function toCents(value: string | undefined) {
  if (!value) return undefined;
  const n = Number(value);
  if (!Number.isFinite(n)) return undefined;
  return Math.round(n * 100);
}

function splitSegments(raw: string) {
  const cleaned = raw.trim();
  const segments = cleaned.includes("~")
    ? cleaned.split("~")
    : cleaned.split(/\r?\n/);
  return segments.map((segment) => segment.trim()).filter(Boolean);
}

function statusFromAmounts(args: {
  billedCents: number;
  allowedCents?: number;
  paidCents: number;
  patientResponsibilityCents?: number;
  carcCodes: string[];
}): NormalizedRemittanceLineStatus {
  if (args.paidCents > args.billedCents) return "overpayment";
  if (args.carcCodes.some((code) => code === "CO-22")) return "cob";
  if (args.paidCents === 0 && args.carcCodes.length > 0) return "denied";
  if ((args.patientResponsibilityCents ?? 0) > 0) return "partial";
  if (args.paidCents > 0 && args.paidCents < args.billedCents) return "partial";
  if (args.paidCents >= args.billedCents || args.paidCents > 0) return "paid";
  return "review";
}

function denialCategoryFromCodes(carcCodes: string[], status: string) {
  if (status !== "denied" && status !== "cob") return undefined;
  if (carcCodes.some((code) => code === "CO-197")) return "authorization";
  if (carcCodes.some((code) => code === "CO-109" || code === "CO-204")) {
    return "eligibility";
  }
  if (carcCodes.some((code) => code === "CO-16")) return "coding";
  if (carcCodes.some((code) => code === "CO-22")) return "COB";
  if (carcCodes.some((code) => code === "CO-18")) return "duplicate";
  if (carcCodes.some((code) => code === "CO-29")) return "timely_filing";
  if (carcCodes.some((code) => code === "CO-50")) {
    return "medical_necessity";
  }
  return carcCodes.length ? "other" : undefined;
}

function normalizeMockLine(value: unknown): Normalized835Line | null {
  if (!isRecord(value)) return null;
  const externalClaimId = asString(value.externalClaimId);
  if (!externalClaimId) return null;
  const billedCents = asNumber(value.billedCents) ?? 0;
  const paidCents = asNumber(value.paidCents) ?? 0;
  const carcCodes = asStringArray(value.carcCodes);
  const line: Normalized835Line = {
    externalClaimId,
    claimId: asString(value.claimId),
    serviceDate: asString(value.serviceDate),
    cpt: asString(value.cpt),
    billedCents,
    allowedCents: asNumber(value.allowedCents),
    paidCents,
    adjustmentCents: asNumber(value.adjustmentCents),
    patientResponsibilityCents: asNumber(value.patientResponsibilityCents),
    carcCodes,
    rarcCodes: asStringArray(value.rarcCodes),
    status:
      (asString(value.status) as NormalizedRemittanceLineStatus | undefined) ??
      statusFromAmounts({
        billedCents,
        paidCents,
        patientResponsibilityCents: asNumber(value.patientResponsibilityCents),
        carcCodes,
      }),
  };
  line.denialCategory =
    asString(value.denialCategory) ??
    denialCategoryFromCodes(carcCodes, line.status);
  return line;
}

function parseRaw835(raw835: string, receivedAt: number): Normalized835Report {
  const segments = splitSegments(raw835);
  let payerName: string | undefined;
  let traceId: string | undefined;
  let checkOrEftNumber: string | undefined;
  let currentExternalClaimId: string | undefined;
  let currentBilledCents = 0;
  let currentPaidCents = 0;
  let currentPatientRespCents: number | undefined;
  let currentAdjustments: Adjustment[] = [];
  let currentHadServiceLine = false;
  const lines: Normalized835Line[] = [];

  function flushClaimLevelLine() {
    if (!currentExternalClaimId) return;
    if (currentHadServiceLine) return;
    const carcCodes = currentAdjustments.map(
      (adj) => `${adj.group}-${adj.code}`,
    );
    const adjustmentCents = currentAdjustments.reduce(
      (sum, adj) => sum + adj.amountCents,
      0,
    );
    lines.push({
      externalClaimId: currentExternalClaimId,
      billedCents: currentBilledCents,
      paidCents: currentPaidCents,
      adjustmentCents: adjustmentCents || undefined,
      patientResponsibilityCents: currentPatientRespCents,
      carcCodes,
      rarcCodes: [],
      status: statusFromAmounts({
        billedCents: currentBilledCents,
        paidCents: currentPaidCents,
        patientResponsibilityCents: currentPatientRespCents,
        carcCodes,
      }),
    });
    const line = lines[lines.length - 1];
    line.denialCategory = denialCategoryFromCodes(carcCodes, line.status);
  }

  for (const segment of segments) {
    const parts = segment.split("*");
    const tag = parts[0];
    if (tag === "N1" && parts[1] === "PR" && parts[2]) {
      payerName = parts[2].trim();
      continue;
    }
    if (tag === "TRN" && parts[2]) {
      traceId = parts[2].trim();
      continue;
    }
    if (tag === "BPR" && parts[16]) {
      checkOrEftNumber = parts[16].trim();
      continue;
    }
    if (tag === "CLP") {
      flushClaimLevelLine();
      currentExternalClaimId = parts[1]?.trim();
      currentBilledCents = toCents(parts[3]) ?? 0;
      currentPaidCents = toCents(parts[4]) ?? 0;
      currentPatientRespCents = toCents(parts[5]);
      currentAdjustments = [];
      currentHadServiceLine = false;
      continue;
    }
    if (tag === "CAS" && currentExternalClaimId) {
      const group = parts[1] ?? "CO";
      for (let index = 2; index < parts.length; index += 3) {
        const code = parts[index];
        const amountCents = toCents(parts[index + 1]);
        if (code && amountCents !== undefined) {
          currentAdjustments.push({ group, code, amountCents });
        }
      }
      continue;
    }
    if (tag === "SVC" && currentExternalClaimId) {
      currentHadServiceLine = true;
      const [qualifier, cpt] = (parts[1] ?? "").split(":");
      const billedCents = toCents(parts[2]) ?? currentBilledCents;
      const paidCents = toCents(parts[3]) ?? 0;
      const allowedCents = toCents(parts[4]);
      const carcCodes = currentAdjustments.map(
        (adj) => `${adj.group}-${adj.code}`,
      );
      const status = statusFromAmounts({
        billedCents,
        allowedCents,
        paidCents,
        patientResponsibilityCents: currentPatientRespCents,
        carcCodes,
      });
      lines.push({
        externalClaimId: currentExternalClaimId,
        cpt: qualifier === "HC" ? cpt : undefined,
        billedCents,
        allowedCents,
        paidCents,
        adjustmentCents: currentAdjustments.reduce(
          (sum, adj) => sum + adj.amountCents,
          0,
        ),
        patientResponsibilityCents: currentPatientRespCents,
        carcCodes,
        rarcCodes: [],
        status,
        denialCategory: denialCategoryFromCodes(carcCodes, status),
      });
      currentAdjustments = [];
    }
  }
  flushClaimLevelLine();

  const totalPaidCents = lines.reduce((sum, line) => sum + line.paidCents, 0);
  return {
    payerName,
    traceId: traceId ?? `ERA-${hashX12Payload(raw835).slice(0, 12)}`,
    checkOrEftNumber,
    receivedAt,
    totalPaidCents,
    lines,
    rawPayloadHash: hashX12Payload(raw835),
    payloadPreview: JSON.stringify({
      payerName,
      traceId,
      lineCount: lines.length,
      totalPaidCents,
      statuses: Array.from(new Set(lines.map((line) => line.status))),
    }),
    source: "raw_x12",
  };
}

export function parse835Report(input: string | unknown): Normalized835Report {
  const receivedAt = Date.now();
  if (typeof input === "string") return parseRaw835(input, receivedAt);

  if (isRecord(input)) {
    const rawLines = Array.isArray(input.lines) ? input.lines : [];
    const lines = rawLines
      .map(normalizeMockLine)
      .filter((line): line is Normalized835Line => line !== null);
    const rawX12 = asString(input.rawX12);
    const totalPaidCents =
      asNumber(input.totalPaidCents) ??
      lines.reduce((sum, line) => sum + line.paidCents, 0);
    return {
      payerName: asString(input.payerName),
      traceId:
        asString(input.eraTraceId) ??
        asString(input.traceId) ??
        `ERA-${hashX12Payload(JSON.stringify(input)).slice(0, 12)}`,
      checkOrEftNumber: asString(input.checkOrEftNumber),
      receivedAt,
      totalPaidCents,
      lines,
      rawPayloadHash: rawX12
        ? hashX12Payload(rawX12)
        : hashX12Payload(JSON.stringify(input)),
      payloadPreview: JSON.stringify({
        payerName: asString(input.payerName),
        traceId: asString(input.eraTraceId) ?? asString(input.traceId),
        lineCount: lines.length,
        totalPaidCents,
        statuses: Array.from(new Set(lines.map((line) => line.status))),
      }),
      source: asString(input.batchId) ? "mock_json" : "vendor_json",
    };
  }

  return {
    traceId: `ERA-${hashX12Payload(String(input)).slice(0, 12)}`,
    receivedAt,
    totalPaidCents: 0,
    lines: [],
    payloadPreview: JSON.stringify({ inputType: typeof input }),
    source: "vendor_json",
  };
}
