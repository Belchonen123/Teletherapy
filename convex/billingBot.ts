import { ConvexError, v } from "convex/values";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import {
  PHI_PREAMBLE,
  instrumentedMessage,
} from "../lib/anthropic";
import {
  buildUserContent,
  PROMPT_KEY,
  PROMPT_MODEL,
  PROMPT_VERSION,
  SYSTEM_PROMPT,
} from "../lib/anthropic/billing/review";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";

function isStaff(role: AppRole) {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

function effectiveStaffRole(actorRole: AppRole, devRole?: AppRole) {
  return devRole && isStaff(devRole) ? devRole : actorRole;
}

const appRole = v.union(
  v.literal("patient"),
  v.literal("therapist"),
  v.literal("supervisor"),
  v.literal("admin"),
);

async function getAppUser(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

function baaConfirmed() {
  return (
    (process.env.ANTHROPIC_BAA_CONFIRMED ?? "false").toLowerCase() === "true"
  );
}

type ScrubFinding = {
  severity: "blocker" | "warning";
  code: string;
  message: string;
  chargeId?: string;
  suggestedFix?: Record<string, unknown>;
};

function safeJsonParseArray(text: string): ScrubFinding[] | null {
  try {
    const parsed = JSON.parse(text);
    if (!Array.isArray(parsed)) return null;
    const out: ScrubFinding[] = [];
    for (const row of parsed) {
      if (!row || typeof row !== "object") continue;
      const severity = (row as { severity?: unknown }).severity;
      const code = (row as { code?: unknown }).code;
      const message = (row as { message?: unknown }).message;
      if (severity !== "blocker" && severity !== "warning") continue;
      if (typeof code !== "string" || typeof message !== "string") continue;
      const chargeId = (row as { chargeId?: unknown }).chargeId;
      const suggestedFix = (row as { suggestedFix?: unknown }).suggestedFix;
      out.push({
        severity,
        code: code.slice(0, 80),
        message: message.slice(0, 700),
        chargeId:
          typeof chargeId === "string" ? chargeId.slice(0, 64) : undefined,
        suggestedFix:
          suggestedFix && typeof suggestedFix === "object"
            ? (suggestedFix as Record<string, unknown>)
            : undefined,
      });
    }
    return out;
  } catch {
    return null;
  }
}

function computeTimelyFilingRiskDays() {
  const raw = process.env.BILLING_TIMELY_FILING_DAYS_DEFAULT ?? "150";
  const n = Number(raw);
  if (!Number.isFinite(n)) return 150;
  return Math.max(30, Math.min(365, Math.floor(n)));
}

function normalizePayerName(name?: string | null) {
  const trimmed = (name ?? "").trim();
  return trimmed.length ? trimmed.slice(0, 80) : null;
}

async function loadPayerRules(ctx: QueryCtx | MutationCtx, payerName: string) {
  const row = await ctx.db
    .query("billingScrubRules")
    .withIndex("by_payer", (q) =>
      q.eq("payerName", payerName).eq("status", "active").gte("updatedAt", 0),
    )
    .order("desc")
    .take(1);
  return row[0] ?? null;
}

async function summarizeDenialsForPayer(
  ctx: QueryCtx | MutationCtx,
  payerName: string,
) {
  const since = Date.now() - 90 * 24 * 60 * 60 * 1000;
  const rows = await ctx.db
    .query("claims")
    .withIndex("by_payer_status", (q) =>
      q
        .eq("payerName", payerName)
        .eq("status", "denied")
        .gte("updatedAt", since),
    )
    .order("desc")
    .take(50);

  const reasons = rows
    .map((r) => (r.denialReasonText ?? "").trim())
    .filter(Boolean)
    .slice(0, 12);

  const categories = rows
    .map((r) => r.denialCategory ?? "other")
    .reduce<Record<string, number>>((acc, cat) => {
      acc[cat] = (acc[cat] ?? 0) + 1;
      return acc;
    }, {});

  return { total: rows.length, topReasons: reasons, byCategory: categories };
}

function deterministicScrub(args: {
  payerName: string | null;
  credentialsByTherapist: Map<
    string,
    { status: string; expiresAt?: number | null } | null
  >;
  charges: Array<{
    _id: Id<"charges">;
    therapistId: Id<"therapists">;
    cpt: string;
    icd10: string[];
    modifiers: string[];
    placeOfService?: string | null;
    dateOfServiceUtcMs: number;
    expectedReimbursementCents?: number | null;
    appointmentModality?: "telehealth" | "in_person" | null;
    patientAtHome?: boolean | null;
  }>;
}) {
  const findings: ScrubFinding[] = [];
  const timelyFilingDays = computeTimelyFilingRiskDays();
  const now = Date.now();

  for (const c of args.charges) {
    const cid = String(c._id);

    const cpt = (c.cpt ?? "").trim();
    if (!cpt) {
      findings.push({
        severity: "blocker",
        code: "MISSING_CPT",
        message: "Missing CPT code.",
        chargeId: cid,
      });
    }

    if (!Array.isArray(c.icd10) || c.icd10.length === 0) {
      findings.push({
        severity: "blocker",
        code: "MISSING_ICD10",
        message:
          "Missing ICD-10 diagnosis codes. Most payers will reject claims without diagnosis.",
        chargeId: cid,
      });
    }

    const modality = c.appointmentModality ?? null;
    const isTelehealth = modality === "telehealth";
    const has95 = Array.isArray(c.modifiers) && c.modifiers.includes("95");
    if (isTelehealth && !has95) {
      findings.push({
        severity: "blocker",
        code: "MISSING_MOD_95",
        message: "Telehealth session is missing modifier 95.",
        chargeId: cid,
        suggestedFix: { addModifier: "95" },
      });
    }

    if (isTelehealth) {
      const pos = (c.placeOfService ?? "").trim();
      // POS 10 = patient home; POS 02 = other telehealth.
      if (pos !== "10" && pos !== "02") {
        findings.push({
          severity: "blocker",
          code: "BAD_POS_TELEHEALTH",
          message:
            "Telehealth claim should have POS 10 (patient home) or POS 02 (other telehealth).",
          chargeId: cid,
          suggestedFix: { placeOfService: "10" },
        });
      }
    }

    const daysSinceDos = Math.floor(
      (now - c.dateOfServiceUtcMs) / (24 * 60 * 60 * 1000),
    );
    if (daysSinceDos >= timelyFilingDays) {
      findings.push({
        severity: "blocker",
        code: "TIMELY_FILING_RISK",
        message: `Date of service is ${daysSinceDos} days old (>= ${timelyFilingDays}). Timely filing risk.`,
        chargeId: cid,
      });
    } else if (daysSinceDos >= timelyFilingDays - 14) {
      findings.push({
        severity: "warning",
        code: "TIMELY_FILING_SOON",
        message: `Date of service is ${daysSinceDos} days old (approaching ${timelyFilingDays}). Prioritize submission.`,
        chargeId: cid,
      });
    }

    if (args.payerName) {
      const cred =
        args.credentialsByTherapist.get(String(c.therapistId)) ?? null;
      if (!cred || cred.status !== "approved") {
        findings.push({
          severity: "blocker",
          code: "PROVIDER_NOT_CREDENTIALED",
          message: `Provider is not credentialed/approved for payer "${args.payerName}". This will likely block billing.`,
          chargeId: cid,
        });
      } else if (typeof cred.expiresAt === "number" && cred.expiresAt < now) {
        findings.push({
          severity: "blocker",
          code: "PROVIDER_CREDENTIAL_EXPIRED",
          message: `Provider credential for payer "${args.payerName}" is expired.`,
          chargeId: cid,
        });
      }
    }
  }

  return findings;
}

async function callClaudeScrub(args: {
  ctx: MutationCtx;
  payerName: string | null;
  rulesJson: string | null;
  denialSummaryJson: string | null;
  chargesJson: string;
  entityId: string;
}) {
  const worker = await args.ctx.db
    .query("agentWorkers")
    .withIndex("by_slug", (q) => q.eq("slug", "clara"))
    .unique();
  if (!worker || worker.status === "inactive") {
    await logAgentAction(args.ctx, {
      workerSlug: "clara",
      workflowKey: "billing.review",
      actionType: "skip",
      promptKey: PROMPT_KEY,
      promptVersion: PROMPT_VERSION,
      model: worker?.activeModel ?? PROMPT_MODEL,
      outcome: "skipped",
      errorMessage: worker ? "worker inactive" : "worker not found",
      entityType: "chargeBatch",
      entityId: args.entityId,
    });
    return { model: worker?.activeModel ?? PROMPT_MODEL, text: "[]" };
  }

  const activePrompt = await args.ctx.db
    .query("agentPrompts")
    .withIndex("by_key", (q) => q.eq("key", PROMPT_KEY))
    .first();
  if (!activePrompt || activePrompt.status !== "active") {
    throw new Error("Active billing review prompt not found.");
  }

  const model =
    process.env.ANTHROPIC_BILLING_SCRUB_MODEL ??
    worker.activeModel ??
    PROMPT_MODEL;

  const result = await instrumentedMessage({
    workerSlug: "clara",
    workflowKey: "billing.review",
    promptKey: PROMPT_KEY,
    promptVersion: PROMPT_VERSION,
    model,
    systemPrompt: `${PHI_PREAMBLE}\n\n${SYSTEM_PROMPT}`,
    userContent: buildUserContent(args),
    maxTokens: 900,
    temperature: 0,
    entityType: "chargeBatch",
    entityId: args.entityId,
    logAction: async (input) => await logAgentAction(args.ctx, input),
  });

  if (!result.text) throw new Error("Anthropic response missing text.");
  return { model, text: result.text };
}

async function logAgentAction(
  ctx: MutationCtx,
  input: {
    workerSlug: string;
    workflowKey: string;
    actionType: string;
    toolSlug?: string;
    promptKey?: string;
    promptVersion?: string;
    model?: string;
    inputTokens?: number;
    outputTokens?: number;
    cachedInputTokens?: number;
    latencyMs?: number;
    costCents?: number;
    confidence?: number;
    outcome: "ok" | "error" | "escalated" | "skipped";
    errorMessage?: string;
    entityType?: string;
    entityId?: string;
    inputHash?: string;
    outputHash?: string;
    outputSummary?: string;
    escalationId?: Id<"agentEscalations">;
    humanReviewClerkUserId?: string;
  },
) {
  return await ctx.db.insert("agentActions", {
    ...input,
    costCents: input.actionType === "model_call" ? (input.costCents ?? 0) : 0,
    createdAt: Date.now(),
  });
}

export const listApprovedChargesForStaff = query({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];
    const effectiveRole = effectiveStaffRole(
      actor.role as AppRole,
      args.devRole,
    );
    if (!isStaff(effectiveRole)) throw new ConvexError("Not authorized.");

    const limit = Math.max(1, Math.min(200, Math.floor(args.limit ?? 50)));
    const rows = await ctx.db
      .query("charges")
      .withIndex("by_status", (q) =>
        q.eq("status", "approved").gte("updatedAt", 0),
      )
      .order("desc")
      .take(limit);

    const therapists = await Promise.all(
      Array.from(new Set(rows.map((row) => String(row.therapistId)))).map(
        async (therapistId) => {
          const row = await ctx.db.get(therapistId as Id<"therapists">);
          return { therapistId, row };
        },
      ),
    );
    const therapistById = new Map(
      therapists.map((therapist) => [therapist.therapistId, therapist.row]),
    );

    return rows.map((row) => {
      const therapist = therapistById.get(String(row.therapistId));
      return {
        ...row,
        therapistDisplayName: therapist?.displayName ?? "Unknown provider",
        therapistEmail: therapist?.email ?? null,
      };
    });
  },
});

