import { v } from "convex/values";

import { type Id } from "./_generated/dataModel";
import { type QueryCtx, query } from "./_generated/server";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";

const appRole = v.union(
  v.literal("patient"),
  v.literal("therapist"),
  v.literal("supervisor"),
  v.literal("admin"),
);

async function resolveTherapistIdForClerkUser(
  ctx: QueryCtx,
  clerkUserId: string,
  devRole?: AppRole,
): Promise<Id<"therapists"> | null> {
  const appUser = await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();

  const role = devRole ?? appUser?.role;
  if (!appUser || role === "patient") {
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
    devRole: v.optional(appRole),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const therapistId = await resolveTherapistIdForClerkUser(
      ctx,
      args.actorClerkUserId,
      args.devRole,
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

export const searchForStaff = query({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    searchText: v.optional(v.string()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const appUser = await ctx.db
      .query("appUsers")
      .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", args.actorClerkUserId))
      .unique();

    const role = args.devRole ?? appUser?.role;
    if (!appUser || !role || role === "patient") {
      return [];
    }

    const limit = Math.max(1, Math.min(args.limit ?? 12, 50));
    const search = (args.searchText ?? "").trim().toLowerCase();

    const patientRows =
      role === "supervisor" || role === "admin"
        ? await ctx.db.query("patients").collect()
        : await (async () => {
            const therapistId = await resolveTherapistIdForClerkUser(
              ctx,
              args.actorClerkUserId,
              args.devRole,
            );

            if (!therapistId) {
              return [];
            }

            const assignments = await ctx.db
              .query("therapistPatientAssignments")
              .withIndex("by_therapist_active", (q) =>
                q.eq("therapistId", therapistId).eq("active", true),
              )
              .collect();

            const patients = await Promise.all(
              assignments.map((assignment) => ctx.db.get(assignment.patientId)),
            );

            return patients.filter(
              (patient): patient is NonNullable<typeof patient> =>
                Boolean(patient),
            );
          })();

    return patientRows
      .filter((patient) => {
        if (!search) {
          return true;
        }

        return [
          patient.displayName,
          patient.status,
          String(patient._id),
        ]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(search));
      })
      .sort((a, b) =>
        (a.displayName ?? "Patient").localeCompare(b.displayName ?? "Patient"),
      )
      .slice(0, limit)
      .map((patient) => ({
        patientId: patient._id,
        patientDisplayName: patient.displayName ?? "Patient",
        patientStatus: patient.status ?? "intake",
      }));
  },
});
