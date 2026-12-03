import { ConvexError, v } from "convex/values";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { api } from "./_generated/api";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";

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

function suggestBilling(args: {
  visitType: "initial" | "individual" | "family" | "group";
  minutes: number;
  modality: "telehealth" | "in_person";
  participantCount: number;
  patientAtHome: boolean | null;
  medicaidState: string | null;
  interactiveComplexity: boolean;
  prolongedService: boolean;
}) {
  // Inlined conservative logic (mirrors lib/cpt.ts without importing client-only code into Convex).
  const minutes = Math.max(0, Math.floor(args.minutes));
  let cpt = "90834";
  if (args.visitType === "initial") cpt = "90791";
  else if (args.visitType === "family") cpt = "90847";
  else if (args.visitType === "group") cpt = "90853";
  else if (minutes >= 53) cpt = "90837";
  else if (minutes >= 38) cpt = "90834";
  else cpt = "90832";

  const modifier95 = args.modality === "telehealth";
  const pos =
    args.modality === "telehealth"
      ? args.patientAtHome === false
        ? "02"
        : "10"
      : null;

  const denialRiskFlags: string[] = [];
  if (args.modality === "telehealth") {
    if (!modifier95)
      denialRiskFlags.push("Telehealth visit: modifier 95 usually required");
    if (!pos)
      denialRiskFlags.push("Telehealth visit: POS usually required (02 or 10)");
  }
  if (cpt === "90837")
    denialRiskFlags.push(
      "90837 requires sufficient time; confirm duration threshold was met",
    );
  if (cpt === "90834")
    denialRiskFlags.push(
      "90834 duration boundary: ensure >=38 minutes of psychotherapy time",
    );
  denialRiskFlags.push(
    args.medicaidState
      ? `State Medicaid: ${args.medicaidState}`
      : "State Medicaid rules not configured",
  );
  if (args.visitType === "individual" && args.participantCount > 2)
    denialRiskFlags.push(
      "Multiple participants detected; confirm individual vs family/group coding",
    );

  return {
    cpt,
    modifier95,
    pos,
    addOn90785: args.interactiveComplexity,
    addOn99354: args.prolongedService,
    denialRiskFlags,
  };
}

export const suggestForSession = query({
  args: { actorClerkUserId: v.string(), sessionId: v.id("sessions") },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const session = await ctx.db.get(args.sessionId);
    if (!session) throw new ConvexError("Session not found.");
    const appt = await ctx.db.get(session.appointmentId);
    if (!appt) throw new ConvexError("Appointment not found.");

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

    const started = session.startedAt ?? appt.startsAt;
    const ended = session.endedAt ?? appt.endsAt;
    const minutes = Math.max(0, Math.round((ended - started) / 60000));
    const modality = (appt.modality ?? "telehealth") as
      | "telehealth"
      | "in_person";

    // Participant count is not modeled yet; default to patient+therapist.
    const participantCount =
      appt.visitType === "group" ? 6 : appt.visitType === "family" ? 3 : 2;

    const handoff = await ctx.db
      .query("sessionHandoffs")
      .withIndex("by_session", (q) => q.eq("sessionId", session._id))
      .unique();
    const patientAtHome = modality === "telehealth" ? true : null;
    const medicaidState = null;
    const interactiveComplexity = Boolean(handoff?.billingAddOn90785);
    const prolongedService = Boolean(handoff?.billingAddOn99354);

    const s = suggestBilling({
      visitType: appt.visitType,
      minutes,
      modality,
      participantCount,
      patientAtHome,
      medicaidState,
      interactiveComplexity,
      prolongedService,
    });

    return {
      visitType: appt.visitType,
      modality,
      minutes,
      participantCount,
      suggested: s,
    };
  },
});

