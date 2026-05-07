import { ConvexError, v } from "convex/values";
import {
  action,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";
type Axis = "primary" | "secondary" | "tertiary";

function isStaff(role: AppRole) {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

async function getAppUser(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

async function resolveTherapistIdForActor(
  ctx: QueryCtx | MutationCtx,
  clerkUserId: string,
) {
  const user = await getAppUser(ctx, clerkUserId);
  if (!user || user.deletedAt) return null;
  if (!isStaff(user.role as AppRole)) return null;

  const byClerk = await ctx.db
    .query("therapists")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
  if (byClerk) return { role: user.role as AppRole, therapistId: byClerk._id };

  if (user.email) {
    const byEmail = await ctx.db
      .query("therapists")
      .withIndex("by_email", (q) => q.eq("email", user.email ?? ""))
      .unique();
    if (byEmail)
      return { role: user.role as AppRole, therapistId: byEmail._id };
  }
  return { role: user.role as AppRole, therapistId: null };
}

function clamp(s: string | undefined, max: number) {
  const t = (s ?? "").trim();
  if (!t) return undefined;
  return t.slice(0, max);
}

export const listForPatient = query({
  args: { actorClerkUserId: v.string(), patientId: v.id("patients") },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];
    if (!isStaff(actor.role as AppRole)) return [];

    const rows = await ctx.db
      .query("patientDiagnoses")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .order("desc")
      .take(200);

    return rows.map((r) => ({
      diagnosisId: r._id,
      axis: r.axis,
      status: r.status,
      icd10Code: r.icd10Code,
      icd10Title: r.icd10Title,
      onsetDate: r.onsetDate ?? null,
      endDate: r.endDate ?? null,
      noteId: r.noteId ?? null,
      sessionId: r.sessionId ?? null,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }));
  },
});

export const addDiagnosis = mutation({
  args: {
    actorClerkUserId: v.string(),
    patientId: v.id("patients"),
    axis: v.union(
      v.literal("primary"),
      v.literal("secondary"),
      v.literal("tertiary"),
    ),
    status: v.union(
      v.literal("active"),
      v.literal("ruled_out"),
      v.literal("resolved"),
    ),
    icd10Code: v.string(),
    icd10Title: v.string(),
    onsetDate: v.optional(v.string()),
    endDate: v.optional(v.string()),
    noteId: v.optional(v.id("notes")),
    sessionId: v.optional(v.id("sessions")),
    rationale: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const resolved = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    const therapistId = resolved?.therapistId;
    if (!therapistId) throw new ConvexError("Not authorized.");

    const now = Date.now();
    const id = await ctx.db.insert("patientDiagnoses", {
      patientId: args.patientId,
      therapistId,
      recordedByClerkUserId: args.actorClerkUserId,
      axis: args.axis,
      status: args.status,
      icd10Code: args.icd10Code.trim().slice(0, 20),
      icd10Title: args.icd10Title.trim().slice(0, 120),
      onsetDate: clamp(args.onsetDate, 16),
      endDate: clamp(args.endDate, 16),
      noteId: args.noteId,
      sessionId: args.sessionId,
      rationale: clamp(args.rationale, 2000),
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "diagnosis.added",
      resourceType: "patientDiagnosis",
      resourceId: String(id),
      metadata: JSON.stringify({
        patientId: String(args.patientId),
        code: args.icd10Code,
        axis: args.axis,
        status: args.status,
      }).slice(0, 5000),
      createdAt: now,
    });

    return id;
  },
});

const SUGGEST_PROMPT_VERSION = "icd10_suggest_v1_2026-05-07";

export const suggestForNote = action({
  args: { actorClerkUserId: v.string(), noteId: v.id("notes") },
  handler: async (
    ctx,
    args,
  ): Promise<{
    suggestionId: Id<"diagnosisSuggestions">;
    suggestions: Array<{
      code: string;
      title: string;
      axis: Axis;
      reasoning: string;
      evidence: string[];
      confidence: number;
    }>;
  }> => {
    const role = await ctx.runQuery(api.auth.currentRole, {
      clerkUserId: args.actorClerkUserId,
    });
    if (
      !role ||
      (role !== "therapist" && role !== "supervisor" && role !== "admin")
    )
      throw new ConvexError("Not authorized.");

    const expected = process.env.CONVEX_INTERNAL_JOB_KEY;
    if (!expected) throw new ConvexError("Missing internal job key.");

    const note = await ctx.runQuery(api.structuredNotes._noteInternal, {
      noteId: args.noteId,
      internalJobKey: expected,
    });
    if (!note) throw new ConvexError("Not found.");

    if (role === "therapist") {
      const mine = await ctx.runQuery(
        api.structuredNotes._isTherapistOwnerInternal,
        {
          noteId: args.noteId,
          clerkUserId: args.actorClerkUserId,
          internalJobKey: expected,
        },
      );
      if (!mine) throw new ConvexError("Not authorized.");
    }

    const noteFull: {
      noteId: Id<"notes">;
      sessionId: Id<"sessions">;
      patientId: Id<"patients">;
      therapistId: Id<"therapists">;
      template: "soap" | "dap" | "birp";
      fields: Record<string, string>;
    } = await ctx.runQuery(api.structuredNotes.getNote, {
      actorClerkUserId: args.actorClerkUserId,
      noteId: args.noteId,
    });
    const fields = noteFull.fields ?? {};

    const screenings = await ctx.runQuery(
      api.diagnoses._recentScreeningsInternal,
      { patientId: noteFull.patientId, internalJobKey: expected },
    );
    const prior = await ctx.runQuery(api.diagnoses._priorDiagnosesInternal, {
      patientId: noteFull.patientId,
      internalJobKey: expected,
    });

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) throw new ConvexError("Missing ANTHROPIC_API_KEY.");
    const model =
      process.env.ANTHROPIC_DIAGNOSIS_MODEL ?? "claude-3-5-sonnet-latest";

    const system =
      "You are a clinical coding assistant suggesting ICD-10 diagnosis codes for behavioral health.\n" +
      "Hard rules:\n" +
      "- Use only evidence present in note text and screening scores provided.\n" +
      "- Do not invent symptoms, durations, or criteria.\n" +
      "- Do not claim DSM-5-TR criteria verbatim. Instead provide short, plain-language rationale.\n" +
      "- Return suggestions as decision support; therapist must confirm.\n\n" +
      "Output strict JSON only.\n";

    const user =
      "Return JSON shaped like:\n" +
      '{ "suggestions": [\n' +
      '  {"code":"F41.1","title":"...","axis":"primary|secondary|tertiary","reasoning":"...","evidence":["..."],"confidence":0.0}\n' +
      "] }\n\n" +
      "Note content (structured fields):\n" +
      JSON.stringify(fields).slice(0, 14000) +
      "\n\nRecent screenings:\n" +
      JSON.stringify(screenings).slice(0, 4000) +
      "\n\nPrior diagnoses:\n" +
      JSON.stringify(prior).slice(0, 4000);

    const resp = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "anthropic-version": "2023-06-01",
        "x-api-key": apiKey,
      },
      body: JSON.stringify({
        model,
        max_tokens: 900,
        temperature: 0.2,
        system,
        messages: [{ role: "user", content: user }],
      }),
    });
    if (!resp.ok) throw new ConvexError("Diagnosis suggestion failed.");

    type AnthropicText = { type: "text"; text: string };
    type AnthropicResp = { content?: AnthropicText[] };
    const body = (await resp.json()) as AnthropicResp;
    const text =
      body.content
        ?.map((p) => p.text)
        .join("\n")
        .trim() ?? "";

    let parsed: unknown;
    try {
      parsed = JSON.parse(text) as unknown;
    } catch {
      throw new ConvexError("AI returned invalid JSON.");
    }
    const suggestions =
      typeof parsed === "object" && parsed !== null && "suggestions" in parsed
        ? ((parsed as { suggestions?: unknown }).suggestions as unknown)
        : [];

    const cleaned = Array.isArray(suggestions)
      ? suggestions
          .map((s) => {
            const obj =
              typeof s === "object" && s !== null
                ? (s as Record<string, unknown>)
                : {};
            const code =
              typeof obj.code === "string" ? obj.code.trim().slice(0, 20) : "";
            const title =
              typeof obj.title === "string"
                ? obj.title.trim().slice(0, 140)
                : "";
            const axis = (
              obj.axis === "secondary" || obj.axis === "tertiary"
                ? obj.axis
                : "primary"
            ) as Axis;
            const reasoning =
              typeof obj.reasoning === "string"
                ? obj.reasoning.trim().slice(0, 600)
                : "";
            const evidence = Array.isArray(obj.evidence)
              ? obj.evidence
                  .filter((e) => typeof e === "string")
                  .slice(0, 4)
                  .map((e) => String(e).slice(0, 240))
              : [];
            const confidence =
              typeof obj.confidence === "number"
                ? Math.max(0, Math.min(1, obj.confidence))
                : 0.4;
            return { code, title, axis, reasoning, evidence, confidence };
          })
          .filter((s) => s.code && s.title)
          .slice(0, 3)
      : [];

    const now = Date.now();
    const id: Id<"diagnosisSuggestions"> = await ctx.runMutation(
      api.diagnoses._saveSuggestionInternal,
      {
        internalJobKey: expected,
        noteId: args.noteId,
        sessionId: noteFull.sessionId,
        patientId: noteFull.patientId,
        therapistId: noteFull.therapistId,
        template: noteFull.template,
        model,
        promptVersion: SUGGEST_PROMPT_VERSION,
        suggestionsJson: JSON.stringify({ suggestions: cleaned }).slice(
          0,
          60_000,
        ),
        createdAt: now,
      },
    );

    return { suggestionId: id, suggestions: cleaned };
  },
});

