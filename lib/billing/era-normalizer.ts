import {
  parse835Report,
  type Normalized835Line,
  type Normalized835Report,
} from "../x12/parse-835";

export type { Normalized835Line, Normalized835Report };

export function normalize835Report(
  input: string | unknown,
): Normalized835Report {
  return parse835Report(input);
}

export function reportStatusFromLines(
  lines: Normalized835Line[],
): "received" | "parsed" | "posted" | "partially_posted" | "review" {
  if (!lines.length) return "review";
  if (
    lines.some((line) =>
      ["unmatched", "overpayment", "review", "cob"].includes(line.status),
    )
  ) {
    return "review";
  }
  if (lines.some((line) => line.status === "partial")) {
    return "partially_posted";
  }
  return "posted";
}

export function denialCategoryFromEraLine(
  line: Normalized835Line,
):
  | "eligibility"
  | "auth"
  | "coding"
  | "documentation"
  | "medical_necessity"
  | "timely_filing"
  | "other"
  | undefined {
  if (line.status !== "denied") return undefined;
  const text = [...line.carcCodes, ...line.rarcCodes].join(" ").toLowerCase();
  if (text.includes("197")) return "auth";
  if (text.includes("109") || text.includes("22")) return "eligibility";
  if (text.includes("29")) return "timely_filing";
  if (text.includes("50")) return "medical_necessity";
  if (text.includes("16") || text.includes("45") || text.includes("204")) {
    return "coding";
  }
  return "other";
}
