import type { DenialReplayCategory, RecoveryLane } from "./denial-classifier";

export type DenialEvidenceReference = {
  type:
    | "claim"
    | "remittance_line"
    | "eligibility"
    | "authorization"
    | "signed_note"
    | "claim_event"
    | "scrub_attempt"
    | "acknowledgment";
  id: string;
  label: string;
  status?: string | null;
};

export type DenialEvidencePacket = {
  claimId: string;
  remittanceLineId?: string | null;
  externalClaimId?: string | null;
  category: DenialReplayCategory;
  recoveryLane: RecoveryLane;
  carcCodes: string[];
  rarcCodes: string[];
  references: DenialEvidenceReference[];
  humanOnlyReasons: string[];
  summary: string;
};

export function buildDenialEvidencePacket(args: DenialEvidencePacket) {
  return {
    ...args,
    references: args.references.slice(0, 80),
    humanOnlyReasons: Array.from(new Set(args.humanOnlyReasons)),
  };
}

export function summarizeEvidencePacket(packet: DenialEvidencePacket) {
  const refs = packet.references.reduce<Record<string, number>>((acc, ref) => {
    acc[ref.type] = (acc[ref.type] ?? 0) + 1;
    return acc;
  }, {});
  return `${packet.category} denial, lane ${packet.recoveryLane}, refs ${Object.entries(refs)
    .map(([key, count]) => `${key}:${count}`)
    .join(", ")}`;
}