export const upsertPayerScrubRules = mutation({
  args: {
    actorClerkUserId: v.string(),
    payerName: v.string(),
    rulesJson: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    // No dedicated "biller" role yet; supervisors/admin can curate payer rules.
    if (actor.role !== "supervisor" && actor.role !== "admin")
      throw new ConvexError("Not authorized.");

    const payerName = args.payerName.trim().slice(0, 80);
    if (!payerName) throw new ConvexError("Missing payer name.");

    // Validate JSON is parseable so we don't brick the bot.
    try {
      JSON.parse(args.rulesJson);
    } catch {
      throw new ConvexError("rulesJson must be valid JSON.");
    }

    const now = Date.now();
    const existing = await ctx.db
      .query("billingScrubRules")
      .withIndex("by_payer", (q) =>
        q.eq("payerName", payerName).eq("status", "active").gte("updatedAt", 0),
      )
      .order("desc")
      .take(1);

    if (existing[0]) {
      await ctx.db.patch(existing[0]._id, {
        rulesJson: args.rulesJson.slice(0, 20000),
        updatedAt: now,
      });
      return { ruleId: existing[0]._id };
    }

    const ruleId = await ctx.db.insert("billingScrubRules", {
      payerName,
      status: "active",
      rulesJson: args.rulesJson.slice(0, 20000),
      createdByClerkUserId: args.actorClerkUserId,
      createdAt: now,
      updatedAt: now,
    });
    return { ruleId };
  },
});

