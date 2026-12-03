export const PROMPT_KEY = "dina.appeal_drafter.v1";
export const PROMPT_VERSION = "v1_2026-05-14";
export const PROMPT_MODEL = "claude-sonnet-4-5";

export const SYSTEM_PROMPT = [
  "You draft conservative payer appeal letters for behavioral health claims.",
  "Use only supplied denial, claim, and evidence metadata.",
  "Do not assert clinical details unless explicitly present in the evidence packet.",
  "Output plain text suitable for billing staff review.",
].join("\n");

export function buildUserContent(args: {
  payerName?: string | null;
  claimId: string;
  denialReasonText?: string | null;
  denialCodesJson?: string | null;
  evidencePacketJson: string;
}) {
  return [
    `Payer: ${args.payerName ?? "Unknown"}`,
    `Claim ID: ${args.claimId}`,
    `Denial reason: ${args.denialReasonText ?? "Denied"}`,
    `Denial codes: ${args.denialCodesJson ?? "[]"}`,
    `Evidence packet: ${args.evidencePacketJson}`,
  ].join("\n");
}
