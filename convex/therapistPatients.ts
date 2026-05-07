import { v } from "convex/values";

import { type Id } from "./_generated/dataModel";
import { type QueryCtx, query } from "./_generated/server";

async function resolveTherapistIdForClerkUser(
  ctx: QueryCtx,
  clerkUserId: string,
): Promise<Id<"therapists"> | null> {
  const appUser = await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();

  if (!appUser || appUser.role === "patient") {
    return null;
  }

  const email = appUser.email;

  if (!email) {
    return null;
  }

  const therapist = await ctx.db
    .query("therapists")
    .withIndex("by_email", (q) => q.eq("email", email))
    .unique();

  return therapist?._id ?? null;
}

export const getPanelForTherapist = query({
  args: {
    actorClerkUserId: v.string(),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const therapistId = await resolveTherapistIdForClerkUser(
      ctx,
      args.actorClerkUserId,
    );

    if (!therapistId) {
      return [];
    }

    const limit = Math.max(1, Math.min(args.limit ?? 10, 50));

    const assignments = await ctx.db
      .query("therapistPatientAssignments")
      .withIndex("by_therapist_active", (q) =>
        q.eq("therapistId", therapistId).eq("active", true),
      )
      .order("desc")
      .take(limit);

    const patients = await Promise.all(
      assignments.map(async (assignment) => ({
        assignment,
        patient: await ctx.db.get(assignment.patientId),
      })),
    );

    return patients.map(({ assignment, patient }) => ({
      assignmentId: assignment._id,
      patientId: assignment.patientId,
      patientDisplayName: patient?.displayName ?? "Patient",
      patientStatus: patient?.status ?? "intake",
      lastSessionAt: assignment.lastSessionAt ?? null,
      nextSessionAt: assignment.nextSessionAt ?? null,
      active: assignment.active,
    }));
  },
});
