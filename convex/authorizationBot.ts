import { ConvexError, v } from "convex/values";
import { DateTime } from "luxon";

import {
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import {
  PHI_PREAMBLE,
  instrumentedMessage,
} from "../lib/anthropic";
import {
  closeAgentEscalation,
  createAgentEscalation,
} from "./agentEscalationHelpers";
import {
  buildUserContent,
  parseOutput,
  PROMPT_KEY,
  PROMPT_MODEL,
  PROMPT_VERSION,
  SYSTEM_PROMPT,
} from "../lib/anthropic/billing/prior-auth-narrative";

// Crypto usage requires Convex Node runtime. This file must stay non-Node so it can
// define queries/mutations. Prior auth narrative encryption is a follow-up hardening
// step; for now we store drafts in the packet record (staff-only access path).

type AppRole = "patient" | "therapist" | "supervisor" | "admin";
type AuthPacketChannel = "fax" | "portal" | "manual";

function isStaff(role: AppRole) {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

async function getAppUser(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

async function requireStaff(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  const user = await getAppUser(ctx, clerkUserId);
  if (!user || user.deletedAt) throw new ConvexError("Not authorized.");
  if (!isStaff(user.role as AppRole)) throw new ConvexError("Not authorized.");
  return user;
}

function decryptField(value: string | undefined) {
  return value;
}

function encryptField(value: string | undefined) {
  return value;
}

function normalizeState(state: string | undefined) {
  const s = (state ?? "").trim().toUpperCase();
  if (/^[A-Z]{2}$/.test(s)) return s;
  return "NA";
}

function defaultMedicalNecessityTemplate(args: {
  state: string;
  payerName: string;
}) {
  // Intentionally generic: a clinician must review before submission.
  // Use state/payer hints to keep the draft anchored, not to include PHI.
  return [
    `State: ${args.state}`,
    `Payer: ${args.payerName}`,
    "",
    "Medical necessity (draft - clinician must review):",
    "The member requires ongoing outpatient behavioral health treatment to prevent worsening symptoms and functional impairment.",
    "Requested services align with an active treatment plan and evidence-based interventions.",
    "Progress to date supports continued care at the current level of service.",
  ].join("\n");
}

async function loadDiagnosisSnapshot(
  ctx: QueryCtx | MutationCtx,
  patientId: Id<"patients">,
) {
  const rows = await ctx.db
    .query("patientDiagnoses")
    .withIndex("by_patient", (q) => q.eq("patientId", patientId))
    .order("desc")
    .take(10);
  return rows
    .filter((d) => d.status === "active")
    .slice(0, 5)
    .map((d) => ({
      icd10: d.icd10Code,
      label: d.icd10Title ?? null,
      onsetDateIso: d.onsetDate ?? null,
    }));
}

async function loadProgressSnapshot(
  ctx: QueryCtx | MutationCtx,
  patientId: Id<"patients">,
) {
  const screenings = await ctx.db
    .query("screenings")
    .withIndex("by_patient", (q) => q.eq("patientId", patientId))
    .order("desc")
    .take(20);

  const keep = screenings
    .filter((s) => s.screeningType === "phq9" || s.screeningType === "gad7")
    .slice(0, 8)
    .map((s) => ({
      type: s.screeningType,
      score: s.totalScore,
      severity: s.severity,
      completedAt: s.completedAt,
    }));

  return keep;
}

async function loadActiveTreatmentPlan(
  ctx: QueryCtx | MutationCtx,
  patientId: Id<"patients">,
) {
  const rows = await ctx.db
    .query("treatmentPlans")
    .withIndex("by_patient_status", (q) =>
      q.eq("patientId", patientId).eq("status", "active"),
    )
    .order("desc")
    .take(1);
  return rows[0] ?? null;
}

async function loadGoalTitles(
  ctx: QueryCtx | MutationCtx,
  planId: Id<"treatmentPlans">,
) {
  const goals = await ctx.db
    .query("treatmentPlanGoals")
    .withIndex("by_plan", (q) => q.eq("planId", planId))
    .order("desc")
    .take(25);
  return goals
    .map((g) => g.title)
    .filter(Boolean)
    .slice(0, 10);
}

async function generateAiMedicalNecessity(args: {
  ctx: MutationCtx;
  patientId: Id<"patients">;
  state: string;
  payerName: string;
  diagnoses: Array<{
    icd10: string;
    label: string | null;
    onsetDateIso: string | null;
  }>;
  goalTitles: string[];
  progress: Array<{
    type: string;
    score: number;
    severity: string;
    completedAt: number;
  }>;
}) {
  const fallback = () => ({
    usedAi: false as const,
    medicalNecessity: defaultMedicalNecessityTemplate({
      state: args.state,
      payerName: args.payerName,
    }),
  });

  const worker = await args.ctx.db
    .query("agentWorkers")
    .withIndex("by_slug", (q) => q.eq("slug", "clara"))
    .unique();
  if (!worker || worker.status === "inactive") {
    await logAgentAction(args.ctx, {
      workerSlug: "clara",
      workflowKey: "prior_auth.draft_narrative",
      actionType: "skip",
      promptKey: PROMPT_KEY,
      promptVersion: PROMPT_VERSION,
      model: worker?.activeModel ?? PROMPT_MODEL,
      outcome: "skipped",
      errorMessage: worker ? "worker inactive" : "worker not found",
      entityType: "patient",
      entityId: String(args.patientId),
    });
    return fallback();
  }

  const activePrompt = await args.ctx.db
    .query("agentPrompts")
    .withIndex("by_key", (q) => q.eq("key", PROMPT_KEY))
    .first();
  if (!activePrompt || activePrompt.status !== "active") {
    throw new ConvexError("Active prior auth prompt not found.");
  }

  const model =
    process.env.ANTHROPIC_AUTH_MODEL ?? worker.activeModel ?? PROMPT_MODEL;
  const result = await instrumentedMessage({
    workerSlug: "clara",
    workflowKey: "prior_auth.draft_narrative",
    promptKey: PROMPT_KEY,
    promptVersion: PROMPT_VERSION,
    model,
    systemPrompt: `${PHI_PREAMBLE}\n\n${SYSTEM_PROMPT}`,
    userContent: buildUserContent(args),
    maxTokens: 900,
    temperature: 0.2,
    entityType: "patient",
    entityId: String(args.patientId),
    logAction: async (input) => await logAgentAction(args.ctx, input),
  });

  if (!result.text) {
    return fallback();
  }

  try {
    const parsed = parseOutput(result.text);
    const out = parsed.medicalNecessity.trim();
    if (!out) throw new Error("empty");
    return { usedAi: true as const, medicalNecessity: out.slice(0, 5000) };
  } catch (err) {
    await logAgentAction(args.ctx, {
      workerSlug: "clara",
      workflowKey: "prior_auth.draft_narrative",
      actionType: "parse_error",
      promptKey: PROMPT_KEY,
      promptVersion: PROMPT_VERSION,
      model,
      outcome: "error",
      errorMessage:
        err instanceof Error ? err.message : "Prior auth parse failed.",
      entityType: "patient",
      entityId: String(args.patientId),
    });
    return {
      ...fallback(),
    };
  }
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

export const draftPacketForAuthorization = mutation({
  args: {
    actorClerkUserId: v.string(),
    authorizationId: v.id("authorizations"),
    submissionChannel: v.optional(
      v.union(v.literal("fax"), v.literal("portal"), v.literal("manual")),
    ),
    payerPortalUrl: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const auth = await ctx.db.get(args.authorizationId);
    if (!auth) throw new ConvexError("Authorization not found.");

    const patient = await ctx.db.get(auth.patientId);
    if (!patient) throw new ConvexError("Patient not found.");

    const state = normalizeState(
      decryptField(patient.encryptedStateOfResidence),
    );
    const plan = await loadActiveTreatmentPlan(ctx, auth.patientId);
    const goalTitles = plan ? await loadGoalTitles(ctx, plan._id) : [];
    const diagnoses = await loadDiagnosisSnapshot(ctx, auth.patientId);
    const progress = await loadProgressSnapshot(ctx, auth.patientId);

    const ai = await generateAiMedicalNecessity({
      ctx,
      patientId: auth.patientId,
      state,
      payerName: auth.payerName,
      diagnoses,
      goalTitles,
      progress,
    });

    const now = Date.now();
    const packetId = await ctx.db.insert("priorAuthPackets", {
      authorizationId: auth._id,
      patientId: auth.patientId,
      payerName: auth.payerName,
      state,
      submissionChannel: (args.submissionChannel ??
        "manual") as AuthPacketChannel,
      payerPortalUrl: args.payerPortalUrl?.trim().slice(0, 500) ?? null,
      status: "draft",
      aiUsed: ai.usedAi,
      promptVersion: PROMPT_VERSION,
      encryptedMedicalNecessityDraft: encryptField(ai.medicalNecessity),
      // filled after PDF generation
      pdfStorageId: null,
      packetFileAssetId: null,
      submittedAt: null,
      decidedAt: null,
      outcome: null,
      denialReason: null,
      lastFollowUpAt: null,
      createdByClerkUserId: args.actorClerkUserId,
      updatedByClerkUserId: args.actorClerkUserId,
      createdAt: now,
      updatedAt: now,
    });

    const escalationId = await createAgentEscalation(ctx, {
      workerSlug: "clara",
      workflowKey: "prior_auth.clinician_signoff",
      entityType: "patient",
      entityId: String(auth.patientId),
      riskClass: "clinical",
      urgency: "same_day",
      summary: "Prior authorization packet awaiting clinician sign-off",
      evidenceJson: JSON.stringify({
        packetId: String(packetId),
        authorizationId: String(auth._id),
        patientId: String(auth.patientId),
        payerName: auth.payerName,
        state,
        submissionChannel: args.submissionChannel ?? "manual",
        aiUsed: ai.usedAi,
      }),
      recommendedAction:
        "Review the medical necessity draft and packet details before submission.",
      assignedRole: "therapist",
      dueAt: now + 48 * 60 * 60 * 1000,
      sourceAlertRef: `priorAuthPackets:${String(packetId)}`,
      createdAt: now,
    });
    await ctx.db.patch(packetId, { escalationId, updatedAt: now });

    await ctx.scheduler.runAfter(
      0,
      internal.authorizationBot.internalGeneratePacketPdf,
      { packetId },
    );
    return { packetId };
  },
});

export const listPacketsForStaff = query({
  args: { actorClerkUserId: v.string(), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const limit = Math.max(1, Math.min(200, Math.floor(args.limit ?? 50)));
    const rows = await ctx.db
      .query("priorAuthPackets")
      .withIndex("by_created_at")
      .order("desc")
      .take(limit);
    return rows;
  },
});

export const getPacketPdfDownloadUrlWithAudit = mutation({
  args: {
    actorClerkUserId: v.string(),
    fileAssetId: v.id("fileAssets"),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);

    const asset = await ctx.db.get(args.fileAssetId);
    if (!asset || !asset.storageId) return null;
    if (asset.fileKind !== "prior_auth_packet") {
      throw new ConvexError("Not authorized.");
    }

    const now = Date.now();
    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "prior_auth_packet.downloaded",
      resourceType: "fileAsset",
      resourceId: String(asset._id),
      metadata: JSON.stringify({
        ownerType: asset.ownerType,
        ownerId: asset.ownerId,
        fileKind: asset.fileKind,
      }).slice(0, 5000),
      createdAt: now,
    });

    return await ctx.storage.getUrl(asset.storageId);
  },
});

export const updatePacketDraft = mutation({
  args: {
    actorClerkUserId: v.string(),
    packetId: v.id("priorAuthPackets"),
    medicalNecessityText: v.string(),
    payerPortalUrl: v.optional(v.union(v.string(), v.null())),
    submissionChannel: v.optional(
      v.union(v.literal("fax"), v.literal("portal"), v.literal("manual")),
    ),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const packet = await ctx.db.get(args.packetId);
    if (!packet) throw new ConvexError("Packet not found.");
    const now = Date.now();
    await ctx.db.patch(packet._id, {
      encryptedMedicalNecessityDraft: encryptField(
        args.medicalNecessityText.trim().slice(0, 5000),
      ),
      payerPortalUrl:
        args.payerPortalUrl === undefined
          ? packet.payerPortalUrl
          : (args.payerPortalUrl ?? null),
      submissionChannel: args.submissionChannel ?? packet.submissionChannel,
      updatedByClerkUserId: args.actorClerkUserId,
      updatedAt: now,
    });
    await ctx.scheduler.runAfter(
      0,
      internal.authorizationBot.internalGeneratePacketPdf,
      { packetId: packet._id },
    );
    return { ok: true };
  },
});

export const markPacketSubmitted = mutation({
  args: {
    actorClerkUserId: v.string(),
    packetId: v.id("priorAuthPackets"),
    submissionMethod: v.union(
      v.literal("fax"),
      v.literal("portal"),
      v.literal("manual"),
    ),
    referenceNumber: v.optional(v.string()),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const packet = await ctx.db.get(args.packetId);
    if (!packet) throw new ConvexError("Packet not found.");
    const now = Date.now();
    await ctx.db.patch(packet._id, {
      status: "submitted",
      submissionChannel: args.submissionMethod,
      submissionReference: args.referenceNumber?.trim().slice(0, 120) ?? null,
      submittedAt: now,
      updatedByClerkUserId: args.actorClerkUserId,
      updatedAt: now,
    });
    await ctx.db.insert("priorAuthPacketEvents", {
      packetId: packet._id,
      actorClerkUserId: args.actorClerkUserId,
      eventType: "submitted",
      note: args.note?.trim().slice(0, 2000) ?? null,
      createdAt: now,
    });
    await closeAgentEscalation(ctx, {
      escalationId: packet.escalationId,
      actorClerkUserId: args.actorClerkUserId,
      resolutionNote: "Prior authorization packet submitted after review.",
      closedAt: now,
    });
    return { ok: true };
  },
});

export const markPacketOutcome = mutation({
  args: {
    actorClerkUserId: v.string(),
    packetId: v.id("priorAuthPackets"),
    outcome: v.union(
      v.literal("approved"),
      v.literal("denied"),
      v.literal("partial"),
    ),
    denialReason: v.optional(v.string()),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const packet = await ctx.db.get(args.packetId);
    if (!packet) throw new ConvexError("Packet not found.");
    const now = Date.now();
    await ctx.db.patch(packet._id, {
      status: "decided",
      outcome: args.outcome,
      denialReason: args.denialReason?.trim().slice(0, 5000) ?? null,
      decidedAt: now,
      updatedByClerkUserId: args.actorClerkUserId,
      updatedAt: now,
    });
    await ctx.db.insert("priorAuthPacketEvents", {
      packetId: packet._id,
      actorClerkUserId: args.actorClerkUserId,
      eventType: "decided",
      note: args.note?.trim().slice(0, 2000) ?? null,
      createdAt: now,
    });
    return { ok: true };
  },
});

export const internalGeneratePacketPdf = internalAction({
  args: { packetId: v.id("priorAuthPackets") },
  handler: async (ctx, args) => {
    // Generate the PDF in the app runtime (Next.js) and upload via a URL.
    // This keeps Convex lightweight and avoids bundling heavy PDF libs inside Convex.
    // We still store the PDF in Convex file storage (via upload URL).
    const packet = await ctx.runQuery(
      internal.authorizationBot.internalLoadPacket,
      {
        packetId: args.packetId,
      },
    );
    if (!packet) return;

    const uploadUrl = await ctx.runMutation(
      internal.authorizationBot.internalGenerateUploadUrl,
      {},
    );

    const plaintext = decryptField(packet.encryptedMedicalNecessityDraft) ?? "";
    const pdfPayload = {
      packetId: String(packet._id),
      patientId: String(packet.patientId),
      payerName: packet.payerName,
      state: packet.state,
      serviceTypes: packet.authorization?.serviceTypes ?? [],
      authorizedUnits: packet.authorization?.authorizedUnits ?? null,
      startDateIso: packet.authorization?.startDateIso ?? null,
      endDateIso: packet.authorization?.endDateIso ?? null,
      medicalNecessity: plaintext,
      generatedAt: Date.now(),
    };

    const resp = await fetch(
      `${process.env.APP_BASE_URL ?? "http://localhost:3000"}/api/staff/authorization-bot/packet-pdf`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          // Shared secret to avoid unauthenticated packet generation.
          "x-internal-job-key": process.env.CONVEX_INTERNAL_JOB_KEY ?? "",
        },
        body: JSON.stringify(pdfPayload),
      },
    );
    if (!resp.ok) {
      await ctx.runMutation(internal.authorizationBot.internalMarkPdfFailed, {
        packetId: packet._id,
        error: `pdf_gen_failed_${resp.status}`,
      });
      return;
    }

    const pdfBytes = new Uint8Array(await resp.arrayBuffer());
    const up = await fetch(uploadUrl, {
      method: "POST",
      headers: { "Content-Type": "application/pdf" },
      body: pdfBytes,
    });
    if (!up.ok) {
      await ctx.runMutation(internal.authorizationBot.internalMarkPdfFailed, {
        packetId: packet._id,
        error: `upload_failed_${up.status}`,
      });
      return;
    }

    const json = (await up.json()) as { storageId?: string };
    if (!json.storageId) {
      await ctx.runMutation(internal.authorizationBot.internalMarkPdfFailed, {
        packetId: packet._id,
        error: "missing_storageId",
      });
      return;
    }

    await ctx.runMutation(internal.authorizationBot.internalAttachPdf, {
      packetId: packet._id,
      storageId: json.storageId,
    });
  },
});

