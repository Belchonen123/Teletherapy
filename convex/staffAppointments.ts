import { ConvexError, v } from "convex/values";
import { query, type QueryCtx } from "./_generated/server";

async function getAppUser(ctx: QueryCtx, clerkUserId: string) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

async function resolveTherapistIdForActor(ctx: QueryCtx, clerkUserId: string) {
  const byClerk = await ctx.db
    .query("therapists")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
  if (byClerk) return byClerk._id;

  const appUser = await getAppUser(ctx, clerkUserId);
  if (appUser?.email) {
    const byEmail = await ctx.db
      .query("therapists")
      .withIndex("by_email", (q) => q.eq("email", appUser.email ?? ""))
      .unique();
    if (byEmail) return byEmail._id;
  }
  return null;
}

export const getByIdForStaff = query({
  args: { actorClerkUserId: v.string(), appointmentId: v.id("appointments") },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return null;

    const role = actor.role as string;
    const staff =
      role === "therapist" || role === "supervisor" || role === "admin";
    if (!staff) throw new ConvexError("Not authorized.");

    const appt = await ctx.db.get(args.appointmentId);
    if (!appt) return null;

    if (role === "therapist") {
      const therapistId = await resolveTherapistIdForActor(
        ctx,
        args.actorClerkUserId,
      );
      if (!therapistId || therapistId !== appt.therapistId)
        throw new ConvexError("Not authorized.");
    }

    const therapist = await ctx.db.get(appt.therapistId);
    const patient = await ctx.db.get(appt.patientId);

    return {
      _id: appt._id,
      startsAt: appt.startsAt,
      endsAt: appt.endsAt,
      patientDisplayName: patient?.displayName ?? "Patient",
      therapistDisplayName: therapist?.displayName ?? "Therapist",
    };
  },
});
