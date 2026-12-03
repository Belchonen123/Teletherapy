import { v } from "convex/values";

import { type Doc, type Id } from "./_generated/dataModel";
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

function patientDisplayName(patient?: Doc<"patients"> | null) {
  const raw = patient?.displayName?.trim();
  if (raw && raw !== "Encrypted patient intake") {
    return raw;
  }
  if (patient?.dateOfBirth) {
    return `Patient DOB ${patient.dateOfBirth}`;
  }
  return "Patient demographics needed";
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
      .take(200);

    const appointments = await ctx.db
      .query("appointments")
      .withIndex("by_therapist", (q) => q.eq("therapistId", therapistId))
      .order("desc")
      .take(500);

    const patientIds = Array.from(
      new Set([
        ...assignments.map((assignment) => assignment.patientId),
        ...appointments.map((appointment) => appointment.patientId),
      ]),
    ).slice(0, limit);

    const patients = await Promise.all(
      patientIds.map(async (patientId) => ({
        patientId,
        patient: await ctx.db.get(patientId),
        assignment:
          assignments.find((row) => row.patientId === patientId) ?? null,
        appointments: appointments.filter((row) => row.patientId === patientId),
      })),
    );

    const now = Date.now();

    return patients
      .map(
        ({
          assignment,
          patient,
          patientId,
          appointments: patientAppointments,
        }) => {
          const sorted = [...patientAppointments].sort(
            (a, b) => a.startsAt - b.startsAt,
          );
          const past = sorted.filter((appt) => appt.startsAt <= now);
          const upcoming = sorted.find(
            (appt) =>
              appt.startsAt > now &&
              appt.status !== "cancelled" &&
              appt.status !== "no_show",
          );
          const last = past[past.length - 1] ?? null;

          return {
            assignmentId: assignment?._id ?? null,
            patientId,
            patientDisplayName: patientDisplayName(patient),
            patientStatus: patient?.status ?? "intake",
            lastSessionAt: assignment?.lastSessionAt ?? last?.startsAt ?? null,
            nextSessionAt:
              assignment?.nextSessionAt ?? upcoming?.startsAt ?? null,
            active: assignment?.active ?? false,
            panelSource: assignment ? "assigned" : "visit_history",
            visitCount: patientAppointments.length,
          };
        },
      )
      .sort((a, b) => {
        const nextDiff = (b.nextSessionAt ?? 0) - (a.nextSessionAt ?? 0);
        if (nextDiff) return nextDiff;
        return (b.lastSessionAt ?? 0) - (a.lastSessionAt ?? 0);
      });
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
      .withIndex("by_clerk_user_id", (q) =>
        q.eq("clerkUserId", args.actorClerkUserId),
      )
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
            const appointments = await ctx.db
              .query("appointments")
              .withIndex("by_therapist", (q) =>
                q.eq("therapistId", therapistId),
              )
              .take(500);
            const patientIds = Array.from(
              new Set([
                ...assignments.map((assignment) => assignment.patientId),
                ...appointments.map((appointment) => appointment.patientId),
              ]),
            );

            const patients = await Promise.all(
              patientIds.map((patientId) => ctx.db.get(patientId)),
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

        return [patient.displayName, patient.status, String(patient._id)]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(search));
      })
      .sort((a, b) =>
        (a.displayName ?? "Patient").localeCompare(b.displayName ?? "Patient"),
      )
      .slice(0, limit)
      .map((patient) => ({
        patientId: patient._id,
        patientDisplayName: patientDisplayName(patient),
        patientStatus: patient.status ?? "intake",
      }));
  },
});
