import { ConvexError, v } from "convex/values";
import {
  action,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { api } from "./_generated/api";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";
type Template = "soap" | "dap" | "birp";
type VisitType = "initial" | "individual" | "family" | "group";
const AI_PROMPT_VERSION = "notes_ai_v1_2026-05-07";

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

function clampJson(value: unknown, maxLen: number) {
  const raw = JSON.stringify(value ?? {});
  return raw.length > maxLen ? raw.slice(0, maxLen) : raw;
}

function sectionKeys(template: Template) {
  if (template === "soap")
    return ["subjective", "objective", "assessment", "plan"] as const;
  if (template === "dap") return ["data", "assessment", "plan"] as const;
  return ["behavior", "intervention", "response", "plan"] as const;
}

function defaultTemplateFromSettings(args: {
  visitType: VisitType;
  settings: {
    noteTemplateInitial?: Template;
    noteTemplateIndividual?: Template;
    noteTemplateFamily?: Template;
    noteTemplateGroup?: Template;
  } | null;
}): Template {
  const s = args.settings ?? {};
  if (args.visitType === "initial")
    return (s.noteTemplateInitial as Template) ?? "soap";
  if (args.visitType === "family")
    return (s.noteTemplateFamily as Template) ?? "soap";
  if (args.visitType === "group")
    return (s.noteTemplateGroup as Template) ?? "dap";
  return (s.noteTemplateIndividual as Template) ?? "soap";
}

export const getOrCreateForSession = mutation({
  args: {
    actorClerkUserId: v.string(),
    sessionId: v.id("sessions"),
    noteType: v.optional(v.union(v.literal("progress"), v.literal("intake"))),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const session = await ctx.db.get(args.sessionId);
    if (!session) throw new ConvexError("Session not found.");

    if (actor.role === "therapist") {
      const resolved = await resolveTherapistIdForActor(
        ctx,
        args.actorClerkUserId,
      );
      if (
        !resolved?.therapistId ||
        resolved.therapistId !== session.therapistId
      )
        throw new ConvexError("Not authorized.");
    }

    const existing = await ctx.db
      .query("notes")
      .withIndex("by_session", (q) => q.eq("sessionId", session._id))
      .order("desc")
      .take(1);
    if (existing[0]) return existing[0]._id;

    const appt = await ctx.db.get(session.appointmentId);
    const visitType = (appt?.visitType ?? "individual") as VisitType;
    const settings = await ctx.db
      .query("userSettings")
      .withIndex("by_clerk_user_id", (q) =>
        q.eq("clerkUserId", args.actorClerkUserId),
      )
      .unique();
    const template = defaultTemplateFromSettings({ visitType, settings });

    const now = Date.now();
    const noteId = await ctx.db.insert("notes", {
      sessionId: session._id,
      patientId: session.patientId,
      therapistId: session.therapistId,
      noteType: args.noteType ?? "progress",
      template,
      status: "draft",
      createdByClerkUserId: args.actorClerkUserId,
      lastEditedByClerkUserId: args.actorClerkUserId,
      body: "",
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "note.created",
      resourceType: "note",
      resourceId: String(noteId),
      createdAt: now,
    });

    // Seed version 1 empty.
    const v1 = await ctx.db.insert("noteVersions", {
      noteId,
      sessionId: session._id,
      patientId: session.patientId,
      therapistId: session.therapistId,
      template,
      fieldsJson: JSON.stringify({}),
      version: 1,
      createdByClerkUserId: args.actorClerkUserId,
      createdAt: now,
    });
    await ctx.db.patch(noteId, { currentVersionId: v1, updatedAt: now });

    return noteId;
  },
});

export const generateAIDraft = action({
  args: { actorClerkUserId: v.string(), noteId: v.id("notes") },
  handler: async (
    ctx,
    args,
  ): Promise<{ noteVersionId: Id<"noteVersions"> }> => {
    const actor = await ctx.runQuery(api.auth.currentRole, {
      clerkUserId: args.actorClerkUserId,
    });
    if (
      !actor ||
      (actor !== "therapist" && actor !== "supervisor" && actor !== "admin")
    ) {
      throw new ConvexError("Not authorized.");
    }

    const note = await ctx.runQuery(api.structuredNotes._noteInternal, {
      noteId: args.noteId,
      internalJobKey: process.env.CONVEX_INTERNAL_JOB_KEY,
    });
    if (!note) throw new ConvexError("Not found.");

    // Therapist can only draft their own.
    if (actor === "therapist") {
      const mine = await ctx.runQuery(
        api.structuredNotes._isTherapistOwnerInternal,
        {
          noteId: args.noteId,
          clerkUserId: args.actorClerkUserId,
          internalJobKey: process.env.CONVEX_INTERNAL_JOB_KEY,
        },
      );
      if (!mine) throw new ConvexError("Not authorized.");
    }

    const segments = await ctx.runQuery(api.transcripts.listSegmentsInternal, {
      appointmentId: note.appointmentId,
      internalJobKey: process.env.CONVEX_INTERNAL_JOB_KEY,
    });
    const transcript = (segments ?? [])
      .map((s: { editedText?: string | undefined; text: string }) =>
        (s.editedText ?? s.text).trim(),
      )
      .filter(Boolean)
      .slice(-120)
      .join("\n")
      .slice(0, 14_000);

    if (!transcript) throw new ConvexError("No transcript available.");

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) throw new ConvexError("Missing ANTHROPIC_API_KEY.");
    const model =
      process.env.ANTHROPIC_NOTES_MODEL ?? "claude-3-5-sonnet-latest";

    const template = (note.template ?? "soap") as Template;
    const keys = sectionKeys(template);

    const system =
      "You are assisting a licensed therapist by drafting a clinical note from a session transcript.\n" +
      "Hard rules:\n" +
      "- Use ONLY information explicitly present in the transcript.\n" +
      "- Do NOT add diagnoses unless the therapist explicitly states them in the transcript.\n" +
      "- Do NOT add medications unless explicitly mentioned.\n" +
      "- Do NOT invent vitals, risk assessments, or clinical conclusions.\n" +
      "- If something is not in the transcript, leave it blank and set evidence to an empty array.\n" +
      "- Write concise, factual summaries. Avoid speculation.\n\n" +
      "Output format: strict JSON only, no markdown, no extra keys.\n";

    const user =
      `Template: ${template.toUpperCase()}\n` +
      `Sections: ${keys.join(", ")}\n\n` +
      "Return JSON shaped like:\n" +
      "{\n" +
      '  "sections": {\n' +
      keys
        .map((k) => `    "${k}": {"text": "...", "evidence": ["...","..."]}`)
        .join(",\n") +
      "\n  }\n" +
      "}\n\n" +
      "Transcript:\n" +
      transcript;

    const resp = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "anthropic-version": "2023-06-01",
        "x-api-key": apiKey,
      },
      body: JSON.stringify({
        model,
        max_tokens: 1400,
        temperature: 0.2,
        system,
        messages: [{ role: "user", content: user }],
      }),
    });
    if (!resp.ok) throw new ConvexError("AI note draft failed.");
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
    const sections =
      typeof parsed === "object" && parsed !== null && "sections" in parsed
        ? ((parsed as { sections?: Record<string, unknown> }).sections ?? {})
        : {};

    const outFields: Record<string, string> = {};
    const snippets: Record<string, string[]> = {};
    for (const k of keys) {
      const rawItem = (sections as Record<string, unknown>)[k];
      const item =
        typeof rawItem === "object" && rawItem !== null
          ? (rawItem as { text?: unknown; evidence?: unknown })
          : {};
      const t = typeof item.text === "string" ? item.text.trim() : "";
      outFields[k] = t.slice(0, 6000);
      const ev = Array.isArray(item.evidence)
        ? item.evidence
            .filter((e: unknown) => typeof e === "string")
            .slice(0, 5)
        : [];
      snippets[k] = ev.map((e: string) => String(e).slice(0, 280));
    }

    const now = Date.now();
    const result: { noteVersionId: Id<"noteVersions"> } = await ctx.runMutation(
      api.structuredNotes._applyAIDraft,
      {
        actorClerkUserId: args.actorClerkUserId,
        noteId: args.noteId,
        template,
        fields: outFields,
        aiModel: model,
        aiPromptVersion: AI_PROMPT_VERSION,
        aiSourceSnippetsJson: JSON.stringify(snippets).slice(0, 60_000),
        createdAt: now,
        internalJobKey: process.env.CONVEX_INTERNAL_JOB_KEY,
      },
    );

    return result;
  },
});