export const confirmSelection = mutation({
  args: {
    actorClerkUserId: v.string(),
    sessionId: v.id("sessions"),
    cpt: v.string(),
    modifier95: v.boolean(),
    pos: v.union(v.literal("02"), v.literal("10")),
    addOn90785: v.boolean(),
    addOn99354: v.boolean(),
    denialRiskFlags: v.array(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const session = await ctx.db.get(args.sessionId);
    if (!session) throw new ConvexError("Session not found.");
    const appt = await ctx.db.get(session.appointmentId);
    if (!appt) throw new ConvexError("Appointment not found.");

    const resolved = await resolveTherapistIdForActor(
      ctx,
      args.actorClerkUserId,
    );
    const therapistId = resolved?.therapistId;
    if (!therapistId) throw new ConvexError("Not authorized.");

    const now = Date.now();

    // Staff role tagging: therapists vs billing staff not modeled; supervisors/admin treated as billing-capable.
    const selectedByRole =
      actor.role === "therapist"
        ? ("therapist" as const)
        : actor.role === "supervisor"
          ? ("supervisor" as const)
          : ("admin" as const);

    const started = session.startedAt ?? appt.startsAt;
    const ended = session.endedAt ?? appt.endsAt;
    const minutes = Math.max(0, Math.round((ended - started) / 60000));
    const modality = (appt.modality ?? "telehealth") as
      | "telehealth"
      | "in_person";
    const participantCount =
      appt.visitType === "group" ? 6 : appt.visitType === "family" ? 3 : 2;

    await ctx.db.insert("billingCodeSelections", {
      appointmentId: appt._id,
      sessionId: session._id,
      patientId: appt.patientId,
      therapistId: appt.therapistId,
      selectedByClerkUserId: args.actorClerkUserId,
      selectedByRole,
      cpt: args.cpt.trim().slice(0, 20),
      modifier95: args.modifier95,
      pos: args.pos,
      addOn90785: args.addOn90785,
      addOn99354: args.addOn99354,
      modality,
      visitType: appt.visitType,
      minutes,
      participantCount,
      denialRiskFlags: args.denialRiskFlags
        .slice(0, 12)
        .map((s) => String(s).slice(0, 120)),
      createdAt: now,
    });

    await ctx.runMutation(api.claims.createDraftChargeFromSession, {
      actorClerkUserId: args.actorClerkUserId,
      sessionId: session._id,
    });

    // Also persist on handoff for continuity.
    const handoff = await ctx.db
      .query("sessionHandoffs")
      .withIndex("by_session", (q) => q.eq("sessionId", session._id))
      .unique();
    if (handoff) {
      await ctx.db.patch(handoff._id, {
        billingCptCode: args.cpt.trim().slice(0, 20),
        billingModifier95: args.modifier95,
        billingPosCode: args.pos,
        billingAddOn90785: args.addOn90785,
        billingAddOn99354: args.addOn99354,
        billingDenialRiskFlags: args.denialRiskFlags
          .slice(0, 12)
          .map((s) => String(s).slice(0, 120)),
        billingCaptured: true,
        updatedAt: now,
      });
    }

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "billing.codes_confirmed",
      resourceType: "appointment",
      resourceId: String(appt._id),
      metadata: JSON.stringify({
        cpt: args.cpt,
        modifier95: args.modifier95,
        pos: args.pos,
      }).slice(0, 5000),
      createdAt: now,
    });
  },
});

export const recordClaimEvent = mutation({
  args: {
    actorClerkUserId: v.string(),
    appointmentId: v.id("appointments"),
    eventType: v.union(
      v.literal("submitted"),
      v.literal("paid"),
      v.literal("denied"),
    ),
    denialReason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (actor.role !== "admin" && actor.role !== "supervisor")
      throw new ConvexError("Not authorized.");

    const appt = await ctx.db.get(args.appointmentId);
    if (!appt) throw new ConvexError("Appointment not found.");

    const last = await ctx.db
      .query("billingCodeSelections")
      .withIndex("by_appointment", (q) => q.eq("appointmentId", appt._id))
      .order("desc")
      .take(1);
    const sel = last[0] ?? null;

    await ctx.db.insert("billingClaimEvents", {
      appointmentId: appt._id,
      patientId: appt.patientId,
      therapistId: appt.therapistId,
      eventType: args.eventType,
      cpt: sel?.cpt,
      modifier95: sel?.modifier95,
      pos: sel?.pos,
      denialReason: args.denialReason?.trim().slice(0, 500),
      createdAt: Date.now(),
    });
  },
});

export const denialSummary = query({
  args: { actorClerkUserId: v.string(), lookbackDays: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (actor.role !== "admin" && actor.role !== "supervisor")
      throw new ConvexError("Not authorized.");

    const days = Math.min(
      365,
      Math.max(1, Math.floor(args.lookbackDays ?? 90)),
    );
    const since = Date.now() - days * 24 * 60 * 60 * 1000;

    const rows = await ctx.db
      .query("billingClaimEvents")
      .withIndex("by_event_type", (q) => q.eq("eventType", "denied"))
      .filter((q) => q.gte(q.field("createdAt"), since))
      .collect();

    const counts: Record<string, number> = {};
    for (const r of rows) {
      const key = r.cpt ?? "unknown";
      counts[key] = (counts[key] ?? 0) + 1;
    }
    const top = Object.entries(counts)
      .map(([cpt, count]) => ({ cpt, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    return { lookbackDays: days, totalDenied: rows.length, topByCpt: top };
  },
});
