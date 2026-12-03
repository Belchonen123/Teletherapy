import type { Validate837PLocalResult } from "./types";

function splitSegments(payload: string) {
  return payload
    .split("~")
    .map((segment) => segment.trim())
    .filter(Boolean);
}

function hasSegment(segments: string[], tag: string) {
  return segments.some(
    (segment) => segment === tag || segment.startsWith(`${tag}*`),
  );
}

export function validate837PLocal(payload: string): Validate837PLocalResult {
  const segments = splitSegments(payload);
  const errors: string[] = [];
  const warnings: string[] = [];

  for (const tag of ["ISA", "GS", "ST", "BHT", "CLM"]) {
    if (!hasSegment(segments, tag)) errors.push(`${tag} segment is missing.`);
  }

  const serviceLineCount = segments.filter((segment) =>
    segment.startsWith("SV1*"),
  ).length;
  if (serviceLineCount === 0)
    errors.push("At least one SV1 service line is required.");

  const clm = segments.find((segment) => segment.startsWith("CLM*"));
  const clmParts = clm?.split("*") ?? [];
  if (!clmParts[1]) errors.push("CLM claim control number is missing.");
  if (!clmParts[2]) errors.push("CLM total charge amount is missing.");

  if (
    hasSegment(segments, "SE") ||
    hasSegment(segments, "GE") ||
    hasSegment(segments, "IEA")
  ) {
    for (const tag of ["SE", "GE", "IEA"]) {
      if (!hasSegment(segments, tag)) errors.push(`${tag} segment is missing.`);
    }
  }

  const isa = segments.find((segment) => segment.startsWith("ISA*"));
  const gs = segments.find((segment) => segment.startsWith("GS*"));
  const st = segments.find((segment) => segment.startsWith("ST*"));
  if (!isa?.split("*")[13])
    errors.push("ISA interchange control number is missing.");
  if (!gs?.split("*")[6]) errors.push("GS group control number is missing.");
  if (!st?.split("*")[2])
    errors.push("ST transaction control number is missing.");

  const claimsTestOnly =
    (process.env.CLAIMS_TEST_ONLY ?? "true").toLowerCase() !== "false";
  if (claimsTestOnly) {
    if (/\b\d{3}-\d{2}-\d{4}\b/.test(payload)) {
      errors.push(
        "Payload contains an SSN-like value while CLAIMS_TEST_ONLY=true.",
      );
    }
    if (!/TEST|DEMO|SYNTH/i.test(payload)) {
      warnings.push(
        "Payload does not include an obvious TEST/DEMO/SYNTH marker.",
      );
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    segmentCount: segments.length,
    serviceLineCount,
  };
}
