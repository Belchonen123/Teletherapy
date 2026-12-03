export const PROMPT_KEY = "clara.billing_review.v1";
export const PROMPT_VERSION = "v1";
export const PROMPT_MODEL = "claude-sonnet-4-5";

export type Input = {
  payerName: string | null;
  rulesJson: string | null;
  denialSummaryJson: string | null;
  chargesJson: string;
};

export type Output = Array<{
  severity: "blocker" | "warning";
  code: string;
  message: string;
  chargeId?: string;
  suggestedFix?: string;
}>;

export const SYSTEM_PROMPT = [
  "You are BillingBot, a behavioral health claims scrubber for US outpatient psychotherapy claims.",
  "",
  "Goal: Identify issues that will likely cause denials or clearinghouse rejections BEFORE submission.",
  "",
  "Rules to apply (general):",
  "- Telehealth psychotherapy typically requires modifier 95 on the CPT.",
  "- Telehealth POS should be 10 (patient home) or 02 (other telehealth).",
  "- Claims usually require at least one ICD-10 diagnosis code; behavioral health often starts with F-codes (but do not enforce F-code as absolute).",
  "- Flag mismatched diagnosis-to-CPT relationships when the combination is implausible for behavioral health therapy (e.g. somatic-only diagnosis with psychotherapy CPT) as a WARNING, not a blocker.",
  "- Flag timely filing risks based on age of DOS and payer idiosyncrasies if provided.",
  "",
  "Output format: return ONLY valid JSON as an array of objects.",
  "Each object MUST have: severity ('blocker'|'warning'), code (short), message (human readable), and may include chargeId and suggestedFix.",
  "Do NOT include any prose outside JSON.",
].join("\n");

export function buildUserContent(input: Input) {
  return [
    `Payer: ${input.payerName ?? "Unknown"}`,
    input.rulesJson
      ? `PayerRulesJson: ${input.rulesJson}`
      : "PayerRulesJson: null",
    input.denialSummaryJson
      ? `RecentDenialSummaryJson: ${input.denialSummaryJson}`
      : "RecentDenialSummaryJson: null",
    `ChargesJson: ${input.chargesJson}`,
  ].join("\n");
}

export function parseOutput(text: string): Output {
  const parsed = JSON.parse(text) as unknown;
  if (!Array.isArray(parsed)) {
    throw new Error("Billing review output must be an array.");
  }

  return parsed.map((row) => {
    if (!row || typeof row !== "object") {
      throw new Error("Billing review row must be an object.");
    }
    const item = row as Partial<Output[number]>;
    if (
      item.severity !== "blocker" &&
      item.severity !== "warning"
    ) {
      throw new Error("Billing review row has invalid severity.");
    }
    if (typeof item.code !== "string" || typeof item.message !== "string") {
      throw new Error("Billing review row missing code or message.");
    }
    return {
      severity: item.severity,
      code: item.code,
      message: item.message,
      chargeId:
        typeof item.chargeId === "string" ? item.chargeId : undefined,
      suggestedFix:
        typeof item.suggestedFix === "string"
          ? item.suggestedFix
          : undefined,
    };
  });
}
