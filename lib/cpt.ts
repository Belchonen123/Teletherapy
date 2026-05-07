export type Modality = "telehealth" | "in_person";
export type VisitType = "initial" | "individual" | "family" | "group";
export type PosCode = "02" | "10";

export type CptSuggestion = {
  cpt: string;
  label: string;
  reasoning: string;
  modifier95: boolean;
  pos: PosCode | null;
  addOns: {
    code: string;
    label: string;
    selectedByDefault: boolean;
    rationale: string;
  }[];
  denialRiskFlags: string[];
};

function suggestPos(
  modality: Modality,
  patientAtHome: boolean | null,
): PosCode | null {
  if (modality !== "telehealth") return null;
  // POS 10: Telehealth provided in patient's home
  // POS 02: Telehealth provided other than patient's home
  if (patientAtHome === true) return "10";
  if (patientAtHome === false) return "02";
  return "10";
}

function denialFlags(args: {
  cpt: string;
  modality: Modality;
  pos: PosCode | null;
  modifier95: boolean;
}): string[] {
  const flags: string[] = [];
  // Heuristic flags: these are NOT rules; just prompts to double-check.
  if (args.modality === "telehealth") {
    if (!args.modifier95)
      flags.push("Telehealth visit: modifier 95 usually required");
    if (!args.pos)
      flags.push("Telehealth visit: POS usually required (02 or 10)");
  } else {
    if (args.modifier95) flags.push("In-person visit: remove modifier 95");
    if (args.pos) flags.push("In-person visit: POS should not be 02/10");
  }

  // Common boundary mistakes:
  if (args.cpt === "90837")
    flags.push(
      "90837 requires sufficient time; confirm duration threshold was met",
    );
  if (args.cpt === "90834")
    flags.push(
      "90834 duration boundary: ensure >=38 minutes of psychotherapy time",
    );

  return flags;
}

export function suggestCpt(args: {
  visitType: VisitType;
  minutes: number;
  modality: Modality;
  participantCount: number; // includes patient; family may include others
  patientAtHome: boolean | null;
  medicaidState: string | null;
  interactiveComplexity: boolean;
  prolongedService: boolean;
}): CptSuggestion {
  const minutes = Math.max(0, Math.floor(args.minutes));
  const participantCount = Math.max(1, Math.floor(args.participantCount));

  // State-specific Medicaid rules vary. We keep a hook here but do not encode state rules until configured.
  // For now, we apply national norms and surface a reminder.
  const medicaidHint = args.medicaidState
    ? `State Medicaid: ${args.medicaidState}`
    : "State Medicaid rules not configured";

  let cpt = "90834";
  let label = "Psychotherapy, 45 minutes";
  let reasoning = "";

  if (args.visitType === "initial") {
    cpt = "90791";
    label = "Psychiatric diagnostic evaluation";
    reasoning = "Visit type is diagnostic intake.";
  } else if (args.visitType === "family") {
    // Prompt says 90847 for family therapy with patient.
    cpt = "90847";
    label = "Family psychotherapy (with patient present)";
    reasoning = "Visit type is family therapy (patient present).";
  } else if (args.visitType === "group") {
    cpt = "90853";
    label = "Group psychotherapy";
    reasoning = "Visit type is group therapy.";
  } else {
    // Individual psychotherapy time thresholds.
    // Per prompt: 38 minutes => 90834, 53 minutes => 90837.
    if (minutes >= 53) {
      cpt = "90837";
      label = "Psychotherapy, 60 minutes";
      reasoning = `Psychotherapy time ${minutes} minutes meets 90837 threshold (>=53).`;
    } else if (minutes >= 38) {
      cpt = "90834";
      label = "Psychotherapy, 45 minutes";
      reasoning = `Psychotherapy time ${minutes} minutes meets 90834 threshold (>=38).`;
    } else {
      cpt = "90832";
      label = "Psychotherapy, 30 minutes";
      reasoning = `Psychotherapy time ${minutes} minutes below 90834 threshold; suggest 90832.`;
    }
  }

  const modifier95 = args.modality === "telehealth";
  const pos = suggestPos(args.modality, args.patientAtHome);

  const addOns: CptSuggestion["addOns"] = [];
  addOns.push({
    code: "90785",
    label: "Interactive complexity (add-on)",
    selectedByDefault: args.interactiveComplexity,
    rationale:
      "Use only when interactive complexity criteria are met and documented.",
  });
  addOns.push({
    code: "99354",
    label: "Prolonged service (add-on)",
    selectedByDefault: args.prolongedService,
    rationale:
      "Prolonged services vary by payer; confirm Medicaid policy before using.",
  });

  const denialRiskFlags = [
    ...denialFlags({ cpt, modality: args.modality, pos, modifier95 }),
    medicaidHint,
  ];

  // Participant sanity note (helps catch family/group mismatch).
  if (args.visitType === "individual" && participantCount > 2) {
    denialRiskFlags.push(
      "Multiple participants detected; confirm individual vs family/group coding",
    );
  }

  return { cpt, label, reasoning, modifier95, pos, addOns, denialRiskFlags };
}