export const _applyAIDraft = mutation({
  args: {
    actorClerkUserId: v.string(),
    noteId: v.id("notes"),
    template: v.union(v.literal("soap"), v.literal("dap"), v.literal("birp")),
    fields: v.any(),
    aiModel: v.string(),
    aiPromptVersion: v.string(),
    aiSourceSnippetsJson: v.string(),
    createdAt: v.number(),
    internalJobKey: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const expected = process.env.CONVEX_INTERNAL_JOB_KEY;
    if (!expected || !args.internalJobKey || args.internalJobKey !== expected)
      throw new ConvexError("Not authorized.");

    const note = await ctx.db.get(args.noteId);
    if (!note) throw new ConvexError("Not found.");
    if (!note.currentVersionId) throw new ConvexError("No note content.");
    if (note.status === "signed_final")
      throw new ConvexError("Note is signed and final. Use amendment.");

    const current = await ctx.db.get(note.currentVersionId);
    const nextVersion = (current?.version ?? 0) + 1;
    const fieldsJson = clampJson(args.fields, 60_000);

    const versionId = await ctx.db.insert("noteVersions", {
      noteId: note._id,
      sessionId: note.sessionId,
      patientId: note.patientId,
      therapistId: note.therapistId,
      template: args.template,
      fieldsJson,
      origin: "ai",
      aiModel: args.aiModel.slice(0, 80),
      aiPromptVersion: args.aiPromptVersion.slice(0, 80),
      aiSourceSnippetsJson: args.aiSourceSnippetsJson.slice(0, 60_000),
      version: nextVersion,
      createdByClerkUserId: args.actorClerkUserId,
      createdAt: args.createdAt,
    });

    await ctx.db.patch(note._id, {
      template: args.template,
      currentVersionId: versionId,
      lastAiDraftVersionId: versionId,
      lastEditedByClerkUserId: args.actorClerkUserId,
      updatedAt: args.createdAt,
    });

    // Reset review state for this new version.
    const existing = await ctx.db
      .query("noteReviewStates")
      .withIndex("by_note_version", (q) =>
        q.eq("noteId", note._id).eq("noteVersionId", versionId),
      )
      .unique();
    if (!existing) {
      await ctx.db.insert("noteReviewStates", {
        noteId: note._id,
        noteVersionId: versionId,
        template: args.template,
        reviewedSections: [],
        aiDraftVersionId: versionId,
        createdAt: args.createdAt,
        updatedAt: args.createdAt,
      });
    }

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "note.ai_draft_generated",
      resourceType: "note",
      resourceId: String(note._id),
      metadata: JSON.stringify({
        version: nextVersion,
        template: args.template,
        model: args.aiModel,
      }).slice(0, 5000),
      createdAt: args.createdAt,
    });

    return { noteVersionId: versionId };
  },
});

