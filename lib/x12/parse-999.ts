import { hashX12Payload } from "./hash-payload";

export type NormalizedAcknowledgmentStatus =
  | "accepted"
  | "rejected"
  | "pending"
  | "unknown";

export type Normalized999Acknowledgment = {
  ackType: "999";
  status: NormalizedAcknowledgmentStatus;
  batchControlNumber?: string;
  clearinghouseTraceId?: string;
  rejectionCategory?: string;
  rejectionReason?: string;
  rawPayloadHash?: string;
  payloadPreview?: string;
  source: "raw_x12" | "mock_json" | "vendor_json";
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function asString(value: unknown) {
  return typeof value === "string" ? value : undefined;
}

function safePreview(value: unknown) {
  if (!isRecord(value)) return undefined;
  return JSON.stringify({
    batchId: asString(value.batchId),
    status: asString(value.status) ?? asString(value.fileStatus),
    externalTransactionId: asString(value.externalTransactionId),
    rejectionCategory: asString(value.rejectionCategory),
    rejectionReason: asString(value.rejectionReason),
  }).slice(0, 1000);
}

function normalizeStatus(value?: string): NormalizedAcknowledgmentStatus {
  const normalized = value?.trim().toLowerCase();
  if (
    normalized === "accepted" ||
    normalized === "accept" ||
    normalized === "a" ||
    normalized === "success"
  ) {
    return "accepted";
  }
  if (
    normalized === "rejected" ||
    normalized === "reject" ||
    normalized === "r" ||
    normalized === "failed" ||
    normalized === "failure"
  ) {
    return "rejected";
  }
  if (normalized === "pending" || normalized === "p") return "pending";
  return "unknown";
}

function parseRaw999(payload: string): Normalized999Acknowledgment {
  const segments = payload
    .split("~")
    .map((segment) => segment.trim())
    .filter(Boolean);
  const ak1 = segments.find((segment) => segment.startsWith("AK1*"));
  const ak9 = segments.find((segment) => segment.startsWith("AK9*"));
  const ik3 = segments.find((segment) => segment.startsWith("IK3*"));
  const ik4 = segments.find((segment) => segment.startsWith("IK4*"));
  const controlNumber = ak1?.split("*")[2];
  const ak9Code = ak9?.split("*")[1];
  const status = normalizeStatus(ak9Code);
  const rejectionReason =
    status === "rejected"
      ? [ik3, ik4, ak9]
          .filter((segment): segment is string => Boolean(segment))
          .join(" | ")
          .slice(0, 500) || "999 rejected the file."
      : undefined;

  return {
    ackType: "999",
    status,
    batchControlNumber: controlNumber,
    rejectionCategory: status === "rejected" ? "file_syntax" : undefined,
    rejectionReason,
    rawPayloadHash: hashX12Payload(payload),
    payloadPreview: JSON.stringify({
      segments: segments
        .map((segment) => segment.split("*")[0])
        .filter(Boolean)
        .slice(0, 20),
      status,
      batchControlNumber: controlNumber,
    }),
    source: "raw_x12",
  };
}

export function parse999Acknowledgment(
  input: string | unknown,
): Normalized999Acknowledgment {
  if (typeof input === "string") {
    return parseRaw999(input);
  }

  if (isRecord(input)) {
    const summary = isRecord(input.parsedJsonSummary)
      ? input.parsedJsonSummary
      : undefined;
    const directStatus = normalizeStatus(asString(input.status));
    const summaryStatus = normalizeStatus(asString(summary?.fileStatus));
    const status =
      directStatus !== "unknown"
        ? directStatus
        : summaryStatus !== "unknown"
          ? summaryStatus
          : normalizeStatus(asString(summary?.status));
    const rawX12 = asString(input.rawX12);
    return {
      ackType: "999",
      status,
      batchControlNumber:
        asString(summary?.batchControlNumber) ??
        asString(input.batchControlNumber),
      clearinghouseTraceId: asString(input.externalTransactionId),
      rejectionCategory: asString(input.rejectionCategory),
      rejectionReason: asString(input.rejectionReason),
      rawPayloadHash: rawX12
        ? hashX12Payload(rawX12)
        : hashX12Payload(JSON.stringify(input)),
      payloadPreview: safePreview(input),
      source: asString(input.batchId) ? "mock_json" : "vendor_json",
    };
  }

  return {
    ackType: "999",
    status: "unknown",
    rejectionReason: "Unsupported 999 acknowledgment input.",
    payloadPreview: JSON.stringify({ inputType: typeof input }),
    source: "vendor_json",
  };
}