export const _saveSuggestionInternal = mutation({
  args: {
    internalJobKey: v.string(),
    noteId: v.id("notes"),
    sessionId: v.id("sessions"),
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    template: v.union(v.literal("soap"), v.literal("dap"), v.literal("birp")),
    model: v.string(),
    promptVersion: v.string(),
    suggestionsJson: v.string(),
    createdAt: v.number(),
  },
  handler: async (ctx, args) => {
    const expected = process.env.CONVEX_INTERNAL_JOB_KEY;
    if (!expected || args.internalJobKey !== expected)
      throw new ConvexError("Not authorized.");
    return await ctx.db.insert("diagnosisSuggestions", {
      noteId: args.noteId,
      sessionId: args.sessionId,
      patientId: args.patientId,
      therapistId: args.therapistId,
      template: args.template,
      model: args.model.slice(0, 80),
      promptVersion: args.promptVersion.slice(0, 80),
      suggestionsJson: args.suggestionsJson.slice(0, 60_000),
      createdAt: args.createdAt,
    });
  },
});

export const _recentScreeningsInternal = query({
  args: { patientId: v.id("patients"), internalJobKey: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const expected = process.env.CONVEX_INTERNAL_JOB_KEY;
    if (!expected || !args.internalJobKey || args.internalJobKey !== expected)
      return [];
    const rows = await ctx.db
      .query("screenings")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .order("desc")
      .take(6);
    return rows.map((r) => ({
      type: r.screeningType,
      score: r.totalScore,
      severity: r.severity,
      completedAt: r.completedAt,
    }));
  },
});

