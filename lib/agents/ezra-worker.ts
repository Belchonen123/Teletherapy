export type EzraEligibilityStatus =
  | "eligible"
  | "ineligible"
  | "prior_auth_required"
  | "secondary_only"
  | "error";

export type EzraReasonCode =
  | "member_id_not_found"
  | "plan_terminated"
  | "requires_prior_auth"
  | "secondary_only"
  | "missing_insurance"
  | "clearinghouse_error";

export type EzraCoverageDisposition = {
  outcome: "clear" | "blocked" | "needs_authorization" | "needs_review";
  urgency: "routine" | "same_day" | "urgent";
  summary: string;
  recommendedAction: string;
  shouldEscalate: boolean;
};

export function coverageDisposition(args: {
  status: EzraEligibilityStatus;
  reasonCode?: EzraReasonCode;
  reasonText?: string;
}): EzraCoverageDisposition {
  if (args.status === "eligible") {
    return {
      outcome: "clear",
      urgency: "routine",
      summary: "Eligibility returned active coverage",
      recommendedAction: "Proceed with scheduling and normal billing checks.",
      shouldEscalate: false,
    };
  }

  if (args.status === "prior_auth_required") {
    return {
      outcome: "needs_authorization",
      urgency: "same_day",
      summary: "Eligibility indicates prior authorization is required",
      recommendedAction:
        "Create or update the authorization record before billing covered services.",
      shouldEscalate: true,
    };
  }

  if (args.status === "secondary_only") {
    return {
      outcome: "needs_review",
      urgency: "same_day",
      summary: "Eligibility returned secondary-only coverage",
      recommendedAction:
        "Confirm coordination of benefits and collect primary coverage before billing.",
      shouldEscalate: true,
    };
  }

  if (args.status === "error") {
    return {
      outcome: "needs_review",
      urgency: "same_day",
      summary: "Eligibility check returned a clearinghouse error",
      recommendedAction:
        "Retry or manually verify eligibility before allowing the encounter to proceed on insurance.",
      shouldEscalate: true,
    };
  }

  return {
    outcome: "blocked",
    urgency: "same_day",
    summary: args.reasonText
      ? `Eligibility returned ineligible: ${args.reasonText}`
      : "Eligibility returned ineligible coverage",
    recommendedAction:
      args.reasonCode === "plan_terminated"
        ? "Ask patient for updated insurance or self-pay option before billing."
        : "Verify payer, member ID, DOB, and patient name before retrying.",
    shouldEscalate: true,
  };
}

export function authorizationRisk(args: {
  statusColor: "green" | "yellow" | "red";
  unitsRemaining?: number | null;
  expiringSoon?: boolean;
}) {
  if (args.statusColor === "red") {
    return {
      urgency: "same_day" as const,
      summary: "Authorization coverage is blocking care or billing",
      recommendedAction:
        args.unitsRemaining === 0
          ? "Start re-authorization or hold additional insurance billing until units are available."
          : "Create or update the authorization record before the next covered visit.",
    };
  }

  if (args.statusColor === "yellow" || args.expiringSoon) {
    return {
      urgency: "routine" as const,
      summary: "Authorization is approaching expiration or low-unit threshold",
      recommendedAction:
        "Review remaining units and start re-authorization before the current approval runs out.",
    };
  }

  return {
    urgency: "routine" as const,
    summary: "Authorization coverage is active",
    recommendedAction: "No authorization action needed.",
  };
}
