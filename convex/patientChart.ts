import { ConvexError, v } from "convex/values";

import { query, type QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";

function isStaff(role: string): role is Exclude<AppRole, "patient"> {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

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

  const actor = await getAppUser(ctx, clerkUserId);
  if (!actor?.email) return null;

  const byEmail = await ctx.db
    .query("therapists")
    .withIndex("by_email", (q) => q.eq("email", actor.email ?? ""))
    .unique();
  return byEmail?._id ?? null;
}

async function requireChartAccess(
  ctx: QueryCtx,
  actorClerkUserId: string,
  patientId: Id<"patients">,
) {
  const actor = await getAppUser(ctx, actorClerkUserId);
  if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
  if (!isStaff(actor.role)) throw new ConvexError("Not authorized.");

  const therapistId = await resolveTherapistIdForActor(ctx, actorClerkUserId);
  const assignments = await ctx.db
    .query("therapistPatientAssignments")
    .withIndex("by_patient", (q) => q.eq("patientId", patientId))
    .collect();

  const activeAssignment =
    assignments.find((assignment) => assignment.active) ?? assignments[0] ?? null;

  if (actor.role === "therapist") {
    const ownsPatient = assignments.some(
      (assignment) =>
        assignment.active &&
        therapistId !== null &&
        assignment.therapistId === therapistId,
    );
    if (!ownsPatient) throw new ConvexError("Not authorized.");
  }

  return {
    actor,
    role: actor.role as Exclude<AppRole, "patient">,
    therapistId,
    activeAssignment,
  };
}

function formatTitleFromHomework(snapshotJson: string, fallback?: string) {
  try {
    const parsed = JSON.parse(snapshotJson) as { title?: string };
    return fallback ?? parsed.title ?? "Homework";
  } catch {
    return fallback ?? "Homework";
  }
}

export const getSummaryForStaff = query({
  args: { actorClerkUserId: v.string(), patientId: v.id("patients") },
  handler: async (ctx, args) => {
    const access = await requireChartAccess(
      ctx,
      args.actorClerkUserId,
      args.patientId,
    );

    const patient = await ctx.db.get(args.patientId);
    if (!patient) return null;

    const assignedTherapist = access.activeAssignment
      ? await ctx.db.get(access.activeAssignment.therapistId)
      : null;

    const appointments = await ctx.db
      .query("appointments")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .order("desc")
      .take(80);
    const now = Date.now();
    const upcoming = appointments
      .filter((appointment) => appointment.startsAt >= now)
      .sort((a, b) => a.startsAt - b.startsAt)
      .slice(0, 5);
    const past = appointments
      .filter((appointment) => appointment.startsAt < now)
      .sort((a, b) => b.startsAt - a.startsAt)
      .slice(0, 5);

    const openAlerts = (
      await ctx.db
        .query("clinicalAlerts")
        .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
        .order("desc")
        .take(25)
    ).filter((alert) => alert.status !== "resolved");

    const screenings = await ctx.db
      .query("screenings")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .order("desc")
      .take(12);

    const notes = await ctx.db
      .query("notes")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .order("desc")
      .take(20);
    const unsignedNotes = notes.filter(
      (note) => note.status !== "signed_final" && note.status !== "void",
    );

    const clinicalNotes = await ctx.db
      .query("clinicalNotes")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .order("desc")
      .take(20);
    const pendingClinicalNotes = clinicalNotes.filter(
      (note) => note.status !== "signed",
    );

    const activePlan = (
      await ctx.db
        .query("treatmentPlans")
        .withIndex("by_patient_status", (q) =>
          q.eq("patientId", args.patientId).eq("status", "active"),
        )
        .order("desc")
        .take(1)
    )[0];
    const latestPlan =
      activePlan ??
      (
        await ctx.db
          .query("treatmentPlans")
          .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
          .order("desc")
          .take(1)
      )[0] ??
      null;
    const goals = latestPlan
      ? await ctx.db
          .query("treatmentPlanGoals")
          .withIndex("by_plan", (q) => q.eq("planId", latestPlan._id))
          .order("desc")
          .take(8)
      : [];

    const homework = await ctx.db
      .query("homeworkAssignments")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .order("desc")
      .take(20);

    const authorizations = await ctx.db
      .query("authorizations")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .order("desc")
      .take(20);
    const activeAuthorizations = authorizations.filter(
      (auth) => auth.status === "approved" || auth.status === "partial_approved",
    );

    const diagnoses = await ctx.db
      .query("patientDiagnoses")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .order("desc")
      .take(20);

    const reports = await ctx.db
      .query("mandatoryReports")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .order("desc")
      .take(20);

    const sessions = await ctx.db
      .query("sessions")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .order("desc")
      .take(50);
    const recordingsCount = sessions.filter((session) =>
      Boolean(session.recordingFileId),
    ).length;

    const charges = await ctx.db
      .query("charges")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .order("desc")
      .take(30);
    const openCharges = charges.filter(
      (charge) => charge.status !== "paid" && charge.status !== "written_off",
    );

    return {
      viewerRole: access.role,
      canSeeClinicalNoteContent:
        access.role === "therapist" || access.role === "supervisor",
      patient: {
        patientId: patient._id,
        displayName: patient.displayName,
        status: patient.status,
        dateOfBirth: patient.dateOfBirth ?? null,
        email: patient.email ?? null,
        phone: patient.phone ?? null,
        registrationCompletedAt: patient.registrationCompletedAt ?? null,
        isMinor: patient.isMinor ?? false,
      },
      assignment: access.activeAssignment
        ? {
            assignmentId: access.activeAssignment._id,
            active: access.activeAssignment.active,
            assignedAt: access.activeAssignment.assignedAt,
            lastSessionAt: access.activeAssignment.lastSessionAt ?? null,
            nextSessionAt: access.activeAssignment.nextSessionAt ?? null,
            therapistId: access.activeAssignment.therapistId,
            therapistDisplayName:
              assignedTherapist?.displayName ?? "Assigned therapist",
          }
        : null,
      appointments: {
        upcoming: upcoming.map((appointment) => ({
          appointmentId: appointment._id,
          startsAt: appointment.startsAt,
          endsAt: appointment.endsAt,
          status: appointment.status,
          visitType: appointment.visitType,
          modality: appointment.modality ?? "telehealth",
        })),
        recent: past.map((appointment) => ({
          appointmentId: appointment._id,
          startsAt: appointment.startsAt,
          endsAt: appointment.endsAt,
          status: appointment.status,
          visitType: appointment.visitType,
          modality: appointment.modality ?? "telehealth",
        })),
      },
      risk: {
        openAlerts: openAlerts.map((alert) => ({
          alertId: alert._id,
          status: alert.status,
          severity: alert.severity,
          alertType: alert.alertType,
          message: alert.message,
          triggeredAt: alert.triggeredAt,
        })),
        latestScreenings: screenings.slice(0, 6).map((screening) => ({
          screeningId: screening._id,
          type: screening.screeningType,
          totalScore: screening.totalScore,
          severity: screening.severity,
          highRisk: screening.highRisk,
          completedAt: screening.completedAt,
        })),
      },
      clinical: {
        diagnoses: diagnoses.map((diagnosis) => ({
          diagnosisId: diagnosis._id,
          code: diagnosis.icd10Code,
          title: diagnosis.icd10Title,
          status: diagnosis.status,
          axis: diagnosis.axis,
        })),
        unsignedNotesCount: unsignedNotes.length + pendingClinicalNotes.length,
        recentNotes: notes.slice(0, 5).map((note) => ({
          noteId: note._id,
          noteType: note.noteType,
          template: note.template ?? null,
          status: note.status,
          updatedAt: note.updatedAt,
        })),
        treatmentPlan: latestPlan
          ? {
              planId: latestPlan._id,
              title: latestPlan.title,
              status: latestPlan.status,
              version: latestPlan.version,
              nextReviewDueAt: latestPlan.nextReviewDueAt ?? null,
              patientAcknowledgedAt: latestPlan.patientAcknowledgedAt ?? null,
              goals: goals.map((goal) => ({
                goalId: goal._id,
                title: goal.title,
                status: goal.status,
                targetDate: goal.targetDate ?? null,
                measure: goal.measure ?? null,
              })),
            }
          : null,
      },
      operations: {
        homework: {
          total: homework.length,
          active: homework.filter((item) => item.status !== "completed").length,
          recent: homework.slice(0, 4).map((item) => ({
            assignmentId: item._id,
            title: formatTitleFromHomework(
              item.templateSnapshotJson,
              item.customTitle,
            ),
            status: item.status,
            dueAt: item.dueAt ?? null,
          })),
        },
        authorizations: {
          active: activeAuthorizations.length,
          expiringSoon: activeAuthorizations.filter((auth) => {
            const end = Date.parse(`${auth.endDateIso}T00:00:00.000Z`);
            return Number.isFinite(end) && end - now <= 14 * 86400000;
          }).length,
          latest: authorizations[0]
            ? {
                authorizationId: authorizations[0]._id,
                payerName: authorizations[0].payerName,
                status: authorizations[0].status,
                authorizedUnits: authorizations[0].authorizedUnits,
                endDateIso: authorizations[0].endDateIso,
              }
            : null,
        },
        reportsCount: reports.length,
        recordingsCount,
        billing: {
          openCharges: openCharges.length,
          latestChargeStatus: charges[0]?.status ?? null,
        },
      },
    };
  },
});
