import { ConvexError, v } from "convex/values";

import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Id } from "./_generated/dataModel";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";

function isStaff(role: string): role is Exclude<AppRole, "patient"> {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

function effectiveStaffRole(actorRole: AppRole, devRole?: AppRole) {
  return devRole && isStaff(devRole) ? devRole : actorRole;
}

const appRole = v.union(
  v.literal("patient"),
  v.literal("therapist"),
  v.literal("supervisor"),
  v.literal("admin"),
);

function patientDisplayName(
  patient?: {
    displayName?: string;
    dateOfBirth?: string;
  } | null,
) {
  const raw = patient?.displayName?.trim();
  if (raw && raw !== "Encrypted patient intake") {
    return raw;
  }
  if (patient?.dateOfBirth) {
    return `Patient DOB ${patient.dateOfBirth}`;
  }
  return "Patient demographics needed";
}

function patientDemographicsMissing(
  patient?: {
    displayName?: string;
    dateOfBirth?: string;
    email?: string;
    phone?: string;
    addressLine1?: string;
    city?: string;
    stateOfResidence?: string;
    postalCode?: string;
  } | null,
) {
  const raw = patient?.displayName?.trim();
  return (
    !raw ||
    raw === "Encrypted patient intake" ||
    !patient?.dateOfBirth ||
    !patient?.phone ||
    !patient?.email ||
    !patient?.addressLine1 ||
    !patient?.city ||
    !patient?.stateOfResidence ||
    !patient?.postalCode
  );
}

function missingDemographicFields(
  patient?: Parameters<typeof patientDemographicsMissing>[0],
) {
  const missing: string[] = [];
  const raw = patient?.displayName?.trim();
  if (!raw || raw === "Encrypted patient intake") missing.push("name");
  if (!patient?.dateOfBirth) missing.push("date of birth");
  if (!patient?.phone) missing.push("phone");
  if (!patient?.email) missing.push("email");
  if (!patient?.addressLine1) missing.push("address");
  if (!patient?.city) missing.push("city");
  if (!patient?.stateOfResidence) missing.push("state");
  if (!patient?.postalCode) missing.push("ZIP");
  return missing;
}

function formatAddress(patient: {
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  stateOfResidence?: string;
  postalCode?: string;
}) {
  const line1 = [patient.addressLine1, patient.addressLine2]
    .filter(Boolean)
    .join(" ");
  const cityState = [
    patient.city,
    [patient.stateOfResidence, patient.postalCode].filter(Boolean).join(" "),
  ]
    .filter(Boolean)
    .join(", ");
  return [line1, cityState].filter(Boolean).join(", ") || null;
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
  ctx: QueryCtx | MutationCtx,
  actorClerkUserId: string,
  patientId: Id<"patients">,
  devRole?: AppRole,
) {
  const actor = await getAppUser(ctx, actorClerkUserId);
  if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
  const effectiveRole = effectiveStaffRole(actor.role as AppRole, devRole);
  if (!isStaff(effectiveRole)) throw new ConvexError("Not authorized.");

  const therapistId = await resolveTherapistIdForActor(ctx, actorClerkUserId);
  const assignments = await ctx.db
    .query("therapistPatientAssignments")
    .withIndex("by_patient", (q) => q.eq("patientId", patientId))
    .collect();

  const activeAssignment =
    assignments.find((assignment) => assignment.active) ??
    assignments[0] ??
    null;

  if (effectiveRole === "therapist") {
    const ownsPatient = assignments.some(
      (assignment) =>
        assignment.active &&
        therapistId !== null &&
        assignment.therapistId === therapistId,
    );
    const hasAppointment =
      therapistId !== null &&
      (await ctx.db
        .query("appointments")
        .withIndex("by_patient", (q) => q.eq("patientId", patientId))
        .filter((q) => q.eq(q.field("therapistId"), therapistId))
        .first());
    if (!ownsPatient && !hasAppointment) {
      throw new ConvexError("Not authorized.");
    }
  }

  return {
    actor,
    role: effectiveRole,
    therapistId,
    activeAssignment,
  };
}

function clamp(value: string | undefined, max: number) {
  const trimmed = value?.trim();
  return trimmed ? trimmed.slice(0, max) : undefined;
}

function requireEditableAccess(
  access: Awaited<ReturnType<typeof requireChartAccess>>,
) {
  if (
    access.role !== "therapist" &&
    access.role !== "supervisor" &&
    access.role !== "admin"
  ) {
    throw new ConvexError("Not authorized.");
  }
}

function formatTitleFromHomework(snapshotJson: string, fallback?: string) {
  try {
    const parsed = JSON.parse(snapshotJson) as { title?: string };
    return fallback ?? parsed.title ?? "Homework";
  } catch {
    return fallback ?? "Homework";
  }
}

export const listAssignableTherapistsForStaff = query({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    patientId: v.id("patients"),
  },
  handler: async (ctx, args) => {
    const access = await requireChartAccess(
      ctx,
      args.actorClerkUserId,
      args.patientId,
      args.devRole,
    );
    requireEditableAccess(access);

    const therapists =
      access.role === "therapist"
        ? access.therapistId
          ? [await ctx.db.get(access.therapistId)].filter(
              (therapist): therapist is NonNullable<typeof therapist> =>
                Boolean(therapist),
            )
          : []
        : await ctx.db.query("therapists").collect();

    return therapists
      .filter((therapist) => therapist.status !== "inactive")
      .sort((a, b) => a.displayName.localeCompare(b.displayName))
      .map((therapist) => ({
        therapistId: therapist._id,
        displayName: therapist.displayName,
        email: therapist.email,
        credentials: therapist.credentials ?? null,
      }));
  },
});

