import { ConvexError, v } from "convex/values";
import { makeFunctionReference } from "convex/server";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { createAgentEscalation } from "./agentEscalationHelpers";
import {
  agentCostOutcomeFromAction,
  insertAgentCost,
} from "./agentCostHelpers";
import {
  patientResponsibilitySummary,
  summarizeClaraScrub,
} from "../lib/agents/billing-worker";
import {
  buildClaimRepairPlan,
  parsePayerRepairRules,
  type ClaimRepairAction,
} from "../lib/billing/claim-repair";
import {
  scrubFailureReasons,
  type ScrubFinding,
} from "../lib/billing/claim-scrubber";
import {
  PROMPT_KEY,
  PROMPT_MODEL,
  PROMPT_VERSION,
} from "../lib/anthropic/billing/claim-builder";

// Clara still runs core billing mutations directly so claim/charge writes,
// claimEvents, and audit rows stay atomic in Convex. Shared runner alignment is
// enforced through the typed billing tools in lib/agents/tool-registry.ts and
// mirrored agentActions/agentCost rows here until the mutations become
// runner-native.
type AppRole = "patient" | "therapist" | "supervisor" | "admin";

const appRole = v.union(
  v.literal("patient"),
  v.literal("therapist"),
  v.literal("supervisor"),
  v.literal("admin"),
);

const createDraftChargeFromSessionRef = makeFunctionReference<
  "mutation",
  {
    actorClerkUserId: string;
    devRole?: AppRole;
    sessionId: Id<"sessions">;
  },
  { chargeId: Id<"charges"> }
>("claims:createDraftChargeFromSession");

type RunScrubResult = {
  runId: Id<"billingScrubRuns">;
  findings: ScrubFinding[];
};

const runScrubRef = makeFunctionReference<
  "mutation",
  {
    actorClerkUserId: string;
    devRole?: AppRole;
    chargeIds: Id<"charges">[];
    payerName?: string;
    payerCategory?: "medicaid" | "medicare" | "commercial" | "self_pay" | "unknown";
    allowAi?: boolean;
    allowSyntheticReplayStatuses?: boolean;
  },
  RunScrubResult
>("billingBot:runScrub");

