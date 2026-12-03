import { ConvexError, v } from "convex/values";

import { type Id } from "./_generated/dataModel";

import {
  action,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { internal } from "./_generated/api";
import { PHI_PREAMBLE, instrumentedMessage } from "../lib/anthropic";
import {
  buildUserContent,
  PROMPT_KEY,
  PROMPT_MODEL,
  PROMPT_VERSION,
  SYSTEM_PROMPT,
} from "../lib/anthropic/intake/presenting-concern-summary";
import { createAgentEscalation } from "./agentEscalationHelpers";
import { resolvePatientIdForActor } from "./patientAccess";

const priorTherapy = v.union(
  v.literal("yes"),
  v.literal("no"),
  v.literal("not_sure"),
  v.literal("prefer_not_to_say"),
);

const therapistGenderPreference = v.union(
  v.literal("no_preference"),
  v.literal("woman"),
  v.literal("man"),
  v.literal("nonbinary"),
  v.literal("self_describe"),
);

const encryptedIntakeFields = v.object({
  encryptedWhatBringsYouHere: v.optional(v.string()),
  encryptedPriorTherapyDetails: v.optional(v.string()),
  encryptedCurrentMedications: v.optional(v.string()),
  encryptedEmergencyContactName: v.optional(v.string()),
  encryptedEmergencyContactPhone: v.optional(v.string()),
  encryptedEmergencyContactRelationship: v.optional(v.string()),
  encryptedTherapistGenderSelfDescribe: v.optional(v.string()),
  encryptedClinicalSummary: v.optional(v.string()),
});

const appRole = v.union(
  v.literal("patient"),
  v.literal("therapist"),
  v.literal("supervisor"),
  v.literal("admin"),
);

const summaryInput = v.object({
  whatBringsYouHere: v.optional(v.string()),
  symptoms: v.array(v.string()),
  priorTherapy: v.optional(priorTherapy),
  priorTherapyDetails: v.optional(v.string()),
  currentMedications: v.optional(v.string()),
  therapistGenderPreference,
  therapistGenderSelfDescribe: v.optional(v.string()),
  preferredLanguages: v.array(v.string()),
  specialtyInterests: v.array(v.string()),
});

function isStaff(role: "patient" | "therapist" | "supervisor" | "admin") {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

async function getAppUser(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

async function findLatestByClerkUserId(
  ctx: QueryCtx | MutationCtx,
  patientId: Id<"patients">,
) {
  return await ctx.db
    .query("intakeResponses")
    .withIndex("by_patient", (q) => q.eq("patientId", patientId))
    .unique();
}

async function audit(
  ctx: MutationCtx,
  actorId: string,
  action: string,
  resourceId: string,
  metadata: Record<string, unknown>,
) {
  await ctx.db.insert("auditEvents", {
    actorId,
    action,
    resourceType: "intakeResponse",
    resourceId,
    metadata: JSON.stringify(metadata),
    createdAt: Date.now(),
  });
}

function tokenHash(seed: string) {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

function classifyRisk(args: {
  text?: string;
  symptoms: string[];
}): { riskLevel: "green" | "yellow" | "red"; signals: string[] } {
  const haystack = `${args.text ?? ""} ${args.symptoms.join(" ")}`.toLowerCase();
  const redTerms = [
    "suicide",
    "kill myself",
    "end my life",
    "hurt myself",
    "hurt someone",
    "overdose",
  ];
  const red = redTerms.filter((term) => haystack.includes(term));
  if (red.length) return { riskLevel: "red", signals: red };

  const yellowTerms = ["self harm", "unsafe", "crisis", "panic", "hopeless"];
  const yellow = yellowTerms.filter((term) => haystack.includes(term));
  if (yellow.length) return { riskLevel: "yellow", signals: yellow };

  return { riskLevel: "green", signals: [] };
}

async function upsertIntakeSession(
  ctx: MutationCtx,
  args: {
    patientId: Id<"patients">;
    clerkUserId: string;
    stepKey: string;
    answerJson: string;
    completed: boolean;
    riskLevel: "green" | "yellow" | "red";
    riskSignals: string[];
  },
) {
  const now = Date.now();
  const existing = (
    await ctx.db
      .query("intakeSessions")
      .withIndex("by_patient_activity", (q) => q.eq("patientId", args.patientId))
      .order("desc")
      .take(1)
  )[0];

  const status =
    args.riskLevel === "red"
      ? ("escalated" as const)
      : args.completed
        ? ("completed" as const)
        : existing?.status === "escalated"
          ? ("escalated" as const)
          : ("started" as const);

  const sessionId =
    existing?._id ??
    (await ctx.db.insert("intakeSessions", {
      patientId: args.patientId,
      status,
      currentStepKey: args.stepKey,
      channelStarted: "web",
      resumeTokenHash: tokenHash(`${args.patientId}:${args.clerkUserId}:${now}`),
      lastActivityAt: now,
      completedAt: args.completed ? now : undefined,
      riskLevel: args.riskLevel,
      createdAt: now,
    }));

  if (existing) {
    await ctx.db.patch(existing._id, {
      status,
      currentStepKey: args.stepKey,
      lastActivityAt: now,
      completedAt: args.completed ? (existing.completedAt ?? now) : existing.completedAt,
      riskLevel: args.riskLevel,
    });
  }

  await ctx.db.insert("intakeSteps", {
    sessionId,
    stepKey: args.stepKey,
    answerJson: args.answerJson.slice(0, 15000),
    validationStatus: args.riskLevel === "red" ? "needs_review" : "valid",
    modelUsed: "heuristic+routing",
    confidence: args.riskLevel === "green" ? 0.8 : 0.7,
    submittedAt: now,
  });

  let escalationId = existing?.escalationId;
  if (args.riskLevel !== "green" && !escalationId) {
    escalationId = await createAgentEscalation(ctx, {
      workerSlug: "iris",
      workflowKey: "intake.risk_routing",
      entityType: "intakeSession",
      entityId: String(sessionId),
      riskClass: "clinical",
      urgency: args.riskLevel === "red" ? "urgent" : "same_day",
      summary:
        args.riskLevel === "red"
          ? "Intake step contains red risk language"
          : "Intake step needs same-day clinical review",
      evidenceJson: JSON.stringify({
        intakeSessionId: String(sessionId),
        patientId: String(args.patientId),
        stepKey: args.stepKey,
        riskLevel: args.riskLevel,
        riskSignals: args.riskSignals,
      }),
      recommendedAction:
        args.riskLevel === "red"
          ? "Pause normal intake and contact the patient using the clinic crisis protocol."
          : "Review intake risk language and decide whether outreach is needed today.",
      assignedRole: "supervisor",
      dueAt:
        args.riskLevel === "red"
          ? now + 15 * 60 * 1000
          : now + 24 * 60 * 60 * 1000,
      sourceAlertRef: `intakeSessions:${String(sessionId)}`,
      createdAt: now,
    });
    await ctx.db.patch(sessionId, { status: "escalated", escalationId });
  }

  return { sessionId, escalationId };
}

async function writeCompletionFacts(
  ctx: MutationCtx,
  patientId: Id<"patients">,
  args: {
    preferredLanguages: string[];
    specialtyInterests: string[];
    symptoms: string[];
  },
) {
  const now = Date.now();
  const facts = [
    ["preferred_languages", args.preferredLanguages.join(", ")],
    ["specialty_interests", args.specialtyInterests.join(", ")],
    ["intake_symptom_count", String(args.symptoms.length)],
  ].filter(([, value]) => value);

  for (const [factKey, factValue] of facts) {
    await ctx.db.insert("memorySemantic", {
      entityType: "patient",
      entityId: String(patientId),
      factKey,
      factValue,
      confidence: 1,
      source: "human:intake",
      status: "active",
      createdAt: now,
      updatedAt: now,
    });
  }
}

export const generatePresentingConcernSummary = action({
  args: {
    actorClerkUserId: v.string(),
    patientId: v.optional(v.id("patients")),
    data: summaryInput,
    fallback: v.string(),
  },
  handler: async (ctx, args): Promise<{ summary: string; status: "generated" | "fallback" }> => {
    const result = await instrumentedMessage({
      workerSlug: "iris",
      workflowKey: "intake.presenting_concern_summary",
      promptKey: PROMPT_KEY,
      promptVersion: PROMPT_VERSION,
      model: PROMPT_MODEL,
      systemPrompt: `${PHI_PREAMBLE}\n\n${SYSTEM_PROMPT}`,
      userContent: buildUserContent(args.data),
      maxTokens: 500,
      temperature: 0.2,
      entityType: args.patientId ? "patient" : "intake",
      entityId: args.patientId ? String(args.patientId) : args.actorClerkUserId,
      logAction: async (input) =>
        await ctx.runMutation(internal.agentActions.logAction, input),
    });

    const summary = result.text.trim();
    if (!summary) {
      return { summary: args.fallback, status: "fallback" };
    }

    return { summary: summary.slice(0, 2500), status: "generated" };
  },
});

export const getMine = query({
  args: {
    clerkUserId: v.string(),
    targetPatientId: v.optional(v.id("patients")),
  },
  handler: async (ctx, args) => {
    const context = await resolvePatientIdForActor(
      ctx,
      args.clerkUserId,
      args.targetPatientId,
    );

    if (!context.patientId) {
      return null;
    }

    return await findLatestByClerkUserId(ctx, context.patientId);
  },
});

export const saveMine = mutation({
  args: {
    clerkUserId: v.string(),
    targetPatientId: v.optional(v.id("patients")),
    encryptedFields: encryptedIntakeFields,
    symptoms: v.array(v.string()),
    priorTherapy: v.optional(priorTherapy),
    therapistGenderPreference,
    preferredLanguages: v.array(v.string()),
    specialtyInterests: v.array(v.string()),
    intakeStep: v.number(),
    completed: v.boolean(),
    savedForLater: v.boolean(),
    durationMs: v.optional(v.number()),
    riskText: v.optional(v.string()),
    summaryStatus: v.optional(
      v.union(
        v.literal("pending"),
        v.literal("generated"),
        v.literal("fallback"),
        v.literal("failed"),
      ),
    ),
  },
  handler: async (ctx, args) => {
    const context = await resolvePatientIdForActor(
      ctx,
      args.clerkUserId,
      args.targetPatientId,
      { createIfMissing: true },
    );

    if (!context.patientId) {
      throw new Error("Unable to create patient record.");
    }

    const patientId = context.patientId;
    const now = Date.now();
    const existing = await findLatestByClerkUserId(ctx, patientId);
    const patch = {
      ...args.encryptedFields,
      symptoms: args.symptoms,
      priorTherapy: args.priorTherapy,
      therapistGenderPreference: args.therapistGenderPreference,
      preferredLanguages: args.preferredLanguages,
      specialtyInterests: args.specialtyInterests,
      intakeStep: args.intakeStep,
      status: args.completed ? ("submitted" as const) : ("draft" as const),
      savedForLaterAt: args.savedForLater ? now : undefined,
      submittedAt: args.completed ? now : undefined,
      durationMs: args.durationMs,
      summaryStatus: args.summaryStatus,
      updatedAt: now,
    };

    let intakeResponseId;

    if (existing) {
      intakeResponseId = existing._id;
      await ctx.db.patch(existing._id, patch);
    } else {
      intakeResponseId = await ctx.db.insert("intakeResponses", {
        clerkUserId: args.clerkUserId,
        patientId,
        ...patch,
        createdAt: now,
      });
    }

    await audit(
      ctx,
      args.clerkUserId,
      "intake.presenting_concerns.saved",
      intakeResponseId,
      {
        completed: args.completed,
        savedForLater: args.savedForLater,
        intakeStep: args.intakeStep,
        symptomCount: args.symptoms.length,
        specialtyInterestCount: args.specialtyInterests.length,
        durationMs: args.durationMs ?? null,
        summaryStatus: args.summaryStatus ?? null,
      },
    );

    const risk = classifyRisk({
      text: args.riskText,
      symptoms: args.symptoms,
    });
    const intakeSession = await upsertIntakeSession(ctx, {
      patientId,
      clerkUserId: args.clerkUserId,
      stepKey: `presenting_concerns:${args.intakeStep}`,
      answerJson: JSON.stringify({
        symptomCount: args.symptoms.length,
        specialtyInterestCount: args.specialtyInterests.length,
        completed: args.completed,
        savedForLater: args.savedForLater,
      }),
      completed: args.completed,
      riskLevel: risk.riskLevel,
      riskSignals: risk.signals,
    });

    if (args.completed) {
      await writeCompletionFacts(ctx, patientId, {
        preferredLanguages: args.preferredLanguages,
        specialtyInterests: args.specialtyInterests,
        symptoms: args.symptoms,
      });
    }

    await ctx.db.insert("agentActions", {
      workerSlug: "iris",
      workflowKey: "intake.step_saved",
      actionType: "write",
      toolSlug: "score_phq9",
      costCents: 0,
      outcome: intakeSession.escalationId ? "escalated" : "ok",
      entityType: "intakeSession",
      entityId: String(intakeSession.sessionId),
      escalationId: intakeSession.escalationId,
      outputSummary: args.completed
        ? "Intake session completed."
        : "Intake step saved.",
      createdAt: now,
    });

    return await ctx.db.get(intakeResponseId);
  },
});

export const listStalledIntakes = query({
  args: {
    actorClerkUserId: v.string(),
    status: v.optional(
      v.union(
        v.literal("started"),
        v.literal("abandoned"),
        v.literal("completed"),
        v.literal("escalated"),
      ),
    ),
    devRole: v.optional(appRole),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    const role = args.devRole ?? actor?.role;
    if (!actor || actor.deletedAt || !role || !isStaff(role)) {
      throw new ConvexError("Not authorized.");
    }

    const status = args.status ?? "started";
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    const rows = await ctx.db
      .query("intakeSessions")
      .withIndex("by_status_activity", (q) =>
        q.eq("status", status).lte("lastActivityAt", cutoff),
      )
      .order("desc")
      .take(100);

    return await Promise.all(
      rows.map(async (session) => {
        const patient = session.patientId ? await ctx.db.get(session.patientId) : null;
        const lead = session.leadId ? await ctx.db.get(session.leadId) : null;
        return {
          ...session,
          patientDisplayName: patient?.displayName ?? null,
          leadPhone: lead?.phone ?? null,
        };
      }),
    );
  },
});