export const getSummaryForStaff = query({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    patientId: v.id("patients"),
  },
  handler: async (ctx, args) => {
    const access = await requireChartAccess(
      ctx,
      args.actorClerkUserId,
      args.patientId,
      args.devRole,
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
    const appointmentTherapistIds = Array.from(
      new Set(
        [...upcoming, ...past].map((appointment) => appointment.therapistId),
      ),
    );
    const appointmentTherapists = await Promise.all(
      appointmentTherapistIds.map(async (therapistId) => ({
        therapistId,
        therapist: await ctx.db.get(therapistId),
      })),
    );
    const appointmentTherapistById = new Map(
      appointmentTherapists.map((row) => [row.therapistId, row.therapist]),
    );
    const canOpenAppointment = (therapistId: Id<"therapists">) =>
      access.role === "admin" ||
      access.role === "supervisor" ||
      (access.therapistId !== null && access.therapistId === therapistId);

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
      (auth) =>
        auth.status === "approved" || auth.status === "partial_approved",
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
        displayName: patientDisplayName(patient),
        rawDisplayName: patient.displayName,
        demographicsMissing: patientDemographicsMissing(patient),
        missingDemographicFields: missingDemographicFields(patient),
        status: patient.status,
        dateOfBirth: patient.dateOfBirth ?? null,
        email: patient.email ?? null,
        phone: patient.phone ?? null,
        addressLine1: patient.addressLine1 ?? null,
        addressLine2: patient.addressLine2 ?? null,
        city: patient.city ?? null,
        stateOfResidence: patient.stateOfResidence ?? null,
        postalCode: patient.postalCode ?? null,
        formattedAddress: formatAddress(patient),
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
          therapistId: appointment.therapistId,
          therapistDisplayName:
            appointmentTherapistById.get(appointment.therapistId)
              ?.displayName ?? "Assigned therapist",
          canOpenSession: canOpenAppointment(appointment.therapistId),
          startsAt: appointment.startsAt,
          endsAt: appointment.endsAt,
          status: appointment.status,
          visitType: appointment.visitType,
          modality: appointment.modality ?? "telehealth",
        })),
        recent: past.map((appointment) => ({
          appointmentId: appointment._id,
          therapistId: appointment.therapistId,
          therapistDisplayName:
            appointmentTherapistById.get(appointment.therapistId)
              ?.displayName ?? "Assigned therapist",
          canOpenSession: canOpenAppointment(appointment.therapistId),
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

export const updateDemographicsForStaff = mutation({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    patientId: v.id("patients"),
    displayName: v.string(),
    dateOfBirth: v.optional(v.string()),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    addressLine1: v.optional(v.string()),
    addressLine2: v.optional(v.string()),
    city: v.optional(v.string()),
    stateOfResidence: v.optional(v.string()),
    postalCode: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const access = await requireChartAccess(
      ctx,
      args.actorClerkUserId,
      args.patientId,
      args.devRole,
    );
    requireEditableAccess(access);

    const displayName = args.displayName.trim();
    if (!displayName) {
      throw new ConvexError("Patient name is required.");
    }

    const now = Date.now();
    await ctx.db.patch(args.patientId, {
      displayName: displayName.slice(0, 120),
      dateOfBirth: clamp(args.dateOfBirth, 16),
      phone: clamp(args.phone, 40),
      email: clamp(args.email, 180),
      addressLine1: clamp(args.addressLine1, 160),
      addressLine2: clamp(args.addressLine2, 120),
      city: clamp(args.city, 80),
      stateOfResidence: clamp(args.stateOfResidence, 20)?.toUpperCase(),
      postalCode: clamp(args.postalCode, 20),
      updatedAt: now,
    });

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "patient_demographics.updated",
      resourceType: "patient",
      resourceId: String(args.patientId),
      metadata: JSON.stringify({
        source: "staff_chart",
        updatedFields: [
          "displayName",
          "dateOfBirth",
          "phone",
          "email",
          "address",
        ],
      }),
      createdAt: now,
    });
  },
});