export const runScrub = mutation({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    chargeIds: v.array(v.id("charges")),
    payerName: v.optional(v.string()),
    payerCategory: v.optional(
      v.union(
        v.literal("medicaid"),
        v.literal("medicare"),
        v.literal("commercial"),
        v.literal("self_pay"),
        v.literal("unknown"),
      ),
    ),
    allowAi: v.optional(v.boolean()),
    allowSyntheticReplayStatuses: v.optional(v.boolean()),
    overridden: v.optional(v.boolean()),
    overrideReason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    const effectiveRole = effectiveStaffRole(
      actor.role as AppRole,
      args.devRole,
    );
    if (!isStaff(effectiveRole)) throw new ConvexError("Not authorized.");

    const chargeIds = Array.from(new Set(args.chargeIds));
    if (chargeIds.length === 0) throw new ConvexError("No charges selected.");

    const charges = await Promise.all(
      chargeIds.map(async (id) => ({ id, row: await ctx.db.get(id) })),
    );
    const active = charges.filter((c) => c.row).map((c) => c.row!);
    let syntheticReplayChargeIds = new Set<string>();
    if (args.allowSyntheticReplayStatuses) {
      const selectedChargeIds = new Set(chargeIds.map((id) => String(id)));
      const syntheticClaims = (
        await ctx.db
          .query("claims")
          .withIndex("by_created_at", (q) => q.gte("createdAt", 0))
          .order("desc")
          .take(500)
      ).filter((claim) => claim.externalClaimId?.startsWith("synth-"));
      syntheticReplayChargeIds = new Set(
        syntheticClaims.flatMap((claim) =>
          claim.chargeIds
            .map((chargeId) => String(chargeId))
            .filter((chargeId) => selectedChargeIds.has(chargeId)),
        ),
      );
    }
    const approved = active.filter(
      (charge) =>
        charge.status === "approved" ||
        charge.status === "draft" ||
        syntheticReplayChargeIds.has(String(charge._id)),
    );
    if (approved.length === 0)
      throw new ConvexError("No eligible charges found.");

    const appts = await Promise.all(
      approved.map(async (c) => ({
        chargeId: c._id,
        appt: await ctx.db.get(c.appointmentId),
      })),
    );
    const apptByCharge = new Map(
      appts.filter((a) => a.appt).map((a) => [String(a.chargeId), a.appt!]),
    );

    const normalizedPayer = normalizePayerName(args.payerName);
    const payerName = normalizedPayer;
    const payerRules = payerName ? await loadPayerRules(ctx, payerName) : null;
    const denialSummary = payerName
      ? await summarizeDenialsForPayer(ctx, payerName)
      : null;

    const credentialsByTherapist = new Map<
      string,
      { status: string; expiresAt?: number | null } | null
    >();
    if (payerName) {
      const therapistIds = Array.from(
        new Set(approved.map((c) => c.therapistId)),
      );
      const creds = await Promise.all(
        therapistIds.map(async (tid) => {
          const row = await ctx.db
            .query("providerPayerCredentials")
            .withIndex("by_therapist", (q) =>
              q.eq("therapistId", tid).eq("payerName", payerName),
            )
            .unique();
          return { tid: String(tid), row };
        }),
      );
      creds.forEach((c) =>
        credentialsByTherapist.set(
          c.tid,
          c.row
            ? { status: c.row.status, expiresAt: c.row.expiresAt ?? null }
            : null,
        ),
      );
    }

    const chargeInput = approved.map((c) => {
      const appt = apptByCharge.get(String(c._id));
      return {
        _id: c._id,
        therapistId: c.therapistId,
        cpt: c.cpt,
        icd10: c.icd10 ?? [],
        modifiers: c.modifiers ?? [],
        placeOfService: c.placeOfService ?? null,
        dateOfServiceUtcMs: c.dateOfServiceUtcMs,
        expectedReimbursementCents: c.expectedReimbursementCents ?? null,
        appointmentModality: (appt?.modality ?? "telehealth") as
          | "telehealth"
          | "in_person",
        patientAtHome: null,
      };
    });

    const findings: ScrubFinding[] = [];
    findings.push(
      ...deterministicScrub({
        payerName,
        credentialsByTherapist,
        charges: chargeInput,
      }),
    );

    let aiEnabled = false;
    let aiModel: string | undefined;
    if (
      (args.allowAi ?? true) &&
      baaConfirmed() &&
      process.env.ANTHROPIC_API_KEY
    ) {
      aiEnabled = true;
      try {
        const ai = await callClaudeScrub({
          ctx,
          payerName,
          rulesJson: payerRules?.rulesJson ?? null,
          denialSummaryJson: denialSummary
            ? JSON.stringify(denialSummary).slice(0, 6000)
            : null,
          chargesJson: JSON.stringify(
            chargeInput.map((c) => ({
              chargeId: String(c._id),
              cpt: c.cpt,
              icd10: c.icd10,
              modifiers: c.modifiers,
              placeOfService: c.placeOfService,
              dateOfServiceUtcMs: c.dateOfServiceUtcMs,
              appointmentModality: c.appointmentModality,
              patientAtHome: c.patientAtHome,
            })),
          ).slice(0, 12000),
          entityId: chargeIds.map(String).join(",").slice(0, 500),
        });
        aiModel = ai.model;
        const aiFindings = safeJsonParseArray(ai.text);
        if (aiFindings) findings.push(...aiFindings);
        else {
          findings.push({
            severity: "warning",
            code: "AI_PARSE_FAILED",
            message:
              "AI scrubber returned an unexpected format; deterministic checks still applied.",
          });
        }
      } catch {
        findings.push({
          severity: "warning",
          code: "AI_UNAVAILABLE",
          message:
            "AI scrubber unavailable; deterministic checks still applied.",
        });
      }
    }

    // De-dupe findings (same code + chargeId).
    const seen = new Set<string>();
    const deduped: ScrubFinding[] = [];
    for (const f of findings) {
      const key = `${f.severity}:${f.code}:${f.chargeId ?? ""}:${f.message.slice(0, 120)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      deduped.push(f);
    }

    const blockerCount = deduped.filter((f) => f.severity === "blocker").length;
    const warningCount = deduped.filter((f) => f.severity === "warning").length;
    const savedRevenueCents = chargeInput
      .filter((c) =>
        deduped.some(
          (f) => f.severity === "blocker" && f.chargeId === String(c._id),
        ),
      )
      .map((c) => c.expectedReimbursementCents ?? 0)
      .reduce((s, n) => s + n, 0);

    const now = Date.now();
    const runId = await ctx.db.insert("billingScrubRuns", {
      actorClerkUserId: args.actorClerkUserId,
      payerName: payerName ?? undefined,
      payerCategory: args.payerCategory ?? "unknown",
      chargeIds,
      blockerCount,
      warningCount,
      savedRevenueCents,
      aiEnabled,
      aiModel,
      findingsJson: JSON.stringify(deduped).slice(0, 20000),
      overridden: Boolean(args.overridden),
      overrideReason: args.overrideReason?.trim().slice(0, 500),
      createdAt: now,
    });

    return {
      runId,
      payerName,
      aiEnabled,
      aiModel: aiModel ?? null,
      blockerCount,
      warningCount,
      savedRevenueCents,
      findings: deduped,
      timelyFilingRiskDays: computeTimelyFilingRiskDays(),
    };
  },
});

export const getRecentRunsForStaff = query({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];
    const effectiveRole = effectiveStaffRole(
      actor.role as AppRole,
      args.devRole,
    );
    if (!isStaff(effectiveRole)) throw new ConvexError("Not authorized.");

    const limit = Math.max(1, Math.min(100, Math.floor(args.limit ?? 25)));
    return await ctx.db
      .query("billingScrubRuns")
      .withIndex("by_created_at", (q) => q.gte("createdAt", 0))
      .order("desc")
      .take(limit);
  },
});

export const getImpactReport = query({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    days: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return null;
    const effectiveRole = effectiveStaffRole(
      actor.role as AppRole,
      args.devRole,
    );
    if (!isStaff(effectiveRole)) throw new ConvexError("Not authorized.");

    const days = Math.max(1, Math.min(60, Math.floor(args.days ?? 7)));
    const since = Date.now() - days * 24 * 60 * 60 * 1000;
    const runs = await ctx.db
      .query("billingScrubRuns")
      .withIndex("by_created_at", (q) => q.gte("createdAt", since))
      .collect();

    const byPayer: Record<
      string,
      {
        runs: number;
        blockers: number;
        warnings: number;
        savedRevenueCents: number;
      }
    > = {};
    for (const r of runs) {
      const payer = r.payerName ?? "Unknown";
      const bucket = (byPayer[payer] ??= {
        runs: 0,
        blockers: 0,
        warnings: 0,
        savedRevenueCents: 0,
      });
      bucket.runs += 1;
      bucket.blockers += r.blockerCount;
      bucket.warnings += r.warningCount;
      bucket.savedRevenueCents += r.savedRevenueCents;
    }

    const totalSaved = runs.reduce((s, r) => s + r.savedRevenueCents, 0);
    return {
      windowDays: days,
      totalRuns: runs.length,
      totalBlockers: runs.reduce((s, r) => s + r.blockerCount, 0),
      totalWarnings: runs.reduce((s, r) => s + r.warningCount, 0),
      savedRevenueCents: totalSaved,
      byPayer,
    };
  },
});

export const internalCaptureWeeklyReport = internalMutation({
  args: { windowDays: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const days = Math.max(1, Math.min(30, Math.floor(args.windowDays ?? 7)));
    const windowEndMs = Date.now();
    const windowStartMs = windowEndMs - days * 24 * 60 * 60 * 1000;
    const runs = await ctx.db
      .query("billingScrubRuns")
      .withIndex("by_created_at", (q) => q.gte("createdAt", windowStartMs))
      .collect();

    const byPayer: Record<
      string,
      {
        runs: number;
        blockers: number;
        warnings: number;
        savedRevenueCents: number;
      }
    > = {};
    for (const r of runs) {
      const payer = r.payerName ?? "Unknown";
      const bucket = (byPayer[payer] ??= {
        runs: 0,
        blockers: 0,
        warnings: 0,
        savedRevenueCents: 0,
      });
      bucket.runs += 1;
      bucket.blockers += r.blockerCount;
      bucket.warnings += r.warningCount;
      bucket.savedRevenueCents += r.savedRevenueCents;
    }

    await ctx.db.insert("billingScrubWeeklyReports", {
      windowStartMs,
      windowEndMs,
      reportJson: JSON.stringify({
        totalRuns: runs.length,
        totalBlockers: runs.reduce((s, r) => s + r.blockerCount, 0),
        totalWarnings: runs.reduce((s, r) => s + r.warningCount, 0),
        savedRevenueCents: runs.reduce((s, r) => s + r.savedRevenueCents, 0),
        byPayer,
      }).slice(0, 20000),
      capturedAt: Date.now(),
    });
  },
});

export const internalLatestWeeklyReport = internalQuery({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db
      .query("billingScrubWeeklyReports")
      .withIndex("by_captured_at", (q) => q.gte("capturedAt", 0))
      .order("desc")
      .take(1);
    return rows[0] ?? null;
  },
});
