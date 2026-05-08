import { v } from "convex/values";

import { mutation, query, type MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";

const seedPrefix = "dev-seed";
const dayMs = 24 * 60 * 60 * 1000;

function atLocalHour(hour: number, minute = 0, offsetDays = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  date.setHours(hour, minute, 0, 0);
  return date.getTime();
}

function isoDate(offsetDays = 0) {
  return new Date(Date.now() + offsetDays * dayMs).toISOString().slice(0, 10);
}

async function ensureAppUser(
  ctx: MutationCtx,
  args: {
    clerkUserId: string;
    email?: string;
    firstName?: string;
    lastName?: string;
    role: AppRole;
  },
) {
  const now = Date.now();
  const existing = await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", args.clerkUserId))
    .unique();

  const patch = {
    email: args.email,
    firstName: args.firstName,
    lastName: args.lastName,
    role: args.role,
    mfaRequired: args.role !== "patient",
    emailVerified: true,
    twoFactorEnabled: false,
    deletedAt: undefined,
    updatedAt: now,
    lastSignInAt: now,
  };

  if (existing) {
    await ctx.db.patch(existing._id, patch);
    return existing._id;
  }

  return await ctx.db.insert("appUsers", {
    clerkUserId: args.clerkUserId,
    ...patch,
    createdAt: now,
  });
}

async function ensureSettings(
  ctx: MutationCtx,
  clerkUserId: string,
  patch: {
    preferredName?: string;
    phone?: string;
    timezone?: string;
    licenseType?: string;
    licenseNumber?: string;
    licenseState?: string;
    licenseExpiresAt?: string;
    npiNumber?: string;
  },
) {
  const now = Date.now();
  const existing = await ctx.db
    .query("userSettings")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();

  const base = {
    preferredName: patch.preferredName,
    phone: patch.phone,
    timezone: patch.timezone ?? "America/New_York",
    notificationEmail: true,
    notificationSms: true,
    appointmentReminders: true,
    billingNotifications: true,
    productUpdates: false,
    licenseType: patch.licenseType,
    licenseNumber: patch.licenseNumber,
    licenseState: patch.licenseState,
    licenseExpiresAt: patch.licenseExpiresAt,
    npiNumber: patch.npiNumber,
    updatedAt: now,
  };

  if (existing) {
    await ctx.db.patch(existing._id, base);
    return existing._id;
  }

  return await ctx.db.insert("userSettings", {
    clerkUserId,
    ...base,
    createdAt: now,
  });
}

async function ensureTherapist(
  ctx: MutationCtx,
  args: {
    displayName: string;
    email: string;
    clerkUserId?: string;
    specialties: string[];
    languages: string[];
    acceptedInsurance: string[];
    shortBio: string;
    licenseType: string;
    licenseNumber: string;
    npiNumber: string;
  },
) {
  const now = Date.now();
  const existing = await ctx.db
    .query("therapists")
    .withIndex("by_email", (q) => q.eq("email", args.email))
    .unique();

  const patch = {
    displayName: args.displayName,
    email: args.email,
    clerkUserId: args.clerkUserId,
    phone: "555-0100",
    shortBio: args.shortBio,
    bio: `${args.shortBio} This demo profile is seeded for local workflow testing.`,
    treatmentApproach: "CBT, trauma-informed care, motivational interviewing",
    credentials: `${args.licenseType}, Medicaid enrolled`,
    licenseType: args.licenseType,
    licenseNumber: args.licenseNumber,
    npiNumber: args.npiNumber,
    taxonomyCode: "101YM0800X",
    licenseExpiration: "2027-12-31",
    clinicianLevel: "licensed" as const,
    medicaidEnrollmentStatus: "enrolled" as const,
    licenseStates: ["NY", "NJ"],
    specialties: args.specialties,
    modalities: ["CBT", "DBT skills", "family systems"],
    languages: args.languages,
    acceptedInsurance: args.acceptedInsurance,
    availabilityMode: "weekday_days",
    acceptingNewPatients: true,
    pendingBioStatus: "none" as const,
    status: "active" as const,
    timezone: "America/New_York",
    bufferMinutes: 10,
    updatedAt: now,
  };

  if (existing) {
    await ctx.db.patch(existing._id, patch);
    return existing._id;
  }

  return await ctx.db.insert("therapists", {
    ...patch,
    createdAt: now,
  });
}

async function ensurePatient(
  ctx: MutationCtx,
  args: {
    displayName: string;
    clerkUserId?: string;
    email: string;
    phone: string;
    dateOfBirth: string;
    status: "intake" | "active" | "inactive" | "archived";
  },
) {
  const now = Date.now();
  const existing = args.clerkUserId
    ? await ctx.db
        .query("patients")
        .withIndex("by_clerk_user_id", (q) =>
          q.eq("clerkUserId", args.clerkUserId),
        )
        .unique()
    : (
        await ctx.db
          .query("patients")
          .withIndex("by_display_name", (q) => q.eq("displayName", args.displayName))
          .take(1)
      )[0];

  const patch = {
    clerkUserId: args.clerkUserId,
    displayName: args.displayName,
    dateOfBirth: args.dateOfBirth,
    email: args.email,
    phone: args.phone,
    registrationStep: 5,
    registrationCompletedAt: now - 7 * dayMs,
    status: args.status,
    updatedAt: now,
  };

  if (existing) {
    await ctx.db.patch(existing._id, patch);
    return existing._id;
  }

  return await ctx.db.insert("patients", {
    ...patch,
    createdAt: now,
  });
}

async function ensureAvailability(ctx: MutationCtx, therapistId: Id<"therapists">) {
  const existing = await ctx.db
    .query("therapistAvailability")
    .withIndex("by_therapist", (q) => q.eq("therapistId", therapistId))
    .collect();
  if (existing.length) return;

  const now = Date.now();
  for (const weekday of [1, 2, 3, 4, 5]) {
    await ctx.db.insert("therapistAvailability", {
      therapistId,
      timezone: "America/New_York",
      kind: "weekly_rule",
      status: "available",
      visitTypes: ["initial", "individual", "family"],
      weekday,
      startMinuteLocal: 9 * 60,
      endMinuteLocal: 17 * 60,
      createdAt: now,
      updatedAt: now,
    });
  }
}

async function ensureAppointment(
  ctx: MutationCtx,
  args: {
    patientId: Id<"patients">;
    therapistId: Id<"therapists">;
    startsAt: number;
    durationMinutes: number;
    status: "scheduled" | "completed" | "cancelled" | "no_show";
    visitType: "initial" | "individual" | "family" | "group";
    actorClerkUserId: string;
    authorizationId?: Id<"authorizations">;
    authorizationNumber?: string;
    copayCents?: number;
  },
) {
  const existing = (
    await ctx.db
      .query("appointments")
      .withIndex("by_therapist", (q) => q.eq("therapistId", args.therapistId))
      .filter((q) => q.eq(q.field("startsAt"), args.startsAt))
      .filter((q) => q.eq(q.field("patientId"), args.patientId))
      .take(1)
  )[0];

  const now = Date.now();
  const patch = {
    patientId: args.patientId,
    therapistId: args.therapistId,
    startsAt: args.startsAt,
    endsAt: args.startsAt + args.durationMinutes * 60 * 1000,
    durationMinutes: args.durationMinutes,
    modality: "telehealth" as const,
    status: args.status,
    visitType: args.visitType,
    bookedByClerkUserId: args.actorClerkUserId,
    authorizationId: args.authorizationId,
    authorizationNumber: args.authorizationNumber,
    copayCents: args.copayCents,
    confirmationEmailStatus: "sent" as const,
    confirmationSmsStatus: "sent" as const,
    updatedAt: now,
  };

  if (existing) {
    await ctx.db.patch(existing._id, patch);
    return existing._id;
  }

  return await ctx.db.insert("appointments", {
    ...patch,
    createdAt: now,
  });
}

async function ensureSession(
  ctx: MutationCtx,
  appointmentId: Id<"appointments">,
  patientId: Id<"patients">,
  therapistId: Id<"therapists">,
  status: "pending" | "in_progress" | "completed" | "locked",
) {
  const existing = await ctx.db
    .query("sessions")
    .withIndex("by_appointment", (q) => q.eq("appointmentId", appointmentId))
    .unique();
  const now = Date.now();
  if (existing) {
    await ctx.db.patch(existing._id, {
      status,
      waitingRoomStatus: status === "pending" ? "not_waiting" : "admitted",
      updatedAt: now,
    });
    return existing._id;
  }

  return await ctx.db.insert("sessions", {
    appointmentId,
    patientId,
    therapistId,
    status,
    waitingRoomStatus: status === "pending" ? "not_waiting" : "admitted",
    dailyRoomName: `${seedPrefix}-${String(appointmentId)}`,
    consentVersion: "telehealth-v1",
    patientConsentedAt: now - dayMs,
    therapistConsentedAt: now - dayMs,
    callMode: "video",
    transcriptionEnabled: true,
    startedAt: status === "completed" ? now - 3 * dayMs : undefined,
    endedAt: status === "completed" ? now - 3 * dayMs + 50 * 60 * 1000 : undefined,
    createdAt: now,
    updatedAt: now,
  });
}

async function ensureAssignment(
  ctx: MutationCtx,
  therapistId: Id<"therapists">,
  patientId: Id<"patients">,
  nextSessionAt?: number,
  lastSessionAt?: number,
) {
  const existing = await ctx.db
    .query("therapistPatientAssignments")
    .withIndex("by_patient", (q) => q.eq("patientId", patientId))
    .unique();
  const now = Date.now();
  const patch = {
    therapistId,
    patientId,
    assignedAt: now - 30 * dayMs,
    lastSessionAt,
    nextSessionAt,
    active: true,
  };
  if (existing) {
    await ctx.db.patch(existing._id, patch);
    return existing._id;
  }
  return await ctx.db.insert("therapistPatientAssignments", patch);
}

async function ensureClinicalNote(
  ctx: MutationCtx,
  patientId: Id<"patients">,
  therapistId: Id<"therapists">,
  appointmentId: Id<"appointments">,
  status: "draft" | "pending_signature" | "signed" | "overdue",
  dueAt: number,
) {
  const existing = (
    await ctx.db
      .query("clinicalNotes")
      .withIndex("by_patient", (q) => q.eq("patientId", patientId))
      .filter((q) => q.eq(q.field("appointmentId"), appointmentId))
      .take(1)
  )[0];
  const now = Date.now();
  const patch = {
    patientId,
    therapistId,
    appointmentId,
    status,
    dueAt,
    sessionDate: now - dayMs,
    signedAt: status === "signed" ? now - 12 * 60 * 60 * 1000 : undefined,
    updatedAt: now,
  };
  if (existing) {
    await ctx.db.patch(existing._id, patch);
    return existing._id;
  }
  return await ctx.db.insert("clinicalNotes", {
    ...patch,
    createdAt: now,
  });
}

async function ensurePatientAppointmentStats(
  ctx: MutationCtx,
  patientId: Id<"patients">,
  stats: {
    noShowCount: number;
    lateCancelCount: number;
    sameDayRescheduleCount: number;
    lastFiveOutcomes: Array<
      "kept" | "cancelled" | "late_cancel" | "no_show" | "rescheduled"
    >;
  },
) {
  const existing = await ctx.db
    .query("patientAppointmentStats")
    .withIndex("by_patient", (q) => q.eq("patientId", patientId))
    .unique();
  const patch = {
    patientId,
    ...stats,
    updatedAt: Date.now(),
  };
  if (existing) {
    await ctx.db.patch(existing._id, patch);
    return existing._id;
  }
  return await ctx.db.insert("patientAppointmentStats", patch);
}

export const seedDemo = mutation({
  args: {
    actorClerkUserId: v.string(),
    actorEmail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const actorEmail = args.actorEmail ?? "demo.therapist@example.test";

    await ensureAppUser(ctx, {
      clerkUserId: args.actorClerkUserId,
      email: actorEmail,
      firstName: "Demo",
      lastName: "Therapist",
      role: "therapist",
    });
    await ensureSettings(ctx, args.actorClerkUserId, {
      preferredName: "Demo Therapist",
      phone: "555-0110",
      timezone: "America/New_York",
      licenseType: "LCSW",
      licenseNumber: "NY-DEV-1001",
      licenseState: "NY",
      licenseExpiresAt: "2027-12-31",
      npiNumber: "1999999999",
    });

    const therapistId = await ensureTherapist(ctx, {
      displayName: "Dr. Maya Chen, LCSW",
      email: actorEmail,
      clerkUserId: args.actorClerkUserId,
      specialties: ["Anxiety", "Depression", "Trauma", "Adolescent therapy"],
      languages: ["English", "Spanish"],
      acceptedInsurance: ["NY Medicaid", "Aetna Medicaid", "Self-pay"],
      shortBio: "Warm, structured therapist focused on practical coping skills.",
      licenseType: "LCSW",
      licenseNumber: "NY-DEV-1001",
      npiNumber: "1999999999",
    });

    const secondTherapistId = await ensureTherapist(ctx, {
      displayName: "Jordan Rivera, LMHC",
      email: "jordan.rivera.demo@example.test",
      specialties: ["Family therapy", "Grief", "Life transitions"],
      languages: ["English"],
      acceptedInsurance: ["NY Medicaid", "United Medicaid"],
      shortBio: "Collaborative clinician for family systems and life transitions.",
      licenseType: "LMHC",
      licenseNumber: "NY-DEV-2020",
      npiNumber: "1888888888",
    });

    const patientId = await ensurePatient(ctx, {
      clerkUserId: args.actorClerkUserId,
      displayName: "Jamie Demo",
      email: actorEmail,
      phone: "555-0144",
      dateOfBirth: "1994-04-15",
      status: "active",
    });
    const patientA = await ensurePatient(ctx, {
      displayName: "Avery Johnson",
      email: "avery.johnson.demo@example.test",
      phone: "555-0145",
      dateOfBirth: "1991-02-10",
      status: "active",
    });
    const patientB = await ensurePatient(ctx, {
      displayName: "Sam Patel",
      email: "sam.patel.demo@example.test",
      phone: "555-0146",
      dateOfBirth: "1987-09-22",
      status: "active",
    });
    const patientC = await ensurePatient(ctx, {
      displayName: "Riley Morgan",
      email: "riley.morgan.demo@example.test",
      phone: "555-0147",
      dateOfBirth: "2007-11-03",
      status: "intake",
    });

    await ensureAvailability(ctx, therapistId);
    await ensureAvailability(ctx, secondTherapistId);

    const authorizationId = await ctx.db.insert("authorizations", {
      patientId: patientA,
      payerName: "NY Medicaid",
      serviceTypes: ["individual"],
      status: "approved",
      authorizedUnits: 12,
      startDateIso: isoDate(-20),
      endDateIso: isoDate(25),
      authorizationNumber: "AUTH-DEMO-1422",
      clinicalJustification: "Demo authorization for sample schedule testing.",
      requestedAt: now - 20 * dayMs,
      submittedAt: now - 19 * dayMs,
      decidedAt: now - 18 * dayMs,
      createdByClerkUserId: args.actorClerkUserId,
      updatedByClerkUserId: args.actorClerkUserId,
      createdAt: now - 20 * dayMs,
      updatedAt: now,
    });

    const appt1 = await ensureAppointment(ctx, {
      patientId: patientA,
      therapistId,
      startsAt: atLocalHour(9, 0),
      durationMinutes: 53,
      status: "scheduled",
      visitType: "individual",
      actorClerkUserId: args.actorClerkUserId,
      authorizationId,
      authorizationNumber: "AUTH-DEMO-1422",
      copayCents: 0,
    });
    const appt2 = await ensureAppointment(ctx, {
      patientId: patientB,
      therapistId,
      startsAt: atLocalHour(11, 30),
      durationMinutes: 45,
      status: "scheduled",
      visitType: "individual",
      actorClerkUserId: args.actorClerkUserId,
      copayCents: 1500,
    });
    const appt3 = await ensureAppointment(ctx, {
      patientId,
      therapistId,
      startsAt: atLocalHour(15, 0),
      durationMinutes: 53,
      status: "scheduled",
      visitType: "individual",
      actorClerkUserId: args.actorClerkUserId,
      copayCents: 0,
    });
    const completedAppt = await ensureAppointment(ctx, {
      patientId: patientA,
      therapistId,
      startsAt: atLocalHour(10, 0, -3),
      durationMinutes: 53,
      status: "completed",
      visitType: "individual",
      actorClerkUserId: args.actorClerkUserId,
      authorizationId,
      authorizationNumber: "AUTH-DEMO-1422",
    });

    await ensureAssignment(ctx, therapistId, patientA, atLocalHour(9, 0), atLocalHour(10, 0, -3));
    await ensureAssignment(ctx, therapistId, patientB, atLocalHour(11, 30), atLocalHour(13, 0, -8));
    await ensureAssignment(ctx, therapistId, patientId, atLocalHour(15, 0), atLocalHour(15, 0, -7));
    await ensureAssignment(ctx, secondTherapistId, patientC, undefined, undefined);

    await ensurePatientAppointmentStats(ctx, patientB, {
      noShowCount: 2,
      lateCancelCount: 1,
      sameDayRescheduleCount: 1,
      lastFiveOutcomes: ["kept", "no_show", "kept", "late_cancel", "kept"],
    });

    await ctx.db.insert("appointmentNoShowPredictions", {
      appointmentId: appt2,
      patientId: patientB,
      therapistId,
      probability: 0.46,
      model: "dev-rules-v1",
      promptVersion: "none",
      rationale: "Recent late cancellation pattern and no confirmation yet.",
      features: JSON.stringify({ recentMisses: 2, confirmed: false }),
      createdAt: now,
      updatedAt: now,
      expiresAt: now + dayMs,
    });

    const sessionId = await ensureSession(ctx, completedAppt, patientA, therapistId, "completed");
    await ensureSession(ctx, appt1, patientA, therapistId, "pending");
    await ensureSession(ctx, appt2, patientB, therapistId, "pending");
    await ensureSession(ctx, appt3, patientId, therapistId, "pending");

    await ensureClinicalNote(ctx, patientA, therapistId, completedAppt, "overdue", now - dayMs);
    await ensureClinicalNote(ctx, patientB, therapistId, appt2, "draft", now + dayMs);

    const note = await ctx.db.insert("notes", {
      sessionId,
      patientId: patientA,
      therapistId,
      noteType: "progress",
      template: "soap",
      status: "awaiting_supervisor_review",
      body: "Demo SOAP note draft awaiting supervisor review.",
      createdByClerkUserId: args.actorClerkUserId,
      lastEditedByClerkUserId: args.actorClerkUserId,
      createdAt: now - dayMs,
      updatedAt: now,
    });
    const version = await ctx.db.insert("noteVersions", {
      noteId: note,
      sessionId,
      patientId: patientA,
      therapistId,
      template: "soap",
      fieldsJson: JSON.stringify({
        subjective: "Reports improved sleep and fewer panic symptoms.",
        objective: "Engaged, oriented, affect congruent.",
        assessment: "Anxiety symptoms improving with coping plan.",
        plan: "Continue weekly CBT and breathing practice homework.",
      }),
      origin: "ai",
      aiModel: "claude-sonnet-4-5",
      aiPromptVersion: "dev-seed",
      version: 1,
      createdByClerkUserId: args.actorClerkUserId,
      createdAt: now - dayMs,
    });
    await ctx.db.patch(note, {
      currentVersionId: version,
      lastAiDraftVersionId: version,
    });

    const screeningId = await ctx.db.insert("screenings", {
      clerkUserId: "sample-patient-avery",
      patientId: patientA,
      screeningType: "phq9",
      responses: [
        { questionId: "q1", score: 2 },
        { questionId: "q2", score: 2 },
        { questionId: "q9", score: 1 },
      ],
      totalScore: 13,
      severity: "moderate",
      interpretation: "Moderate symptoms, monitor safety item.",
      q9Score: 1,
      highRisk: true,
      completedAt: now - 2 * dayMs,
      createdAt: now - 2 * dayMs,
      updatedAt: now - 2 * dayMs,
    });
    await ctx.db.insert("clinicalAlerts", {
      clerkUserId: "sample-patient-avery",
      patientId: patientA,
      screeningId,
      alertType: "phq9_q9_positive",
      severity: "high",
      status: "open",
      message: "PHQ-9 item 9 positive on demo screening.",
      q9Score: 1,
      riskLevel: "low",
      totalScore: 13,
      emailStatus: "sent",
      smsStatus: "sent",
      primaryTherapistStatus: "notified",
      dashboardBannerStatus: "active",
      triggeredAt: now - 2 * dayMs,
      createdAt: now - 2 * dayMs,
      updatedAt: now - 2 * dayMs,
    });

    await ctx.db.insert("patientInsurance", {
      clerkUserId: args.actorClerkUserId,
      patientId,
      coverageStatus: "insured",
      coverageOrder: "primary",
      eligibilityMockScenario: "covered",
      ocrTextPreview: "NY Medicaid demo card - verified sample",
      confirmedAt: now - 5 * dayMs,
      retentionPolicy: "dev-sample",
      createdAt: now - 5 * dayMs,
      updatedAt: now,
    });

    for (const form of [
      ["hipaa_acknowledgment", "HIPAA Acknowledgment"],
      ["telehealth_informed_consent", "Telehealth Informed Consent"],
      ["financial_responsibility", "Financial Responsibility"],
    ] as const) {
      await ctx.db.insert("patientConsents", {
        clerkUserId: args.actorClerkUserId,
        patientId,
        formType: form[0],
        formVersion: "2026-dev",
        title: form[1],
        status: "signed",
        signedName: "Jamie Demo",
        signedAt: now - 5 * dayMs,
        emailDeliveryStatus: "sent",
        createdAt: now - 5 * dayMs,
        updatedAt: now - 5 * dayMs,
      });
    }

    const chargeId = await ctx.db.insert("charges", {
      sessionId,
      appointmentId: completedAppt,
      patientId: patientA,
      therapistId,
      status: "approved",
      cpt: "90834",
      icd10: ["F41.1"],
      modifiers: ["95"],
      placeOfService: "10",
      authorizationId,
      authorizationNumber: "AUTH-DEMO-1422",
      expectedReimbursementCents: 9250,
      patientOwesCents: 0,
      patientPaidCents: 0,
      revenueCategory: "insurance",
      dateOfServiceUtcMs: atLocalHour(10, 0, -3),
      approvedAt: now - 2 * dayMs,
      createdByClerkUserId: args.actorClerkUserId,
      approvedByClerkUserId: args.actorClerkUserId,
      createdAt: now - 2 * dayMs,
      updatedAt: now,
    });
    const claimId = await ctx.db.insert("claims", {
      chargeIds: [chargeId],
      status: "submitted",
      clearinghouse: "office_ally_mock",
      payerName: "NY Medicaid",
      payerCategory: "medicaid",
      edi837p: "ISA*00*DEV SAMPLE 837P*~",
      submittedAt: now - dayMs,
      externalClaimId: "CLM-DEMO-1001",
      earliestDosUtcMs: atLocalHour(10, 0, -3),
      daysFromDosToSubmission: 2,
      createdByClerkUserId: args.actorClerkUserId,
      createdAt: now - dayMs,
      updatedAt: now,
    });
    await ctx.db.insert("claimEvents", {
      claimId,
      actorClerkUserId: args.actorClerkUserId,
      eventType: "submitted",
      metadataJson: JSON.stringify({ source: "devSeed" }),
      createdAt: now - dayMs,
    });

    const planId = await ctx.db.insert("treatmentPlans", {
      patientId,
      therapistId,
      status: "active",
      version: 1,
      title: "Anxiety coping and continuity plan",
      summary: "Demo plan for weekly care, skills practice, and symptom tracking.",
      diagnoses: ["F41.1"],
      effectiveAt: now - 7 * dayMs,
      nextReviewDueAt: now + 60 * dayMs,
      requiresPatientAcknowledgment: true,
      createdAt: now - 7 * dayMs,
      updatedAt: now,
    });
    await ctx.db.insert("treatmentPlanGoals", {
      planId,
      patientId,
      title: "Reduce panic symptoms",
      measure: "Panic episodes per week",
      baseline: "4 per week",
      target: "1 or fewer per week",
      targetDate: now + 60 * dayMs,
      modalities: ["CBT"],
      frequency: "weekly",
      status: "in_progress",
      createdAt: now - 7 * dayMs,
      updatedAt: now,
    });

    await ctx.db.insert("homeworkAssignments", {
      patientId,
      therapistId,
      appointmentId: appt3,
      assignedByClerkUserId: args.actorClerkUserId,
      templateKey: "breathing-practice",
      templateSnapshotJson: JSON.stringify({
        title: "Breathing practice",
        prompt: "Practice paced breathing for five minutes.",
      }),
      customTitle: "Paced breathing practice",
      instructions: "Complete three short practices before the next session.",
      status: "started",
      assignedAt: now - dayMs,
      dueAt: now + 3 * dayMs,
      reminderCadenceDays: 2,
      createdAt: now - dayMs,
      updatedAt: now,
    });

    await ctx.db.insert("patientStatements", {
      patientId,
      clerkUserId: args.actorClerkUserId,
      status: "open",
      totalDueCents: 1500,
      dueDateIso: isoDate(14),
      payToken: `${seedPrefix}-statement-${args.actorClerkUserId}`,
      lastSentAt: now - dayMs,
      createdAt: now - dayMs,
      updatedAt: now,
    });

    return {
      seeded: true,
      actorClerkUserId: args.actorClerkUserId,
      therapistId,
      patientIds: [patientId, patientA, patientB, patientC],
      appointmentIds: [appt1, appt2, appt3, completedAppt],
      noteId: note,
      claimId,
    };
  },
});

export const summary = query({
  args: {},
  handler: async (ctx) => {
    const [
      appUsers,
      therapists,
      patients,
      appointments,
      clinicalAlerts,
      clinicalNotes,
      charges,
      claims,
    ] = await Promise.all([
      ctx.db.query("appUsers").collect(),
      ctx.db.query("therapists").collect(),
      ctx.db.query("patients").collect(),
      ctx.db.query("appointments").collect(),
      ctx.db.query("clinicalAlerts").collect(),
      ctx.db.query("clinicalNotes").collect(),
      ctx.db.query("charges").collect(),
      ctx.db.query("claims").collect(),
    ]);

    return {
      appUsers: appUsers.length,
      therapists: therapists.length,
      patients: patients.length,
      appointments: appointments.length,
      openClinicalAlerts: clinicalAlerts.filter((a) => a.status === "open")
        .length,
      pendingClinicalNotes: clinicalNotes.filter((n) => n.status !== "signed")
        .length,
      charges: charges.length,
      claims: claims.length,
    };
  },
});

export const seedTestSession = mutation({
  args: {
    actorClerkUserId: v.string(),
    actorEmail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    if (process.env.NODE_ENV === "production") {
      throw new Error("Dev seed is disabled in production.");
    }

    const now = Date.now();
    const actorEmail = args.actorEmail ?? "local.session.tester@example.test";
    await ensureAppUser(ctx, {
      clerkUserId: args.actorClerkUserId,
      email: actorEmail,
      firstName: "Session",
      lastName: "Tester",
      role: "therapist",
    });

    const therapistId = await ensureTherapist(ctx, {
      displayName: "Session Tester, LCSW",
      email: actorEmail,
      clerkUserId: args.actorClerkUserId,
      specialties: ["Telehealth testing"],
      languages: ["English"],
      acceptedInsurance: ["Medicaid"],
      shortBio: "Local dev therapist for E2E call testing.",
      licenseType: "LCSW",
      licenseNumber: "DEV-SESSION-1",
      npiNumber: "1777777777",
    });

    const patientId = await ensurePatient(ctx, {
      clerkUserId: args.actorClerkUserId,
      displayName: "Session Test Patient",
      email: actorEmail,
      phone: "555-0199",
      dateOfBirth: "1990-01-01",
      status: "active",
    });

    const appointmentId = await ensureAppointment(ctx, {
      patientId,
      therapistId,
      startsAt: now - 5 * 60 * 1000,
      durationMinutes: 53,
      status: "scheduled",
      visitType: "individual",
      actorClerkUserId: args.actorClerkUserId,
      copayCents: 0,
    });

    const sessionId = await ensureSession(
      ctx,
      appointmentId,
      patientId,
      therapistId,
      "pending",
    );
    await ensureAssignment(ctx, therapistId, patientId, now, now - dayMs);

    return {
      appointmentId,
      sessionId,
      therapistId,
      patientId,
      therapistPath: `/staff/open/therapist?next=/staff/session/${appointmentId}`,
      patientPath: `/patient/open?next=/patient/session/${appointmentId}`,
    };
  },
});
