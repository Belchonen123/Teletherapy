import { ConvexError, v } from "convex/values";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Id } from "./_generated/dataModel";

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
  const appUser = await getAppUser(ctx, clerkUserId);
  if (!appUser || appUser.deletedAt) return null;
  if (!isStaff(appUser.role as AppRole)) return null;

  const byClerk = await ctx.db
    .query("therapists")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
  if (byClerk)
    return { role: appUser.role as AppRole, therapistId: byClerk._id };

  if (appUser.email) {
    const byEmail = await ctx.db
      .query("therapists")
      .withIndex("by_email", (q) => q.eq("email", appUser.email ?? ""))
      .unique();
    if (byEmail)
      return { role: appUser.role as AppRole, therapistId: byEmail._id };
  }
  return { role: appUser.role as AppRole, therapistId: null };
}

async function assertTherapistOwnsSession(
  ctx: QueryCtx | MutationCtx,
  actorClerkUserId: string,
  sessionId: Id<"sessions">,
) {
  const actor = await getAppUser(ctx, actorClerkUserId);
  if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
  if (!isStaff(actor.role as AppRole)) throw new ConvexError("Not authorized.");

  const session = await ctx.db.get(sessionId);
  if (!session) throw new ConvexError("Session not found.");

  const appt = await ctx.db.get(session.appointmentId);
  if (!appt) throw new ConvexError("Appointment not found.");

  const therapist = await resolveTherapistIdForActor(ctx, actorClerkUserId);
  if (
    !therapist?.therapistId ||
    therapist.therapistId !== session.therapistId ||
    therapist.therapistId !== appt.therapistId
  ) {
    throw new ConvexError("Not authorized.");
  }

  return { session, appt, therapistRole: therapist.role as AppRole };
}

async function audit(
  ctx: MutationCtx,
  actorId: string,
  action: string,
  resourceType: string,
  resourceId: string,
  metadata?: Record<string, unknown>,
) {
  await ctx.db.insert("auditEvents", {
    actorId,
    action,
    resourceType,
    resourceId,
    metadata: metadata ? JSON.stringify(metadata).slice(0, 5000) : undefined,
    createdAt: Date.now(),
  });
}

export const getScratchpad = query({
  args: { actorClerkUserId: v.string(), sessionId: v.id("sessions") },
  handler: async (ctx, args) => {
    await assertTherapistOwnsSession(
      ctx,
      args.actorClerkUserId,
      args.sessionId,
    );
    const row = await ctx.db
      .query("sessionScratchpads")
      .withIndex("by_session", (q) => q.eq("sessionId", args.sessionId))
      .order("desc")
      .take(1);
    return row[0] ?? null;
  },
});

export const saveScratchpad = mutation({
  args: {
    actorClerkUserId: v.string(),
    sessionId: v.id("sessions"),
    body: v.string(),
  },
  handler: async (ctx, args) => {
    const { session } = await assertTherapistOwnsSession(
      ctx,
      args.actorClerkUserId,
      args.sessionId,
    );
    const now = Date.now();
    const body = args.body.slice(0, 20000);

    const existing = await ctx.db
      .query("sessionScratchpads")
      .withIndex("by_session", (q) => q.eq("sessionId", args.sessionId))
      .order("desc")
      .take(1);

    if (existing[0]) {
      await ctx.db.patch(existing[0]._id, { body, updatedAt: now });
    } else {
      await ctx.db.insert("sessionScratchpads", {
        sessionId: session._id,
        appointmentId: session.appointmentId,
        therapistClerkUserId: args.actorClerkUserId,
        body,
        createdAt: now,
        updatedAt: now,
      });
      await audit(
        ctx,
        args.actorClerkUserId,
        "session_scratchpad.created",
        "session",
        String(session._id),
      );
    }
    return;
  },
});

export const listMoments = query({
  args: { actorClerkUserId: v.string(), sessionId: v.id("sessions") },
  handler: async (ctx, args) => {
    await assertTherapistOwnsSession(
      ctx,
      args.actorClerkUserId,
      args.sessionId,
    );
    return await ctx.db
      .query("sessionMoments")
      .withIndex("by_session", (q) => q.eq("sessionId", args.sessionId))
      .order("desc")
      .take(100);
  },
});

export const addMoment = mutation({
  args: {
    actorClerkUserId: v.string(),
    sessionId: v.id("sessions"),
    title: v.string(),
    note: v.optional(v.string()),
    atMs: v.optional(v.number()),
    segmentId: v.optional(v.id("transcriptSegments")),
  },
  handler: async (ctx, args) => {
    const { session } = await assertTherapistOwnsSession(
      ctx,
      args.actorClerkUserId,
      args.sessionId,
    );
    const now = Date.now();
    const id = await ctx.db.insert("sessionMoments", {
      sessionId: session._id,
      appointmentId: session.appointmentId,
      therapistClerkUserId: args.actorClerkUserId,
      title: args.title.trim().slice(0, 120),
      note: args.note?.trim().slice(0, 1000),
      atMs: args.atMs,
      segmentId: args.segmentId,
      createdAt: now,
    });
    await audit(
      ctx,
      args.actorClerkUserId,
      "session_moment.added",
      "sessionMoment",
      String(id),
      { sessionId: String(session._id) },
    );
    return id;
  },
});

export const deleteMoment = mutation({
  args: { actorClerkUserId: v.string(), momentId: v.id("sessionMoments") },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.momentId);
    if (!row) return;
    await assertTherapistOwnsSession(ctx, args.actorClerkUserId, row.sessionId);
    await ctx.db.delete(row._id);
    await audit(
      ctx,
      args.actorClerkUserId,
      "session_moment.deleted",
      "sessionMoment",
      String(row._id),
    );
  },
});
