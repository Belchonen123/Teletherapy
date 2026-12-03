import {
  createBatchControlNumber,
  createClaimControlNumber,
  normalizeX12ControlNumber,
} from "./control-numbers";
import { hashX12Payload } from "./hash-payload";
import type {
  Build837PTestPayloadInput,
  Build837PTestPayloadResult,
} from "./types";

function pad(n: number, len: number) {
  return String(n).padStart(len, "0");
}

function nowYYMMDD() {
  const d = new Date();
  return `${String(d.getFullYear()).slice(-2)}${pad(d.getMonth() + 1, 2)}${pad(d.getDate(), 2)}`;
}

function nowHHMM() {
  const d = new Date();
  return `${pad(d.getHours(), 2)}${pad(d.getMinutes(), 2)}`;
}

function formatMoney(cents?: number | null) {
  return ((cents ?? 0) / 100).toFixed(2);
}

function formatDos(ms: number) {
  const dos = new Date(ms);
  return `${dos.getUTCFullYear()}${pad(dos.getUTCMonth() + 1, 2)}${pad(dos.getUTCDate(), 2)}`;
}

function safePreview(input: Build837PTestPayloadInput, payloadHash: string) {
  return JSON.stringify({
    kind: "837P_TEST_PAYLOAD",
    hash: payloadHash,
    claimFrequencyCode: input.claimFrequencyCode ?? "1",
    serviceLineCount: input.serviceLines.length,
    cpts: input.serviceLines.map((line) => line.cpt).slice(0, 20),
    syntheticOnly: true,
  });
}

// Test-grade builder. External validation required before real clearinghouse use.
export function build837PTestPayload(
  input: Build837PTestPayloadInput,
): Build837PTestPayloadResult {
  const warnings: string[] = [];
  const el = "*";
  const seg = "~";
  const sub = ":";
  const claimFrequencyCode = input.claimFrequencyCode ?? "1";
  const claimControlNumber = normalizeX12ControlNumber(
    input.claimControlNumber ?? createClaimControlNumber(),
    9,
  );
  const groupControlNumber = normalizeX12ControlNumber(
    input.batchControlNumber ?? createBatchControlNumber(),
    9,
  );
  const transactionControlNumber = normalizeX12ControlNumber(
    claimControlNumber,
    4,
  );
  const batchControlNumber =
    typeof input.batchControlNumber === "string" &&
    input.batchControlNumber.startsWith("BATCH-")
      ? input.batchControlNumber
      : `BATCH-${groupControlNumber}`;
  const date = nowYYMMDD();
  const time = nowHHMM();
  const totalChargeCents = input.serviceLines.reduce(
    (sum, line) => sum + Math.max(0, Math.round(line.chargeAmountCents ?? 0)),
    0,
  );

  if (claimFrequencyCode === "7" && !input.originalClaimControlNumber) {
    warnings.push(
      "Corrected claims should include originalClaimControlNumber.",
    );
  }
  if (input.serviceLines.length === 0) {
    warnings.push("No service lines were provided.");
  }
  if (totalChargeCents === 0) {
    warnings.push(
      "Total charge is zero; this is acceptable only for legacy mock flows.",
    );
  }

  const segments: string[] = [];
  segments.push(
    `ISA${el}00${el}${"".padEnd(10, " ")}${el}00${el}${"".padEnd(10, " ")}${el}ZZ${el}${"TELETHERAPYTEST".padEnd(15, " ")}${el}ZZ${el}${(input.receiverName ?? "CLEARINGHOUSETEST").padEnd(15, " ").slice(0, 15)}${el}${date}${el}${time}${el}^${el}00501${el}${claimControlNumber}${el}0${el}T${el}:${seg}`,
  );
  segments.push(
    `GS${el}HC${el}TELETHERAPYTEST${el}${input.receiverName ?? "CLEARINGHOUSETEST"}${el}20${date}${el}${time}${el}${groupControlNumber}${el}X${el}005010X222A1${seg}`,
  );
  segments.push(
    `ST${el}837${el}${transactionControlNumber}${el}005010X222A1${seg}`,
  );
  segments.push(
    `BHT${el}0019${el}00${el}${claimControlNumber}${el}20${date}${el}${time}${el}CH${seg}`,
  );
  segments.push(
    `CLM${el}${claimControlNumber}${el}${formatMoney(totalChargeCents)}${el}${el}${el}11:B:${claimFrequencyCode}${el}Y${el}A${el}Y${el}Y${seg}`,
  );
  if (input.originalClaimControlNumber) {
    segments.push(
      `REF${el}F8${el}${input.originalClaimControlNumber.slice(0, 50)}${seg}`,
    );
  }

  segments.push(
    `NM1${el}85${el}2${el}${input.billingProviderName ?? "EXAMPLE BEHAVIORAL CLINIC TEST"}${el}${el}${el}${el}${el}XX${el}${input.billingProviderNpi ?? "1234567893"}${seg}`,
  );
  segments.push(`N3${el}123 TEST ST${seg}`);
  segments.push(`N4${el}DEMO CITY${el}MI${el}48000${seg}`);

  input.serviceLines.forEach((line, index) => {
    const lx = index + 1;
    const modifiers = (line.modifiers ?? []).filter(Boolean);
    const procedure = ["HC", line.cpt, ...modifiers].join(sub);
    segments.push(`LX${el}${lx}${seg}`);
    segments.push(
      `SV1${el}${procedure}${el}${formatMoney(line.chargeAmountCents)}${el}UN${el}1${el}${line.placeOfService ?? ""}${el}${el}${el}${el}${seg}`,
    );
    segments.push(
      `DTP${el}472${el}D8${el}${formatDos(line.serviceDateUtcMs)}${seg}`,
    );
    if (line.authNumber) {
      segments.push(`REF${el}G1${el}${line.authNumber.slice(0, 50)}${seg}`);
    }
  });

  segments.push(
    `SE${el}${segments.length + 1}${el}${transactionControlNumber}${seg}`,
  );
  segments.push(`GE${el}1${el}${groupControlNumber}${seg}`);
  segments.push(`IEA${el}1${el}${claimControlNumber}${seg}`);

  const payload = segments.join("");
  const payloadHash = hashX12Payload(payload);
  return {
    payload,
    payloadHash,
    payloadPreview: safePreview(input, payloadHash),
    controlNumbers: {
      interchangeControlNumber: claimControlNumber,
      groupControlNumber,
      transactionControlNumber,
      claimControlNumber,
      batchControlNumber,
    },
    warnings,
  };
}
