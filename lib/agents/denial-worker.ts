export type DenialCategory =
  | "eligibility"
  | "auth"
  | "coding"
  | "documentation"
  | "medical_necessity"
  | "timely_filing"
  | "other";

export type RecoveryPath =
  | "corrected_claim"
  | "appeal"
  | "authorization_follow_up"
  | "eligibility_update"
  | "documentation_review"
  | "write_off_review";

const categoryByCode: Record<string, DenialCategory> = {
  "16": "documentation",
  "18": "coding",
  "22": "eligibility",
  "27": "eligibility",
  "29": "timely_filing",
  "50": "medical_necessity",
  "96": "coding",
  "109": "auth",
  "151": "medical_necessity",
  "197": "auth",
  "204": "coding",
};

export function parseDenialCodes(denialCodesJson?: string | null) {
  if (!denialCodesJson) return [];
  try {
    const parsed = JSON.parse(denialCodesJson);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((row) => {
        if (!row || typeof row !== "object") return null;
        const code = (row as { code?: unknown }).code;
        const system = (row as { system?: unknown }).system;
        const description = (row as { description?: unknown }).description;
        return {
          code: typeof code === "string" ? code.trim() : "",
          system: typeof system === "string" ? system.trim() : "unknown",
          description:
            typeof description === "string" ? description.trim() : "",
        };
      })
      .filter((row): row is NonNullable<typeof row> => Boolean(row?.code));
  } catch {
    return [];
  }
}

export function classifyDenial(args: {
  category?: DenialCategory | null;
  reasonText?: string | null;
  denialCodesJson?: string | null;
}): {
  category: DenialCategory;
  confidence: number;
  evidence: string[];
} {
  if (args.category) {
    return {
      category: args.category,
      confidence: 0.86,
      evidence: [`Stored category: ${args.category}`],
    };
  }

  const codes = parseDenialCodes(args.denialCodesJson);
  const coded = codes.find((row) => categoryByCode[row.code]);
  if (coded) {
    return {
      category: categoryByCode[coded.code] ?? "other",
      confidence: 0.78,
      evidence: [`${coded.system} ${coded.code}: ${coded.description}`],
    };
  }

  const reason = (args.reasonText ?? "").toLowerCase();
  if (reason.includes("authorization") || reason.includes("auth")) {
    return {
      category: "auth",
      confidence: 0.68,
      evidence: ["Reason text references authorization."],
    };
  }
  if (reason.includes("medical necessity") || reason.includes("necessary")) {
    return {
      category: "medical_necessity",
      confidence: 0.68,
      evidence: ["Reason text references medical necessity."],
    };
  }
  if (reason.includes("timely") || reason.includes("filing")) {
    return {
      category: "timely_filing",
      confidence: 0.68,
      evidence: ["Reason text references timely filing."],
    };
  }
  if (reason.includes("eligible") || reason.includes("coverage")) {
    return {
      category: "eligibility",
      confidence: 0.64,
      evidence: ["Reason text references eligibility or coverage."],
    };
  }

  return {
    category: "other",
    confidence: 0.45,
    evidence: ["No specific denial category signal found."],
  };
}

export function recoveryRecommendation(args: {
  category: DenialCategory;
  denialAgeDays: number;
  outstandingCents: number;
}): {
  path: RecoveryPath;
  urgency: "routine" | "same_day" | "urgent";
  summary: string;
  recommendedAction: string;
  shouldEscalate: boolean;
} {
  if (args.category === "timely_filing") {
    return {
      path: "write_off_review",
      urgency: "same_day",
      summary: "Timely filing denial needs billing manager review",
      recommendedAction:
        "Confirm filing history and payer deadline before appeal, corrected claim, or write-off.",
      shouldEscalate: true,
    };
  }

  if (args.category === "auth") {
    return {
      path: "authorization_follow_up",
      urgency: "same_day",
      summary: "Authorization denial needs auth evidence review",
      recommendedAction:
        "Attach authorization approval or correct authorization number before appeal or corrected claim.",
      shouldEscalate: true,
    };
  }

  if (args.category === "coding") {
    return {
      path: "corrected_claim",
      urgency: args.outstandingCents >= 50000 ? "same_day" : "routine",
      summary: "Coding denial may be recoverable through corrected claim",
      recommendedAction:
        "Review CPT, modifiers, POS, diagnosis pointers, and resubmit corrected claim only after human approval.",
      shouldEscalate: args.outstandingCents >= 50000,
    };
  }

  if (args.category === "documentation" || args.category === "medical_necessity") {
    return {
      path: "documentation_review",
      urgency: "same_day",
      summary: "Clinical documentation evidence is needed before appeal",
      recommendedAction:
        "Assemble signed note, treatment-plan support, and payer policy evidence for clinician/billing review.",
      shouldEscalate: true,
    };
  }

  if (args.category === "eligibility") {
    return {
      path: "eligibility_update",
      urgency: "routine",
      summary: "Eligibility denial needs coverage verification",
      recommendedAction:
        "Verify coverage, coordination of benefits, and member demographics before retrying or appealing.",
      shouldEscalate: args.denialAgeDays >= 30,
    };
  }

  return {
    path: "appeal",
    urgency: args.denialAgeDays >= 45 ? "same_day" : "routine",
    summary: "Denial needs billing staff review",
    recommendedAction:
      "Create an appeal work item and attach payer denial metadata for manual review.",
    shouldEscalate: args.denialAgeDays >= 45 || args.outstandingCents >= 50000,
  };
}

export function proceduralLearningDraft(args: {
  payerName?: string | null;
  category: DenialCategory;
  recoveryPath: RecoveryPath;
}) {
  return {
    workflowKey: "denials.recovery",
    scopeKey: `${args.payerName ?? "unknown"}:${args.category}`,
    title: `Review ${args.category} denials for ${args.payerName ?? "unknown payer"}`,
    body: `When ${args.payerName ?? "this payer"} returns ${args.category} denials, start with ${args.recoveryPath.replaceAll("_", " ")} and capture the final outcome before changing billing rules.`,
  };
}