function isStaff(role: AppRole) {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

function effectiveStaffRole(actorRole: AppRole, devRole?: AppRole) {
  return devRole && isStaff(devRole) ? devRole : actorRole;
}

async function getAppUser(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

async function requireStaffActor(
  ctx: QueryCtx | MutationCtx,
  clerkUserId: string,
  devRole?: AppRole,
) {
  const actor = await getAppUser(ctx, clerkUserId);
  if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
  const effectiveRole = effectiveStaffRole(actor.role as AppRole, devRole);
  if (!isStaff(effectiveRole)) throw new ConvexError("Not authorized.");
  return { actor, effectiveRole };
}

async function logAgentAction(
  ctx: MutationCtx,
  input: {
    actionType: string;
    toolSlug?: string;
    outcome: "ok" | "error" | "escalated" | "skipped";
    entityType?: string;
    entityId?: string;
    outputSummary?: string;
    errorMessage?: string;
    escalationId?: Id<"agentEscalations">;
  },
) {
  const now = Date.now();
  const actionId = await ctx.db.insert("agentActions", {
    workerSlug: "clara",
    workflowKey: "billing.clean_claim",
    promptKey: PROMPT_KEY,
    promptVersion: PROMPT_VERSION,
    model: PROMPT_MODEL,
    costCents: 0,
    ...input,
    createdAt: now,
  });
  await insertAgentCost(ctx, {
    workerSlug: "clara",
    workflowKey: "billing.clean_claim",
    entityType: input.entityType,
    entityId: input.entityId,
    model: PROMPT_MODEL,
    actionId,
    costCents: 0,
    outcome: agentCostOutcomeFromAction(input.outcome),
    createdAt: now,
  });
  return actionId;
}

async function createBillingEscalation(
  ctx: MutationCtx,
  args: {
    entityType: string;
    entityId: string;
    summary: string;
    evidence: Record<string, unknown>;
    recommendedAction: string;
    urgency?: "routine" | "same_day" | "urgent";
  },
) {
  const now = Date.now();
  return await ctx.db.insert("agentEscalations", {
    workerSlug: "clara",
    workflowKey: "billing.clean_claim",
    entityType: args.entityType,
    entityId: args.entityId,
    riskClass: "billing",
    urgency: args.urgency ?? "same_day",
    summary: args.summary.slice(0, 500),
    evidenceJson: JSON.stringify(args.evidence).slice(0, 12000),
    recommendedAction: args.recommendedAction.slice(0, 700),
    status: "open",
    assignedRole: "billing_staff",
    createdAt: now,
    updatedAt: now,
  });
}

function parseFindings(findings: unknown): ScrubFinding[] {
  if (!Array.isArray(findings)) return [];
  return findings
    .map((finding) => {
      if (!finding || typeof finding !== "object") return null;
      const row = finding as {
        severity?: unknown;
        code?: unknown;
        message?: unknown;
        chargeId?: unknown;
      };
      if (row.severity !== "blocker" && row.severity !== "warning") return null;
      if (typeof row.code !== "string" || typeof row.message !== "string") {
        return null;
      }
      const severity: "blocker" | "warning" = row.severity;
      return {
        severity,
        code: row.code,
        message: row.message,
        chargeId: typeof row.chargeId === "string" ? row.chargeId : undefined,
      };
    })
    .filter((finding): finding is NonNullable<typeof finding> => Boolean(finding));
}

async function auditEvent(
  ctx: MutationCtx,
  actorClerkUserId: string,
  action: string,
  resourceType: string,
  resourceId: string,
  metadata: Record<string, unknown>,
) {
  await ctx.db.insert("auditEvents", {
    actorId: actorClerkUserId,
    action,
    resourceType,
    resourceId,
    metadata: JSON.stringify(metadata),
    createdAt: Date.now(),
  });
}

async function claimEvent(
  ctx: MutationCtx,
  claimId: Id<"claims">,
  actorClerkUserId: string,
  eventType: string,
  metadata: Record<string, unknown>,
) {
  await ctx.db.insert("claimEvents", {
    claimId,
    actorClerkUserId,
    eventType,
    metadataJson: JSON.stringify(metadata),
    createdAt: Date.now(),
  });
}

async function latestEligibilityForPatient(
  ctx: QueryCtx | MutationCtx,
  patientId: Id<"patients">,
) {
  const rows = await ctx.db
    .query("eligibilityChecks")
    .withIndex("by_patient", (q) => q.eq("patientId", patientId))
    .order("desc")
    .take(1);
  return rows[0] ?? null;
}

async function primaryInsuranceForPatient(
  ctx: QueryCtx | MutationCtx,
  patientId: Id<"patients">,
) {
  const rows = await ctx.db
    .query("patientInsurance")
    .withIndex("by_patient", (q) => q.eq("patientId", patientId))
    .filter((q) => q.eq(q.field("coverageOrder"), "primary"))
    .collect();
  rows.sort((a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt);
  return rows[0] ?? null;
}

async function activePayerRepairRules(
  ctx: QueryCtx | MutationCtx,
  payerName?: string,
) {
  if (!payerName) return {};
  const rows = await ctx.db
    .query("billingScrubRules")
    .withIndex("by_payer", (q) =>
      q.eq("payerName", payerName).eq("status", "active").gte("updatedAt", 0),
    )
    .order("desc")
    .take(1);
  return parsePayerRepairRules(rows[0]?.rulesJson);
}

async function enhancedClaimFindings(
  ctx: MutationCtx,
  claim: Doc<"claims">,
  charges: Doc<"charges">[],
): Promise<ScrubFinding[]> {
  const findings: ScrubFinding[] = [];
  const firstCharge = charges[0];
  if (!firstCharge) return findings;

  const [patient, therapist, insurance, latestEligibility] = await Promise.all([
    ctx.db.get(firstCharge.patientId),
    ctx.db.get(firstCharge.therapistId),
    primaryInsuranceForPatient(ctx, firstCharge.patientId),
    latestEligibilityForPatient(ctx, firstCharge.patientId),
  ]);

  if (!patient) {
    findings.push({
      severity: "blocker",
      code: "PATIENT_IDENTITY_MISMATCH",
      message: "Claim patient record could not be loaded.",
    });
  } else if (!patient.dateOfBirth && !patient.encryptedDateOfBirth) {
    findings.push({
      severity: "blocker",
      code: "REQUIRED_DEMOGRAPHICS",
      message: "Patient date of birth is missing from the billing record.",
    });
  }

  if (!insurance?.encryptedMemberId) {
    findings.push({
      severity: "blocker",
      code: "SUBSCRIBER_AMBIGUITY",
      message: "Primary insurance member ID is missing or not confirmed.",
    });
  }

  if (!insurance?.encryptedPayer && !claim.payerName) {
    findings.push({
      severity: "blocker",
      code: "MISSING_PAYER_ID",
      message: "Payer identifier is missing; Clara cannot infer it safely.",
    });
  }

  if (!therapist?.npiNumber) {
    findings.push({
      severity: "blocker",
      code: "MISSING_PROVIDER_NPI",
      message: "Rendering provider NPI is missing.",
    });
  }

  if (!therapist?.taxonomyCode) {
    findings.push({
      severity: "blocker",
      code: "MISSING_PROVIDER_TAXONOMY",
      message: "Rendering provider taxonomy is missing.",
    });
  }

  for (const charge of charges) {
    if (!Array.isArray(charge.icd10) || charge.icd10.length === 0) {
      findings.push({
        severity: "blocker",
        code: "MISSING_DIAGNOSIS_POINTER",
        message: "Charge has no ICD-10 diagnosis pointer.",
        chargeId: String(charge._id),
      });
    }
  }

  const now = Date.now();
  if (!latestEligibility || latestEligibility.expiresAt < now) {
    findings.push({
      severity: "blocker",
      code: "STALE_ELIGIBILITY",
      message: "No fresh eligibility check is available for this claim.",
    });
  }

  if (
    latestEligibility?.status === "prior_auth_required" &&
    charges.some((charge) => !charge.authorizationId && !charge.authorizationNumber)
  ) {
    findings.push({
      severity: "blocker",
      code: "MISSING_AUTH",
      message: "Eligibility requires prior authorization, but the charge has no authorization reference.",
    });
  }

  const claimChargeIds = new Set(charges.map((charge) => String(charge._id)));
  const recentClaims = await ctx.db
    .query("claims")
    .withIndex("by_created_at", (q) => q.gte("createdAt", 0))
    .order("desc")
    .take(200);
  const duplicate = recentClaims.find(
    (row) =>
      row._id !== claim._id &&
      row.status !== "voided" &&
      row.chargeIds.some((chargeId) => claimChargeIds.has(String(chargeId))),
  );
  if (duplicate) {
    findings.push({
      severity: "blocker",
      code: "DUPLICATE_CLAIM_RISK",
      message: "Another non-voided claim already references one or more of these charges.",
    });
  }

  if (claim.previousClaimId && !claim.edi837p.includes("REF*F8")) {
    findings.push({
      severity: "blocker",
      code: "CORRECTED_CLAIM_FREQUENCY",
      message: "Corrected claim is missing original claim control number evidence.",
    });
  }

  return findings;
}

async function applyRepairAction(
  ctx: MutationCtx,
  actorClerkUserId: string,
  action: ClaimRepairAction,
) {
  const now = Date.now();
  if (action.kind === "add_modifier") {
    const chargeId = action.chargeId as Id<"charges">;
    const charge = await ctx.db.get(chargeId);
    if (!charge) return null;
    if (charge.modifiers.includes(action.modifier)) {
      return `modifier ${action.modifier} already present on charge ${action.chargeId}`;
    }
    await ctx.db.patch(chargeId, {
      modifiers: [...charge.modifiers, action.modifier],
      updatedAt: now,
    });
    return `added modifier ${action.modifier} to charge ${action.chargeId}`;
  }

  if (action.kind === "set_place_of_service") {
    const chargeId = action.chargeId as Id<"charges">;
    const charge = await ctx.db.get(chargeId);
    if (!charge) return null;
    if (charge.placeOfService === action.placeOfService) {
      return `place of service ${action.placeOfService} already present on charge ${action.chargeId}`;
    }
    await ctx.db.patch(chargeId, {
      placeOfService: action.placeOfService,
      updatedAt: now,
    });
    return `set POS ${action.placeOfService} on charge ${action.chargeId}`;
  }

  const patientId = action.patientId as Id<"patients">;
  const [latestEligibility, insurance] = await Promise.all([
    latestEligibilityForPatient(ctx, patientId),
    primaryInsuranceForPatient(ctx, patientId),
  ]);
  if (
    !latestEligibility ||
    latestEligibility.clearinghouse !== "mock" ||
    latestEligibility.status !== "eligible"
  ) {
    return null;
  }
  const freshAt = now;
  await ctx.db.insert("eligibilityChecks", {
    patientId,
    clerkUserId: actorClerkUserId,
    appointmentId: latestEligibility.appointmentId,
    insuranceRecordId: insurance?._id ?? latestEligibility.insuranceRecordId,
    clearinghouse: "mock",
    status: latestEligibility.status,
    reasonCode: latestEligibility.reasonCode,
    reasonText: latestEligibility.reasonText,
    copayCents: latestEligibility.copayCents,
    coverageEndDateIso: latestEligibility.coverageEndDateIso,
    medicaidRedeterminationDateIso:
      latestEligibility.medicaidRedeterminationDateIso,
    expiresAt: freshAt + 24 * 60 * 60 * 1000,
    durationMs: 1,
    responseJson: JSON.stringify({
      source: "clara_two_attempt_repair",
      previousEligibilityCheckId: String(latestEligibility._id),
      status: latestEligibility.status,
      testOnly: true,
    }),
    checkedAt: freshAt,
    createdAt: freshAt,
  });
  return `refreshed mock eligibility for patient ${action.patientId}`;
}

async function routeClaimToHumanReview(
  ctx: MutationCtx,
  args: {
    actorClerkUserId: string;
    claim: Doc<"claims">;
    findings: ScrubFinding[];
    repairAttemptCount: number;
    scrubRunIds: string[];
    status: "blocked_human_review" | "unsafe_to_repair";
  },
) {
  const now = Date.now();
  const failureReasons = scrubFailureReasons(args.findings);
  const escalationId = await createAgentEscalation(ctx, {
    workerSlug: "clara",
    workflowKey: "billing.clean_claim.scrub_repair",
    entityType: "claim",
    entityId: String(args.claim._id),
    riskClass: "billing",
    urgency: "same_day",
    summary:
      args.status === "unsafe_to_repair"
        ? "Clara found claim issues that require human review"
        : "Clara reached the two-attempt repair limit",
    evidenceJson: JSON.stringify({
      claimId: String(args.claim._id),
      repairAttemptCount: args.repairAttemptCount,
      scrubRunIds: args.scrubRunIds,
      failureReasons,
    }),
    recommendedAction:
      "Billing staff must review the claim, resolve unsafe or ambiguous fields, and approve any further repair before submission.",
    assignedRole: "billing_staff",
    dueAt: now + 24 * 60 * 60 * 1000,
    sourceAlertRef: `claims:${String(args.claim._id)}:scrub_repair`,
    createdAt: now,
  });

  await ctx.db.patch(args.claim._id, {
    escalationId,
    updatedAt: now,
  });
  await claimEvent(ctx, args.claim._id, args.actorClerkUserId, "clara_human_review_routed", {
    status: args.status,
    repairAttemptCount: args.repairAttemptCount,
    failureReasons,
    escalationId: String(escalationId),
  });
  await auditEvent(
    ctx,
    args.actorClerkUserId,
    "clara.claim_human_review_routed",
    "claim",
    String(args.claim._id),
    {
      status: args.status,
      repairAttemptCount: args.repairAttemptCount,
      escalationId: String(escalationId),
    },
  );
  await logAgentAction(ctx, {
    actionType: "scrub_claim",
    toolSlug: "scrub_claim",
    outcome: "escalated",
    entityType: "claim",
    entityId: String(args.claim._id),
    escalationId,
    outputSummary: failureReasons.join("; ").slice(0, 700),
  });
  return escalationId;
}

async function recordRepairAttempt(
  ctx: MutationCtx,
  args: {
    claimId: Id<"claims">;
    actorClerkUserId: string;
    attemptNumber: number;
    status: "clean" | "repaired_clean" | "blocked_human_review" | "unsafe_to_repair";
    repairAttemptCount: number;
    repairsApplied: string[];
    scrubFailureReasons: string[];
    scrubRunIds: string[];
    routedToHumanAt?: number;
    escalationId?: Id<"agentEscalations">;
  },
) {
  const now = Date.now();
  return await ctx.db.insert("claimRepairAttempts", {
    claimId: args.claimId,
    actorClerkUserId: args.actorClerkUserId,
    attemptNumber: args.attemptNumber,
    status: args.status,
    repairAttemptCount: args.repairAttemptCount,
    repairsApplied: args.repairsApplied,
    scrubFailureReasons: args.scrubFailureReasons,
    scrubRunIds: args.scrubRunIds,
    routedToHumanAt: args.routedToHumanAt,
    escalationId: args.escalationId,
    createdAt: now,
    updatedAt: now,
  });
}

export const scrubThenRouteClaim = mutation({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    claimId: v.id("claims"),
    payerName: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireStaffActor(ctx, args.actorClerkUserId, args.devRole);
    const claim = await ctx.db.get(args.claimId);
    if (!claim) throw new ConvexError("Claim not found.");

    const charges = (
      await Promise.all(claim.chargeIds.map((chargeId) => ctx.db.get(chargeId)))
    ).filter((charge): charge is Doc<"charges"> => Boolean(charge));
    if (charges.length === 0) throw new ConvexError("Claim has no loadable charges.");

    const existingAttempts = await ctx.db
      .query("claimRepairAttempts")
      .withIndex("by_claim", (q) => q.eq("claimId", claim._id).gte("createdAt", 0))
      .collect();
    const priorRepairAttempts = existingAttempts.reduce(
      (max, row) => Math.max(max, row.repairAttemptCount),
      0,
    );

    const payerName = args.payerName ?? claim.payerName;
    const payerRules = await activePayerRepairRules(ctx, payerName);
    const scrubRunIds: string[] = [];
    const repairsApplied: string[] = [];
    let repairAttemptCount = priorRepairAttempts;
    let latestFindings: ScrubFinding[] = [];

    for (let loop = 0; loop < 3; loop += 1) {
      const scrub = await ctx.runMutation(runScrubRef, {
        actorClerkUserId: args.actorClerkUserId,
        devRole: args.devRole,
        chargeIds: claim.chargeIds,
        payerName,
        payerCategory: claim.payerCategory ?? "unknown",
        allowAi: false,
        allowSyntheticReplayStatuses: claim.externalClaimId?.startsWith("synth-"),
      });
      scrubRunIds.push(String(scrub.runId));
      latestFindings = [
        ...parseFindings(scrub.findings),
        ...(await enhancedClaimFindings(ctx, claim, charges)),
      ];

      await claimEvent(ctx, claim._id, args.actorClerkUserId, "clara_scrub_attempted", {
        scrubRunId: String(scrub.runId),
        loop,
        repairAttemptCount,
        findingCodes: latestFindings.map((finding) => finding.code),
      });

      const blockers = latestFindings.filter((finding) => finding.severity === "blocker");
      if (blockers.length === 0) {
        const status = repairsApplied.length > 0 ? "repaired_clean" : "clean";
        await recordRepairAttempt(ctx, {
          claimId: claim._id,
          actorClerkUserId: args.actorClerkUserId,
          attemptNumber: existingAttempts.length + 1,
          status,
          repairAttemptCount,
          repairsApplied,
          scrubFailureReasons: scrubFailureReasons(latestFindings),
          scrubRunIds,
        });
        await claimEvent(ctx, claim._id, args.actorClerkUserId, "clara_scrub_clean", {
          status,
          repairAttemptCount,
          repairsApplied,
          scrubRunIds,
        });
        await auditEvent(
          ctx,
          args.actorClerkUserId,
          "clara.claim_scrub_clean",
          "claim",
          String(claim._id),
          { status, repairAttemptCount, repairsApplied },
        );
        await logAgentAction(ctx, {
          actionType: "scrub_claim",
          toolSlug: "scrub_claim",
          outcome: "ok",
          entityType: "claim",
          entityId: String(claim._id),
          outputSummary:
            status === "clean"
              ? "Claim passed deterministic scrub without repair."
              : "Claim passed deterministic scrub after safe repair.",
        });
        return {
          status,
          claimId: claim._id,
          repairAttemptCount,
          repairsApplied,
          scrubRunIds,
          scrubFailureReasons: scrubFailureReasons(latestFindings),
          escalationId: null,
        };
      }

      if (repairAttemptCount >= 2) {
        const escalationId = await routeClaimToHumanReview(ctx, {
          actorClerkUserId: args.actorClerkUserId,
          claim,
          findings: latestFindings,
          repairAttemptCount,
          scrubRunIds,
          status: "blocked_human_review",
        });
        await recordRepairAttempt(ctx, {
          claimId: claim._id,
          actorClerkUserId: args.actorClerkUserId,
          attemptNumber: existingAttempts.length + 1,
          status: "blocked_human_review",
          repairAttemptCount,
          repairsApplied,
          scrubFailureReasons: scrubFailureReasons(latestFindings),
          scrubRunIds,
          routedToHumanAt: Date.now(),
          escalationId,
        });
        return {
          status: "blocked_human_review" as const,
          claimId: claim._id,
          repairAttemptCount,
          repairsApplied,
          scrubRunIds,
          scrubFailureReasons: scrubFailureReasons(latestFindings),
          escalationId,
        };
      }

      const plan = buildClaimRepairPlan({
        findings: latestFindings,
        chargeIds: claim.chargeIds.map((chargeId) => String(chargeId)),
        patientId: String(charges[0].patientId),
        payerRules,
      });
      if (plan.actions.length === 0 || plan.unsafeReasons.length > 0) {
        const escalationId = await routeClaimToHumanReview(ctx, {
          actorClerkUserId: args.actorClerkUserId,
          claim,
          findings: latestFindings,
          repairAttemptCount,
          scrubRunIds,
          status: "unsafe_to_repair",
        });
        await recordRepairAttempt(ctx, {
          claimId: claim._id,
          actorClerkUserId: args.actorClerkUserId,
          attemptNumber: existingAttempts.length + 1,
          status: "unsafe_to_repair",
          repairAttemptCount,
          repairsApplied,
          scrubFailureReasons: scrubFailureReasons(latestFindings),
          scrubRunIds,
          routedToHumanAt: Date.now(),
          escalationId,
        });
        return {
          status: "unsafe_to_repair" as const,
          claimId: claim._id,
          repairAttemptCount,
          repairsApplied,
          scrubRunIds,
          scrubFailureReasons: scrubFailureReasons(latestFindings),
          escalationId,
        };
      }

      repairAttemptCount += 1;
      for (const action of plan.actions) {
        const applied = await applyRepairAction(ctx, args.actorClerkUserId, action);
        if (applied) repairsApplied.push(applied);
      }
      await claimEvent(ctx, claim._id, args.actorClerkUserId, "clara_repair_attempted", {
        repairAttemptCount,
        actions: plan.actions.map((action) => action.kind),
        repairsApplied,
      });
      await auditEvent(
        ctx,
        args.actorClerkUserId,
        "clara.claim_repair_attempted",
        "claim",
        String(claim._id),
        {
          repairAttemptCount,
          actions: plan.actions.map((action) => action.kind),
        },
      );
    }

    const escalationId = await routeClaimToHumanReview(ctx, {
      actorClerkUserId: args.actorClerkUserId,
      claim,
      findings: latestFindings,
      repairAttemptCount,
      scrubRunIds,
      status: "blocked_human_review",
    });
    await recordRepairAttempt(ctx, {
      claimId: claim._id,
      actorClerkUserId: args.actorClerkUserId,
      attemptNumber: existingAttempts.length + 1,
      status: "blocked_human_review",
      repairAttemptCount,
      repairsApplied,
      scrubFailureReasons: scrubFailureReasons(latestFindings),
      scrubRunIds,
      routedToHumanAt: Date.now(),
      escalationId,
    });
    return {
      status: "blocked_human_review" as const,
      claimId: claim._id,
      repairAttemptCount,
      repairsApplied,
      scrubRunIds,
      scrubFailureReasons: scrubFailureReasons(latestFindings),
      escalationId,
    };
  },
});

export const prepareCleanClaimFromSignedNote = mutation({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    noteId: v.id("notes"),
    payerName: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireStaffActor(ctx, args.actorClerkUserId, args.devRole);

    const note = await ctx.db.get(args.noteId);
    if (!note) throw new ConvexError("Note not found.");
    if (note.status !== "signed_final") {
      const escalationId = await createBillingEscalation(ctx, {
        entityType: "note",
        entityId: String(note._id),
        summary: "Billing attempted before note was signed final",
        evidence: {
          noteId: String(note._id),
          noteStatus: note.status,
          sessionId: String(note.sessionId),
        },
        recommendedAction:
          "Complete clinician signature before creating or submitting a claim.",
      });
      await logAgentAction(ctx, {
        actionType: "build_claim",
        toolSlug: "build_claim",
        outcome: "escalated",
        entityType: "note",
        entityId: String(note._id),
        escalationId,
        outputSummary: "Unsigned note blocked clean-claim preparation.",
      });
      return {
        status: "escalated" as const,
        escalationId,
        reason: "Note must be signed_final before billing.",
      };
    }

    const chargeResult = await ctx.runMutation(
      createDraftChargeFromSessionRef,
      {
        actorClerkUserId: args.actorClerkUserId,
        devRole: args.devRole,
        sessionId: note.sessionId,
      },
    );
    const charge = await ctx.db.get(chargeResult.chargeId);
    if (!charge) throw new ConvexError("Charge could not be loaded.");

    const scrub = await ctx.runMutation(runScrubRef, {
      actorClerkUserId: args.actorClerkUserId,
      devRole: args.devRole,
      chargeIds: [charge._id],
      payerName: args.payerName,
      payerCategory: charge.revenueCategory === "self_pay" ? "self_pay" : "unknown",
      allowAi: true,
    });
    const review = summarizeClaraScrub(parseFindings(scrub.findings));

    if (review.readiness.status === "blocked") {
      const escalationId = await createBillingEscalation(ctx, {
        entityType: "charge",
        entityId: String(charge._id),
        summary: "Clara found clean-claim blockers",
        evidence: {
          noteId: String(note._id),
          chargeId: String(charge._id),
          scrubRunId: String(scrub.runId),
          findings: scrub.findings,
          sourceFields: review.sourceFields,
        },
        recommendedAction:
          "Resolve billing scrub blockers before approving or submitting this claim.",
      });
      await logAgentAction(ctx, {
        actionType: "scrub_claim",
        toolSlug: "scrub_claim",
        outcome: "escalated",
        entityType: "charge",
        entityId: String(charge._id),
        escalationId,
        outputSummary: review.readiness.summary,
      });
      return {
        status: "blocked" as const,
        chargeId: charge._id,
        scrubRunId: scrub.runId,
        escalationId,
        review,
      };
    }

    await logAgentAction(ctx, {
      actionType: "build_claim",
      toolSlug: "build_claim",
      outcome: "ok",
      entityType: "charge",
      entityId: String(charge._id),
      outputSummary: review.readiness.summary,
    });

    return {
      status: review.readiness.status,
      chargeId: charge._id,
      scrubRunId: scrub.runId,
      review,
    };
  },
});

export const groupBatchReadyCharges = mutation({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    payerName: v.optional(v.string()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireStaffActor(ctx, args.actorClerkUserId, args.devRole);

    const limit = Math.max(1, Math.min(50, Math.floor(args.limit ?? 25)));
    const charges = await ctx.db
      .query("charges")
      .withIndex("by_status", (q) => q.eq("status", "approved").gte("updatedAt", 0))
      .order("desc")
      .take(limit);

    if (charges.length === 0) {
      await logAgentAction(ctx, {
        actionType: "group_claim_batch",
        toolSlug: "group_claim_batch",
        outcome: "skipped",
        entityType: "chargeBatch",
        entityId: "none",
        outputSummary: "No approved charges available for batching.",
      });
      return { status: "empty" as const, chargeIds: [], review: null };
    }

    const scrub = await ctx.runMutation(runScrubRef, {
      actorClerkUserId: args.actorClerkUserId,
      devRole: args.devRole,
      chargeIds: charges.map((charge) => charge._id),
      payerName: args.payerName,
      payerCategory: "unknown",
      allowAi: true,
    });
    const review = summarizeClaraScrub(parseFindings(scrub.findings));
    const readyChargeIds =
      review.readiness.status === "blocked" ? [] : charges.map((charge) => charge._id);

    await logAgentAction(ctx, {
      actionType: "group_claim_batch",
      toolSlug: "group_claim_batch",
      outcome: review.readiness.status === "blocked" ? "escalated" : "ok",
      entityType: "chargeBatch",
      entityId: charges.map((charge) => String(charge._id)).join(",").slice(0, 500),
      outputSummary: review.readiness.summary,
    });

    return {
      status: review.readiness.status,
      scrubRunId: scrub.runId,
      chargeIds: readyChargeIds,
      reviewedChargeIds: charges.map((charge) => charge._id),
      review,
    };
  },
});

export const calculateChargePatientResponsibility = mutation({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    chargeId: v.id("charges"),
  },
  handler: async (ctx, args) => {
    await requireStaffActor(ctx, args.actorClerkUserId, args.devRole);
    const charge = await ctx.db.get(args.chargeId);
    if (!charge) throw new ConvexError("Charge not found.");

    const summary = patientResponsibilitySummary(charge);
    await logAgentAction(ctx, {
      actionType: "calculate_patient_responsibility",
      toolSlug: "calculate_patient_responsibility",
      outcome: "ok",
      entityType: "charge",
      entityId: String(charge._id),
      outputSummary: `Patient balance ${summary.balanceCents} cents.`,
    });

    return { chargeId: charge._id, summary };
  },
});

export const listRecentClaraActivity = query({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireStaffActor(ctx, args.actorClerkUserId, args.devRole);
    const limit = Math.max(1, Math.min(30, Math.floor(args.limit ?? 12)));
    const [actions, scrubRuns] = await Promise.all([
      ctx.db
        .query("agentActions")
        .withIndex("by_worker_created", (q) =>
          q.eq("workerSlug", "clara").gte("createdAt", 0),
        )
        .order("desc")
        .take(limit),
      ctx.db
        .query("billingScrubRuns")
        .withIndex("by_created_at", (q) => q.gte("createdAt", 0))
        .order("desc")
        .take(limit),
    ]);

    return { actions, scrubRuns };
  },
});