export const _noteInternal = query({
  args: { noteId: v.id("notes"), internalJobKey: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const expected = process.env.CONVEX_INTERNAL_JOB_KEY;
    if (!expected || !args.internalJobKey || args.internalJobKey !== expected)
      return null;
    const note = await ctx.db.get(args.noteId);
    if (!note) return null;
    const session = await ctx.db.get(note.sessionId);
    if (!session) return null;
    return {
      noteId: note._id,
      template: note.template ?? "soap",
      appointmentId: session.appointmentId,
      therapistId: note.therapistId,
    };
  },
});

export const _isTherapistOwnerInternal = query({
  args: {
    noteId: v.id("notes"),
    clerkUserId: v.string(),
    internalJobKey: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const expected = process.env.CONVEX_INTERNAL_JOB_KEY;
    if (!expected || !args.internalJobKey || args.internalJobKey !== expected)
      return false;
    const note = await ctx.db.get(args.noteId);
    if (!note) return false;

    const resolved = await resolveTherapistIdForActor(ctx, args.clerkUserId);
    return Boolean(
      resolved?.therapistId && resolved.therapistId === note.therapistId,
    );
  },
});

export const getNote = query({
  args: { actorClerkUserId: v.string(), noteId: v.id("notes") },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const note = await ctx.db.get(args.noteId);
    if (!note) throw new ConvexError("Not found.");

    if (actor.role === "therapist") {
      const resolved = await resolveTherapistIdForActor(
        ctx,
        args.actorClerkUserId,
      );
      if (!resolved?.therapistId || resolved.therapistId !== note.therapistId)
        throw new ConvexError("Not authorized.");
    }

    const session = await ctx.db.get(note.sessionId);
    const patient = await ctx.db.get(note.patientId);

    const version = note.currentVersionId
      ? await ctx.db.get(note.currentVersionId)
      : null;
    const fields = version?.fieldsJson
      ? (JSON.parse(version.fieldsJson) as Record<string, string>)
      : {};
    const snippets =
      version?.aiSourceSnippetsJson && version.origin === "ai"
        ? (JSON.parse(version.aiSourceSnippetsJson) as Record<string, string[]>)
        : {};

    const review = version
      ? await ctx.db
          .query("noteReviewStates")
          .withIndex("by_note_version", (q) =>
            q.eq("noteId", note._id).eq("noteVersionId", version._id),
          )
          .unique()
      : null;
    const reviewedSections = review?.reviewedSections ?? [];

    return {
      noteId: note._id,
      sessionId: note.sessionId,
      appointmentId: session?.appointmentId ?? null,
      patientId: note.patientId,
      patientDisplayName: patient?.displayName ?? "Patient",
      therapistId: note.therapistId,
      template: (note.template ?? "soap") as Template,
      status: note.status,
      version: version?.version ?? 1,
      fields,
      aiDraft:
        version?.origin === "ai"
          ? {
              model: version.aiModel ?? null,
              promptVersion: version.aiPromptVersion ?? null,
            }
          : null,
      aiSnippets: snippets,
      reviewedSections,
      requiredSections: sectionKeys((note.template ?? "soap") as Template),
      createdAt: note.createdAt,
      updatedAt: note.updatedAt,
      signedAt: note.signedAt ?? null,
    };
  },
});

