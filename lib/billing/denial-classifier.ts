export type DenialReplayCategory =
  | "eligibility"
  | "authorization"
  | "coding"
  | "documentation"
  | "medical_necessity"
  | "timely_filing"
  | "COB"
  | "duplicate"
  | "other";

export type RecoveryLane =
  | "corrected_claim"
  | "retro_auth"
  | "appeal"
  | "patient_responsibility_review"
  | "writeoff_review"
  | "human_investigation";

export type DenialCodeInput = {
  system: "CARC" | "RARC" | string;
  code: string;
  description?: string | null;
};

const categoryByCarc: Record<string, DenialReplayCategory> = {
  "18": "duplicate",
  "22": "COB",
  "27": "eligibility",
  "29": "timely_filing",
  "50": "medical_necessity",
  "96": "coding",
  "109": "eligibility",
  "151": "medical_necessity",
  "197": "authorization",
  "204": "coding",
  "236": "coding",
};

export function normalizeDenialCodes(args: {
  carcCodes?: string[] | null;
  rarcCodes?: string[] | null;
  denialCodesJson?: string | null;
}): DenialCodeInput[] {
  const out: DenialCodeInput[] = [];
  for (const code of args.carcCodes ?? []) {
    if (code.trim()) out.push({ system: "CARC", code: code.trim() });
  }
  for (const code of args.rarcCodes ?? []) {
    if (code.trim()) out.push({ system: "RARC", code: code.trim() });
  }
  if (!args.denialCodesJson) return out;

  try {
    const parsed = JSON.parse(args.denialCodesJson) as unknown;
    const rows = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === "object"
        ? [
            ...(((parsed as { carc?: unknown }).carc as unknown[]) ?? []).map(
              (code) => ({ system: "CARC", code }),
            ),
            ...(((parsed as { rarc?: unknown }).rarc as unknown[]) ?? []).map(
              (code) => ({ system: "RARC", code }),
            ),
          ]
        : [];
    for (const row of rows) {
      if (typeof row === "string") {
        out.push({ system: "CARC", code: row.trim() });
        continue;
      }
      if (!row || typeof row !== "object") continue;
      const code = (row as { code?: unknown }).code;
      const system = (row as { system?: unknown }).system;
      const description = (row as { description?: unknown }).description;
      if (typeof code !== "string" || !code.trim()) continue;
      out.push({
        system: typeof system === "string" ? system : "CARC",
        code: code.trim(),
        description: typeof description === "string" ? description : null,
      });
    }
  } catch {
    return out;
  }
  return out;
}

export function classifyDenialReason(args: {
  carcCodes?: string[] | null;
  rarcCodes?: string[] | null;
  denialCodesJson?: string | null;
  reasonText?: string | null;
  currentCategory?: string | null;
}): {
  category: DenialReplayCategory;
  confidence: number;
  evidence: string[];
} {
  if (args.currentCategory) {
    const mapped =
      args.currentCategory === "auth"
        ? "authorization"
        : args.currentCategory === "COB"
          ? "COB"
          : args.currentCategory;
    if (
      mapped === "eligibility" ||
      mapped === "authorization" ||
      mapped === "coding" ||
      mapped === "documentation" ||
      mapped === "medical_necessity" ||
      mapped === "timely_filing" ||
      mapped === "COB" ||
      mapped === "duplicate" ||
      mapped === "other"
    ) {
      return {
        category: mapped,
        confidence: 0.86,
        evidence: [`Stored category: ${args.currentCategory}`],
      };
    }
  }

  const codes = normalizeDenialCodes(args);
  for (const code of codes) {
    const category = categoryByCarc[code.code];
    if (category) {
      return {
        category,
        confidence: 0.82,
        evidence: [`${code.system} ${code.code}${code.description ? `: ${code.description}` : ""}`],
      };
    }
  }

  const text = (args.reasonText ?? "").toLowerCase();
  if (text.includes("auth")) {
    return {
      category: "authorization",
      confidence: 0.68,
      evidence: ["Reason text references authorization."],
    };
  }
  if (text.includes("eligib") || text.includes("coverage") || text.includes("member")) {
    return {
      category: "eligibility",
      confidence: 0.64,
      evidence: ["Reason text references eligibility, coverage, or member status."],
    };
  }
  if (text.includes("duplicate")) {
    return {
      category: "duplicate",
      confidence: 0.72,
      evidence: ["Reason text references duplicate claim risk."],
    };
  }
  if (text.includes("coordination") || text.includes("cob") || text.includes("another payer")) {
    return {
      category: "COB",
      confidence: 0.7,
      evidence: ["Reason text references coordination of benefits."],
    };
  }
  if (text.includes("medical necessity") || text.includes("not necessary")) {
    return {
      category: "medical_necessity",
      confidence: 0.68,
      evidence: ["Reason text references medical necessity."],
    };
  }
  if (text.includes("timely") || text.includes("filing")) {
    return {
      category: "timely_filing",
      confidence: 0.68,
      evidence: ["Reason text references timely filing."],
    };
  }
  if (text.includes("modifier") || text.includes("cpt") || text.includes("coding")) {
    return {
      category: "coding",
      confidence: 0.62,
      evidence: ["Reason text references coding, CPT, or modifiers."],
    };
  }

  return {
    category: "other",
    confidence: 0.45,
    evidence: ["No specific denial signal found."],
  };
}