export const internalFollowUpNoResponse = internalAction({
  args: {},
  handler: async (ctx) => {
    if (
      !process.env.CONVEX_INTERNAL_JOB_KEY ||
      process.env.CONVEX_INTERNAL_JOB_KEY.includes("<")
    )
      return;

    const now = Date.now();
    const cutoff = now - 7 * 24 * 60 * 60 * 1000;

    const pending = await ctx.runQuery(
      internal.authorizationBot.internalListSubmittedNeedingFollowUp,
      {
        cutoffUtcMs: cutoff,
      },
    );
    for (const packet of pending) {
      await ctx.runMutation(internal.authorizationBot.internalRecordFollowUp, {
        packetId: packet._id,
      });
    }
  },
});

export const internalLoadPacket = internalQuery({
  args: { packetId: v.id("priorAuthPackets") },
  handler: async (ctx, args) => {
    const packet = await ctx.db.get(args.packetId);
    if (!packet) return null;
    const authorization = await ctx.db.get(packet.authorizationId);
    return { ...packet, authorization };
  },
});

export const internalGenerateUploadUrl = internalMutation({
  args: {},
  handler: async (ctx) => {
    return await ctx.storage.generateUploadUrl();
  },
});

export const internalMarkPdfFailed = internalMutation({
  args: { packetId: v.id("priorAuthPackets"), error: v.string() },
  handler: async (ctx, args) => {
    const now = Date.now();
    await ctx.db.patch(args.packetId, {
      pdfStorageId: null,
      packetFileAssetId: null,
      pdfError: args.error.slice(0, 500),
      updatedAt: now,
    });
  },
});