export const saveDraft = mutation({
  args: {
    actorClerkUserId: v.string(),
    noteId: v.id("notes"),
    template: v.union(v.literal("soap"), v.literal("dap"), v.literal("birp")),
    fields: v.any(),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const note = await ctx.db.get(args.noteId);
    if (!note) throw new ConvexError("Not found.");

    if (actor.role === "therapist") {
      const resolved = await resolveTherapistIdForActor(
        ctx,
        args.actorClerkUserId,
      );
      if (!resolved?.therapistId || resolved.therapistId !== note.therapistId)
        throw new ConvexError("Not authorized.");
    }

    if (note.status === "signed_final")
      throw new ConvexError("Note is signed and final. Use amendment.");

    const now = Date.now();
    const current = note.currentVersionId
      ? await ctx.db.get(note.currentVersionId)
      : null;
    const nextVersion = (current?.version ?? 0) + 1;

    const fieldsJson = clampJson(args.fields, 60_000);
    const versionId = await ctx.db.insert("noteVersions", {
      noteId: note._id,
      sessionId: note.sessionId,
      patientId: note.patientId,
      therapistId: note.therapistId,
      template: args.template,
      fieldsJson,
      origin: "human",
      version: nextVersion,
      createdByClerkUserId: args.actorClerkUserId,
      createdAt: now,
    });

    await ctx.db.patch(note._id, {
      template: args.template,
      currentVersionId: versionId,
      lastEditedByClerkUserId: args.actorClerkUserId,
      status:
        note.status === "awaiting_supervisor_review" ? "draft" : note.status,
      updatedAt: now,
    });

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "note.draft_saved",
      resourceType: "note",
      resourceId: String(note._id),
      metadata: JSON.stringify({
        version: nextVersion,
        template: args.template,
      }).slice(0, 5000),
      createdAt: now,
    });
  },
});

export const markSectionReviewed = mutation({
  args: {
    actorClerkUserId: v.string(),
    noteId: v.id("notes"),
    section: v.string(),
    reviewed: v.boolean(),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const note = await ctx.db.get(args.noteId);
    if (!note) throw new ConvexError("Not found.");
    if (!note.currentVersionId) throw new ConvexError("No note content.");

    if (actor.role === "therapist") {
      const resolved = await resolveTherapistIdForActor(
        ctx,
        args.actorClerkUserId,
      );
      if (!resolved?.therapistId || resolved.therapistId !== note.therapistId)
        throw new ConvexError("Not authorized.");
    }

    const version = await ctx.db.get(note.currentVersionId);
    if (!version) throw new ConvexError("Missing version.");
    const valid = new Set<string>(
      sectionKeys(version.template) as unknown as string[],
    );
    if (!valid.has(args.section)) throw new ConvexError("Invalid section.");

    const existing = await ctx.db
      .query("noteReviewStates")
      .withIndex("by_note_version", (q) =>
        q.eq("noteId", note._id).eq("noteVersionId", version._id),
      )
      .unique();

    const now = Date.now();
    const reviewed = new Set(
      (existing?.reviewedSections ?? []).map((s) => String(s)),
    );
    if (args.reviewed) reviewed.add(args.section);
    else reviewed.delete(args.section);

    if (existing) {
      await ctx.db.patch(existing._id, {
        reviewedSections: Array.from(reviewed),
        updatedAt: now,
      });
    } else {
      await ctx.db.insert("noteReviewStates", {
        noteId: note._id,
        noteVersionId: version._id,
        template: version.template,
        reviewedSections: Array.from(reviewed),
        aiDraftVersionId: note.lastAiDraftVersionId,
        createdAt: now,
        updatedAt: now,
      });
    }
  },
});

