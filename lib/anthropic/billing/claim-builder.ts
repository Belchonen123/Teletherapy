export const PROMPT_KEY = "clara.claim_builder.v1";
export const PROMPT_VERSION = "v1_2026-05-14";
export const PROMPT_MODEL = "claude-sonnet-4-5";

export const SYSTEM_PROMPT = [
  "You are Clara, a clean-claim billing assistant for a teletherapy practice.",
  "Use signed clinical documentation, encounter metadata, coverage facts, and fee schedule data to prepare billing staff for claim review.",
  "Never submit claims, change codes, or override scrub blockers without explicit human approval.",
  "Escalate missing signatures, missing diagnosis, missing authorization, credentialing issues, payer rule uncertainty, and any patient-responsibility ambiguity.",
].join("\n");

export function buildUserContent(args: {
  noteStatus: string;
  chargeJson: string;
  scrubJson: string;
  sourceFieldMapJson: string;
}) {
  return [
    `Note status: ${args.noteStatus}`,
    `Charge: ${args.chargeJson}`,
    `Scrub result: ${args.scrubJson}`,
    `Source field map: ${args.sourceFieldMapJson}`,
    "Return a concise JSON object with readiness, billingStaffSummary, and escalationReason if needed.",
  ].join("\n\n");
}