export const updateAssignmentForStaff = mutation({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    patientId: v.id("patients"),
    therapistId: v.optional(v.id("therapists")),
  },
  handler: async (ctx, args) => {
    const access = await requireChartAccess(
      ctx,
      args.actorClerkUserId,
      args.patientId,
      args.devRole,
    );
    requireEditableAccess(access);

    if (access.role === "therapist") {
      if (!access.therapistId || args.therapistId !== access.therapistId) {
        throw new ConvexError(
          "Therapists can only assign patients to themselves.",
        );
      }
    }

    if (args.therapistId) {
      const therapist = await ctx.db.get(args.therapistId);
      if (!therapist || therapist.status === "inactive") {
        throw new ConvexError("Therapist not found.");
      }
    }

    const now = Date.now();
    const assignments = await ctx.db
      .query("therapistPatientAssignments")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .collect();

    for (const assignment of assignments) {
      if (assignment.active) {
        await ctx.db.patch(assignment._id, { active: false });
      }
    }

    if (args.therapistId) {
      const existing = assignments.find(
        (assignment) => assignment.therapistId === args.therapistId,
      );

      if (existing) {
        await ctx.db.patch(existing._id, {
          active: true,
          assignedAt: now,
        });
      } else {
        await ctx.db.insert("therapistPatientAssignments", {
          patientId: args.patientId,
          therapistId: args.therapistId,
          assignedAt: now,
          active: true,
        });
      }
    }

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: args.therapistId
        ? "patient_assignment.updated"
        : "patient_assignment.removed",
      resourceType: "patient",
      resourceId: String(args.patientId),
      metadata: JSON.stringify({
        source: "staff_chart",
        therapistId: args.therapistId ? String(args.therapistId) : null,
      }),
      createdAt: now,
    });
  },
});

