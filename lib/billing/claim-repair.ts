import type { ScrubFinding } from "./claim-scrubber";

export type PayerRepairRules = {
  allowTelehealthModifierPosRepair?: boolean;
  telehealthModifier?: string;
  telehealthPlaceOfService?: string;
};

export type ClaimRepairAction =
  | {
      kind: "add_modifier";
      chargeId: string;
      modifier: string;
      reason: string;
    }
  | {
      kind: "set_place_of_service";
      chargeId: string;
      placeOfService: string;
      reason: string;
    }
  | {
      kind: "refresh_mock_eligibility";
      patientId: string;
      reason: string;
    };

export type ClaimRepairPlan = {
  actions: ClaimRepairAction[];
  unsafeReasons: string[];
};

function chargeIdForFinding(finding: ScrubFinding, fallbackChargeIds: string[]) {
  return finding.chargeId ?? fallbackChargeIds[0];
}

export function parsePayerRepairRules(rulesJson?: string | null): PayerRepairRules {
  if (!rulesJson) return {};
  try {
    const parsed = JSON.parse(rulesJson) as Record<string, unknown>;
    return {
      allowTelehealthModifierPosRepair:
        parsed.allowTelehealthModifierPosRepair === true ||
        parsed.allowStandardTelehealthRepair === true,
      telehealthModifier:
        typeof parsed.telehealthModifier === "string"
          ? parsed.telehealthModifier
          : typeof parsed.requiredTelehealthModifier === "string"
            ? parsed.requiredTelehealthModifier
            : undefined,
      telehealthPlaceOfService:
        typeof parsed.telehealthPlaceOfService === "string"
          ? parsed.telehealthPlaceOfService
          : typeof parsed.requiredTelehealthPlaceOfService === "string"
            ? parsed.requiredTelehealthPlaceOfService
            : undefined,
    };
  } catch {
    return {};
  }
}

export function buildClaimRepairPlan(args: {
  findings: ScrubFinding[];
  chargeIds: string[];
  patientId?: string;
  payerRules?: PayerRepairRules;
}): ClaimRepairPlan {
  const actions: ClaimRepairAction[] = [];
  const unsafeReasons: string[] = [];
  const rules = args.payerRules ?? {};
  const allowTelehealthRepair = rules.allowTelehealthModifierPosRepair === true;

  for (const finding of args.findings) {
    if (finding.severity !== "blocker") continue;

    if (finding.code === "STALE_ELIGIBILITY" && args.patientId) {
      actions.push({
        kind: "refresh_mock_eligibility",
        patientId: args.patientId,
        reason:
          "Latest synthetic/mock eligibility check is stale; refresh through the mock eligibility path.",
      });
      continue;
    }

    if (finding.code === "MISSING_MOD_95" && allowTelehealthRepair) {
      const chargeId = chargeIdForFinding(finding, args.chargeIds);
      if (chargeId) {
        actions.push({
          kind: "add_modifier",
          chargeId,
          modifier: rules.telehealthModifier ?? "95",
          reason:
            "Payer playbook explicitly permits telehealth modifier normalization.",
        });
        continue;
      }
    }

    if (finding.code === "BAD_POS_TELEHEALTH" && allowTelehealthRepair) {
      const chargeId = chargeIdForFinding(finding, args.chargeIds);
      if (chargeId) {
        actions.push({
          kind: "set_place_of_service",
          chargeId,
          placeOfService: rules.telehealthPlaceOfService ?? "10",
          reason:
            "Payer playbook explicitly permits telehealth place-of-service normalization.",
        });
        continue;
      }
    }

    unsafeReasons.push(`${finding.code}: ${finding.message}`);
  }

  return { actions, unsafeReasons };
}