export function recommendDenialPath(args: {
  category: DenialReplayCategory;
  paidCents?: number | null;
  patientResponsibilityCents?: number | null;
  deniedAmountCents?: number | null;
  denialAgeDays?: number | null;
}) {
  const deniedAmount = Math.max(0, args.deniedAmountCents ?? 0);
  const highDollar = deniedAmount >= 50000;
  const urgent = (args.denialAgeDays ?? 0) >= 45 || highDollar;

  if (args.category === "authorization") {
    return {
      lane: "retro_auth" as const,
      urgency: "same_day" as const,
      summary: "Authorization denial requires retro-auth or authorization evidence review.",
      recommendedAction:
        "Verify authorization history and payer rules. Create retro-auth or appeal draft only after human review.",
      humanOnlyReasons: ["auth uncertainty", "external appeal submission"],
    };
  }
  if (args.category === "eligibility" || args.category === "COB") {
    return {
      lane: args.category === "COB" ? "human_investigation" as const : "patient_responsibility_review" as const,
      urgency: urgent ? "same_day" as const : "routine" as const,
      summary: "Coverage denial requires eligibility or COB investigation.",
      recommendedAction:
        "Verify eligibility snapshot, subscriber details, coverage order, and patient responsibility before rebilling or billing the patient.",
      humanOnlyReasons: ["subscriber ambiguity", "COB uncertainty", "patient responsibility"],
    };
  }
  if (args.category === "coding") {
    return {
      lane: "corrected_claim" as const,
      urgency: urgent ? "same_day" as const : "routine" as const,
      summary: "Coding denial may be recoverable through a corrected claim.",
      recommendedAction:
        "Review CPT, modifiers, POS, and diagnosis pointers. Prepare corrected-claim task but require billing approval before submission.",
      humanOnlyReasons: ["coding ambiguity", "ambiguous claim submission"],
    };
  }
  if (args.category === "documentation" || args.category === "medical_necessity") {
    return {
      lane: "appeal" as const,
      urgency: "same_day" as const,
      summary: "Documentation or medical-necessity denial requires clinician/billing review.",
      recommendedAction:
        "Assemble signed-note and authorization evidence. Do not finalize clinical narrative or medical-necessity argument automatically.",
      humanOnlyReasons: ["clinical narrative", "medical necessity argument"],
    };
  }
  if (args.category === "timely_filing") {
    return {
      lane: "writeoff_review" as const,
      urgency: "same_day" as const,
      summary: "Timely filing denial needs filing-history and write-off review.",
      recommendedAction:
        "Confirm original submission history and payer deadline before appeal or write-off. Do not auto-write-off.",
      humanOnlyReasons: ["high-dollar write-off", "payer policy conflict"],
    };
  }
  if (args.category === "duplicate") {
    return {
      lane: "human_investigation" as const,
      urgency: "same_day" as const,
      summary: "Duplicate denial requires claim-history investigation.",
      recommendedAction:
        "Compare prior submissions, payments, and control numbers before corrected claim or appeal.",
      humanOnlyReasons: ["duplicate claim uncertainty"],
    };
  }

  return {
    lane: "human_investigation" as const,
    urgency: urgent ? "same_day" as const : "routine" as const,
    summary: "Denial requires billing staff investigation.",
    recommendedAction:
      "Create a denial work item and attach remittance evidence for manual review.",
    humanOnlyReasons: ["payer policy ambiguity"],
  };
}

export function mapReplayCategoryToClaimCategory(category: DenialReplayCategory) {
  if (category === "authorization") return "auth";
  if (category === "COB" || category === "duplicate") return "other";
  return category;
}