export const internalAttachPdf = internalMutation({
  args: { packetId: v.id("priorAuthPackets"), storageId: v.string() },
  handler: async (ctx, args) => {
    const packet = await ctx.db.get(args.packetId);
    if (!packet) return;
    const now = Date.now();
    const storageId = args.storageId as Id<"_storage">;
    const assetId = await ctx.db.insert("fileAssets", {
      storageId,
      ownerType: "patient",
      ownerId: String(packet.patientId),
      fileKind: "prior_auth_packet",
      displayName: `Prior auth packet - ${packet.payerName} - ${DateTime.fromMillis(
        now,
      )
        .toUTC()
        .toISODate()}`,
      contentType: "application/pdf",
      createdAt: now,
    });
    await ctx.db.patch(packet._id, {
      pdfStorageId: storageId,
      packetFileAssetId: assetId,
      pdfError: null,
      updatedAt: now,
    });
  },
});

export const internalListSubmittedNeedingFollowUp = internalQuery({
  args: { cutoffUtcMs: v.number() },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("priorAuthPackets")
      .withIndex("by_status_updatedAt", (q) => q.eq("status", "submitted"))
      .order("asc")
      .take(500);
    return rows.filter(
      (r) =>
        (r.submittedAt ?? 0) > 0 &&
        (r.submittedAt ?? 0) < args.cutoffUtcMs &&
        (r.lastFollowUpAt ?? 0) < (r.submittedAt ?? 0),
    );
  },
});

export const internalRecordFollowUp = internalMutation({
  args: { packetId: v.id("priorAuthPackets") },
  handler: async (ctx, args) => {
    const packet = await ctx.db.get(args.packetId);
    if (!packet) return;
    const now = Date.now();
    await ctx.db.patch(packet._id, { lastFollowUpAt: now, updatedAt: now });
    await ctx.db.insert("priorAuthPacketEvents", {
      packetId: packet._id,
      actorClerkUserId: "system",
      eventType: "follow_up_sent",
      note: "Automated follow-up reminder (no response after 7 days).",
      createdAt: now,
    });
  },
});
