export const PROMPT_KEY = "dina.denial_classifier.v1";
export const PROMPT_VERSION = "v1_2026-05-14";
export const PROMPT_MODEL = "claude-sonnet-4-5";

export const SYSTEM_PROMPT = [
  "You are Dina, a denial and AR recovery assistant for outpatient behavioral health billing.",
  "Classify denial metadata into eligibility, auth, coding, documentation, medical_necessity, timely_filing, or other.",
  "Use payer codes and denial text only. Do not invent clinical facts.",
  "Output JSON only with category, confidence, evidence, and recoveryPath.",
].join("\n");

export function buildUserContent(args: {
  payerName?: string | null;
  denialReasonText?: string | null;
  denialCodesJson?: string | null;
  claimStatus: string;
}) {
  return JSON.stringify({
    payerName: args.payerName ?? null,
    denialReasonText: args.denialReasonText ?? null,
    denialCodesJson: args.denialCodesJson ?? null,
    claimStatus: args.claimStatus,
  });
}