export const requestSupervisorReview = mutation({
  args: { actorClerkUserId: v.string(), noteId: v.id("notes") },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");
    if (actor.role !== "therapist")
      throw new ConvexError("Only therapists can request review.");

    const note = await ctx.db.get(args.noteId);
    if (!note) throw new ConvexError("Not found.");
    const resolved = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    if (!resolved?.therapistId || resolved.therapistId !== note.therapistId)
      throw new ConvexError("Not authorized.");
    if (note.status !== "draft") throw new ConvexError("Note must be draft.");
    if (!note.currentVersionId) throw new ConvexError("No note content.");

    const now = Date.now();
    // If clinician is an associate, create a supervision review record with designated supervisor.
    const therapist = await ctx.db.get(note.therapistId);
    const isAssociate =
      (therapist?.clinicianLevel ?? "licensed") === "associate";
    if (isAssociate) {
      if (!therapist?.supervisorTherapistId)
        throw new ConvexError(
          "No designated supervisor set for this clinician.",
        );
      await ctx.runMutation(api.supervision._createForNote, {
        actorClerkUserId: args.actorClerkUserId,
        noteId: note._id,
        noteVersionId: note.currentVersionId,
      });
    } else {
      await ctx.db.patch(note._id, {
        status: "awaiting_supervisor_review",
        updatedAt: now,
      });
    }
    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "note.review_requested",
      resourceType: "note",
      resourceId: String(note._id),
      createdAt: now,
    });
  },
});

export const signFinal = mutation({
  args: { actorClerkUserId: v.string(), noteId: v.id("notes") },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const note = await ctx.db.get(args.noteId);
    if (!note) throw new ConvexError("Not found.");

    // Therapist can sign their own; supervisors/admins can sign too (policy can tighten later).
    if (actor.role === "therapist") {
      const resolved = await resolveTherapistIdForActor(
        ctx,
        args.actorClerkUserId,
      );
      if (!resolved?.therapistId || resolved.therapistId !== note.therapistId)
        throw new ConvexError("Not authorized.");
      const therapist = await ctx.db.get(note.therapistId);
      const isAssociate =
        (therapist?.clinicianLevel ?? "licensed") === "associate";
      if (isAssociate) {
        throw new ConvexError(
          "Associate clinicians require supervisor co-signature. Submit for review instead.",
        );
      }
    }

    if (!note.currentVersionId) throw new ConvexError("No note content.");

    const now = Date.now();

    // Require section-by-section review before signing (especially for AI drafts).
    const version = await ctx.db.get(note.currentVersionId);
    if (!version) throw new ConvexError("Missing note version.");
    const required = sectionKeys(version.template);
    const review = await ctx.db
      .query("noteReviewStates")
      .withIndex("by_note_version", (q) =>
        q.eq("noteId", note._id).eq("noteVersionId", version._id),
      )
      .unique();
    const reviewed = new Set(
      (review?.reviewedSections ?? []).map((s) => String(s)),
    );
    for (const key of required) {
      if (!reviewed.has(key))
        throw new ConvexError(
          "Review required for every section before signing.",
        );
    }

    await ctx.db.patch(note._id, {
      status: "signed_final",
      signedAt: now,
      signedByClerkUserId: args.actorClerkUserId,
      updatedAt: now,
    });
    await ctx.db.patch(note.currentVersionId, {
      signedAt: now,
      signedByClerkUserId: args.actorClerkUserId,
    });

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "note.signed_final",
      resourceType: "note",
      resourceId: String(note._id),
      createdAt: now,
    });
  },
});