export const addDiagnosisForStaff = mutation({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    patientId: v.id("patients"),
    icd10Code: v.string(),
    icd10Title: v.string(),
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
    onsetDate: v.optional(v.string()),
    rationale: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const access = await requireChartAccess(
      ctx,
      args.actorClerkUserId,
      args.patientId,
      args.devRole,
    );
    requireEditableAccess(access);
    const therapistId =
      access.therapistId ?? access.activeAssignment?.therapistId;
    if (!therapistId) {
      throw new ConvexError("Therapist profile not found.");
    }

    const code = args.icd10Code.trim().toUpperCase();
    const title = args.icd10Title.trim();
    if (!code || !title) {
      throw new ConvexError("Diagnosis code and title are required.");
    }

    const now = Date.now();
    const diagnosisId = await ctx.db.insert("patientDiagnoses", {
      patientId: args.patientId,
      therapistId,
      recordedByClerkUserId: args.actorClerkUserId,
      axis: args.axis,
      status: args.status,
      icd10Code: code.slice(0, 20),
      icd10Title: title.slice(0, 120),
      onsetDate: clamp(args.onsetDate, 16),
      rationale: clamp(args.rationale, 2000),
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "diagnosis.added",
      resourceType: "patientDiagnosis",
      resourceId: String(diagnosisId),
      metadata: JSON.stringify({
        patientId: String(args.patientId),
        code,
        axis: args.axis,
        source: "staff_chart",
      }),
      createdAt: now,
    });
  },
});

export const addScreeningForStaff = mutation({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    patientId: v.id("patients"),
    screeningType: v.union(
      v.literal("phq9"),
      v.literal("gad7"),
      v.literal("cssrs"),
    ),
    totalScore: v.number(),
    severity: v.union(
      v.literal("minimal"),
      v.literal("mild"),
      v.literal("moderate"),
      v.literal("moderately_severe"),
      v.literal("severe"),
      v.literal("low"),
      v.literal("high"),
      v.literal("imminent"),
    ),
    highRisk: v.boolean(),
    interpretation: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const access = await requireChartAccess(
      ctx,
      args.actorClerkUserId,
      args.patientId,
      args.devRole,
    );
    requireEditableAccess(access);

    const now = Date.now();
    const totalScore = Math.max(0, Math.min(99, Math.round(args.totalScore)));
    const screeningId = await ctx.db.insert("screenings", {
      clerkUserId: args.actorClerkUserId,
      patientId: args.patientId,
      screeningType: args.screeningType,
      responses: [],
      totalScore,
      severity: args.severity,
      interpretation:
        clamp(args.interpretation, 500) ??
        `${args.screeningType.toUpperCase()} score ${totalScore}`,
      q9Score: 0,
      highRisk: args.highRisk,
      completedAt: now,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "screening.added",
      resourceType: "screening",
      resourceId: String(screeningId),
      metadata: JSON.stringify({
        patientId: String(args.patientId),
        screeningType: args.screeningType,
        totalScore,
        source: "staff_chart",
      }),
      createdAt: now,
    });
  },
});

export const createTreatmentPlanForStaff = mutation({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    patientId: v.id("patients"),
    title: v.string(),
    summary: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const access = await requireChartAccess(
      ctx,
      args.actorClerkUserId,
      args.patientId,
      args.devRole,
    );
    requireEditableAccess(access);
    const therapistId =
      access.therapistId ?? access.activeAssignment?.therapistId;
    if (!therapistId) {
      throw new ConvexError("Therapist profile not found.");
    }

    const latest = await ctx.db
      .query("treatmentPlans")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .order("desc")
      .first();
    const now = Date.now();
    const planId = await ctx.db.insert("treatmentPlans", {
      patientId: args.patientId,
      therapistId,
      status: "draft",
      version: (latest?.version ?? 0) + 1,
      title: (args.title.trim() || "Treatment plan").slice(0, 120),
      summary: clamp(args.summary, 3000) ?? "",
      diagnoses: [],
      nextReviewDueAt: now + 90 * 24 * 60 * 60 * 1000,
      requiresPatientAcknowledgment: true,
      createdAt: now,
      updatedAt: now,
    });

    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "treatment_plan_created",
      resourceType: "treatmentPlan",
      resourceId: String(planId),
      metadata: JSON.stringify({
        patientId: String(args.patientId),
        source: "staff_chart",
      }),
      createdAt: now,
    });

    return { planId };
  },
});