export const _priorDiagnosesInternal = query({
  args: { patientId: v.id("patients"), internalJobKey: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const expected = process.env.CONVEX_INTERNAL_JOB_KEY;
    if (!expected || !args.internalJobKey || args.internalJobKey !== expected)
      return [];
    const rows = await ctx.db
      .query("patientDiagnoses")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .order("desc")
      .take(25);
    return rows.map((r) => ({
      code: r.icd10Code,
      title: r.icd10Title,
      axis: r.axis,
      status: r.status,
      onsetDate: r.onsetDate ?? null,
    }));
  },
});

export const acceptSuggestion = mutation({
  args: {
    actorClerkUserId: v.string(),
    suggestionId: v.id("diagnosisSuggestions"),
    diagnosesJson: v.string(),
    overrideUsed: v.boolean(),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const s = await ctx.db.get(args.suggestionId);
    if (!s) throw new ConvexError("Not found.");

    if (actor.role === "therapist") {
      const resolved = await resolveTherapistIdForActor(
        ctx,
        args.actorClerkUserId,
      );
      if (!resolved?.therapistId || resolved.therapistId !== s.therapistId)
        throw new ConvexError("Not authorized.");
    }

    const now = Date.now();
    await ctx.db.patch(s._id, {
      acceptedAt: now,
      acceptedByClerkUserId: args.actorClerkUserId,
      acceptedDiagnosesJson: args.diagnosesJson.slice(0, 60_000),
      overrideUsed: args.overrideUsed,
    });

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "diagnosis.suggestion_accepted",
      resourceType: "diagnosisSuggestion",
      resourceId: String(s._id),
      createdAt: now,
    });
  },
});