export const amendSigned = mutation({
  args: {
    actorClerkUserId: v.string(),
    noteId: v.id("notes"),
    reason: v.string(),
    fields: v.any(),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const note = await ctx.db.get(args.noteId);
    if (!note) throw new ConvexError("Not found.");
    if (note.status !== "signed_final")
      throw new ConvexError("Only signed notes can be amended.");
    if (!note.currentVersionId)
      throw new ConvexError("Missing current version.");

    if (actor.role === "therapist") {
      const resolved = await resolveTherapistIdForActor(
        ctx,
        args.actorClerkUserId,
      );
      if (!resolved?.therapistId || resolved.therapistId !== note.therapistId)
        throw new ConvexError("Not authorized.");
    }

    const current = await ctx.db.get(note.currentVersionId);
    if (!current) throw new ConvexError("Missing current version.");

    const now = Date.now();
    const nextVersion = current.version + 1;
    const versionId = await ctx.db.insert("noteVersions", {
      noteId: note._id,
      sessionId: note.sessionId,
      patientId: note.patientId,
      therapistId: note.therapistId,
      template: current.template,
      fieldsJson: clampJson(args.fields, 60_000),
      origin: "human",
      version: nextVersion,
      createdByClerkUserId: args.actorClerkUserId,
      createdAt: now,
      amendedFromVersionId: current._id,
      amendmentReason: args.reason.trim().slice(0, 500),
    });

    await ctx.db.patch(note._id, {
      status: "draft",
      currentVersionId: versionId,
      lastEditedByClerkUserId: args.actorClerkUserId,
      updatedAt: now,
    });

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "note.amendment_started",
      resourceType: "note",
      resourceId: String(note._id),
      metadata: JSON.stringify({
        amendedFromVersion: current.version,
        newVersion: nextVersion,
      }).slice(0, 5000),
      createdAt: now,
    });
  },
});

export const listUnsignedForTherapist = query({
  args: {
    actorClerkUserId: v.string(),
    therapistId: v.optional(v.id("therapists")),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];
    if (!isStaff(actor.role as AppRole)) return [];

    let therapistId = args.therapistId ?? null;
    if (actor.role === "therapist") {
      const resolved = await resolveTherapistIdForActor(
        ctx,
        args.actorClerkUserId,
      );
      therapistId = resolved?.therapistId ?? null;
    }
    if (!therapistId) return [];

    // Can't express != on an index scan; fetch recent and filter in memory.
    const recent = await ctx.db
      .query("notes")
      .withIndex("by_therapist", (q) => q.eq("therapistId", therapistId))
      .order("desc")
      .take(200);
    const rows = recent.filter(
      (n) => n.status !== "signed_final" && n.status !== "void",
    );

    const now = Date.now();
    const out: Array<{
      noteId: Id<"notes">;
      patientId: Id<"patients">;
      sessionId: Id<"sessions">;
      status: string;
      ageHours: number;
    }> = [];
    for (const n of rows) {
      const ageHours = (now - n.updatedAt) / 3600000;
      out.push({
        noteId: n._id,
        patientId: n.patientId,
        sessionId: n.sessionId,
        status: n.status,
        ageHours,
      });
    }
    out.sort((a, b) => b.ageHours - a.ageHours);
    return out.slice(0, 50);
  },
});

export const agingReport = query({
  args: { actorClerkUserId: v.string(), lookbackDays: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (actor.role !== "admin" && actor.role !== "supervisor")
      throw new ConvexError("Not authorized.");

    const days = Math.min(
      365,
      Math.max(1, Math.floor(args.lookbackDays ?? 14)),
    );
    const since = Date.now() - days * 24 * 60 * 60 * 1000;

    const rows = await ctx.db
      .query("notes")
      .filter((q) => q.gte(q.field("updatedAt"), since))
      .filter((q) => q.neq(q.field("status"), "signed_final"))
      .take(500);

    const now = Date.now();
    const buckets = { gt24: 0, gt48: 0, gt72: 0 };
    for (const n of rows) {
      const age = (now - n.updatedAt) / 3600000;
      if (age > 24) buckets.gt24 += 1;
      if (age > 48) buckets.gt48 += 1;
      if (age > 72) buckets.gt72 += 1;
    }
    return { lookbackDays: days, totalUnsigned: rows.length, buckets };
  },
});
