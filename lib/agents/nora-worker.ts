import type { Id } from "../../convex/_generated/dataModel";

export type NoraMatchInput = {
  therapistId: Id<"therapists">;
  displayName: string;
  specialties?: string[];
  languages?: string[];
  acceptedInsurance?: string[];
  acceptingNewPatients?: boolean;
};

export type NoraPreferences = {
  specialty?: string;
  language?: string;
  insurance?: string;
};

export function scoreTherapistMatch(
  therapist: NoraMatchInput,
  preferences: NoraPreferences,
) {
  let score = therapist.acceptingNewPatients === false ? 20 : 55;
  const reasons: string[] = [];

  if (
    preferences.specialty &&
    therapist.specialties?.some((s) =>
      s.toLowerCase().includes(preferences.specialty!.toLowerCase()),
    )
  ) {
    score += 20;
    reasons.push(`specialty match: ${preferences.specialty}`);
  }

  if (
    preferences.language &&
    therapist.languages?.some((s) =>
      s.toLowerCase().includes(preferences.language!.toLowerCase()),
    )
  ) {
    score += 15;
    reasons.push(`language match: ${preferences.language}`);
  }

  if (
    preferences.insurance &&
    therapist.acceptedInsurance?.some((s) =>
      s.toLowerCase().includes(preferences.insurance!.toLowerCase()),
    )
  ) {
    score += 10;
    reasons.push(`insurance match: ${preferences.insurance}`);
  }

  if (therapist.acceptingNewPatients === false) {
    reasons.push("not marked as accepting new patients");
  }

  return {
    therapistId: therapist.therapistId,
    score: Math.max(0, Math.min(100, score)),
    explanation:
      reasons.length > 0
        ? reasons.join("; ")
        : "General availability and profile fit.",
  };
}

export function sandboxRoomUrl(sessionId: Id<"sessions">) {
  return `https://teletherapy.local/sandbox-room/${String(sessionId)}`;
}
