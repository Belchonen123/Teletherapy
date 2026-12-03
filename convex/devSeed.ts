import { v } from "convex/values";

import { mutation, query, type MutationCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";

const seedPrefix = "dev-seed";
const dayMs = 24 * 60 * 60 * 1000;

function isStaffRole(role: AppRole) {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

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

async function ensureProviderPayerCredential(
  ctx: MutationCtx,
  args: {
    therapistId: Id<"therapists">;
    payerName: string;
    actorClerkUserId: string;
  },
) {
  const now = Date.now();
  const existing = await ctx.db
    .query("providerPayerCredentials")
    .withIndex("by_therapist", (q) =>
      q.eq("therapistId", args.therapistId).eq("payerName", args.payerName),
    )
    .unique();
  const patch = {
    stateCode: "TEST",
    status: "approved" as const,
    effectiveAt: now - 30 * dayMs,
    expiresAt: now + 365 * dayMs,
    notes: "Synthetic payer credential for Replay Lab claim scrub testing only.",
    updatedByClerkUserId: args.actorClerkUserId,
    updatedAt: now,
  };
  if (existing) {
    await ctx.db.patch(existing._id, patch);
    return existing._id;
  }
  return await ctx.db.insert("providerPayerCredentials", {
    therapistId: args.therapistId,
    payerName: args.payerName,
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
          .withIndex("by_display_name", (q) =>
            q.eq("displayName", args.displayName),
          )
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

async function ensureAvailability(
  ctx: MutationCtx,
  therapistId: Id<"therapists">,
) {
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
    endedAt:
      status === "completed" ? now - 3 * dayMs + 50 * 60 * 1000 : undefined,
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
      shortBio:
        "Warm, structured therapist focused on practical coping skills.",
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
      shortBio:
        "Collaborative clinician for family systems and life transitions.",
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

    await ensureAssignment(
      ctx,
      therapistId,
      patientA,
      atLocalHour(9, 0),
      atLocalHour(10, 0, -3),
    );
    await ensureAssignment(
      ctx,
      therapistId,
      patientB,
      atLocalHour(11, 30),
      atLocalHour(13, 0, -8),
    );
    await ensureAssignment(
      ctx,
      therapistId,
      patientId,
      atLocalHour(15, 0),
      atLocalHour(15, 0, -7),
    );
    await ensureAssignment(
      ctx,
      secondTherapistId,
      patientC,
      undefined,
      undefined,
    );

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

    const sessionId = await ensureSession(
      ctx,
      completedAppt,
      patientA,
      therapistId,
      "completed",
    );
    await ensureSession(ctx, appt1, patientA, therapistId, "pending");
    await ensureSession(ctx, appt2, patientB, therapistId, "pending");
    await ensureSession(ctx, appt3, patientId, therapistId, "pending");

    await ensureClinicalNote(
      ctx,
      patientA,
      therapistId,
      completedAppt,
      "overdue",
      now - dayMs,
    );
    await ensureClinicalNote(
      ctx,
      patientB,
      therapistId,
      appt2,
      "draft",
      now + dayMs,
    );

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
      summary:
        "Demo plan for weekly care, skills practice, and symptom tracking.",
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

export const updateLocalPatientDemographics = mutation({
  args: {
    patientId: v.id("patients"),
    displayName: v.string(),
    dateOfBirth: v.string(),
    email: v.string(),
    phone: v.string(),
    addressLine1: v.string(),
    addressLine2: v.optional(v.string()),
    city: v.string(),
    stateOfResidence: v.string(),
    postalCode: v.string(),
  },
  handler: async (ctx, args) => {
    const patient = await ctx.db.get(args.patientId);
    if (!patient) {
      throw new Error("Patient not found.");
    }

    const now = Date.now();
    await ctx.db.patch(args.patientId, {
      displayName: args.displayName.trim(),
      dateOfBirth: args.dateOfBirth,
      email: args.email.trim(),
      phone: args.phone.trim(),
      addressLine1: args.addressLine1.trim(),
      addressLine2: args.addressLine2?.trim() || undefined,
      city: args.city.trim(),
      stateOfResidence: args.stateOfResidence.trim().toUpperCase(),
      postalCode: args.postalCode.trim(),
      status: "active",
      registrationStep: 5,
      registrationCompletedAt: patient.registrationCompletedAt ?? now,
      updatedAt: now,
    });

    return await ctx.db.get(args.patientId);
  },
});

const agentPromptSeeds = [
  {
    key: "maya.intake_call_summary.v1",
    workerSlug: "maya",
    version: "v1_2026-05-14",
    systemPromptRef: "lib/anthropic/maya/intake-call-summary.ts",
  },
  {
    key: "iris.presenting_concern_summary.v1",
    workerSlug: "iris",
    version: "v1_2026-05-14",
    systemPromptRef: "lib/anthropic/intake/presenting-concern-summary.ts",
  },
  {
    key: "iris.intake_risk_classifier.v1",
    workerSlug: "iris",
    version: "v1_2026-05-14",
    systemPromptRef: "lib/anthropic/intake/risk-classifier.ts",
  },
  {
    key: "iris.insurance_card_cleanup.v1",
    workerSlug: "iris",
    version: "v1_2026-05-14",
    systemPromptRef: "lib/anthropic/intake/insurance-card-cleanup.ts",
  },
  {
    key: "clara.prior_auth_narrative.v1",
    workerSlug: "clara",
    version: "v1_2026-05-07",
    systemPromptRef: "lib/anthropic/billing/prior-auth-narrative.ts",
  },
  {
    key: "scribe.structured_note_draft.v1",
    workerSlug: "scribe",
    version: "v1_2026-05-14",
    systemPromptRef: "lib/anthropic/notes/structured-note-draft.ts",
  },
  {
    key: "clara.billing_review.v1",
    workerSlug: "clara",
    version: "v1",
    systemPromptRef: "lib/anthropic/billing/review.ts",
  },
  {
    key: "clara.claim_builder.v1",
    workerSlug: "clara",
    version: "v1_2026-05-14",
    systemPromptRef: "lib/anthropic/billing/claim-builder.ts",
  },
  {
    key: "dina.denial_classifier.v1",
    workerSlug: "dina",
    version: "v1_2026-05-14",
    systemPromptRef: "lib/anthropic/billing/denial-classifier.ts",
  },
  {
    key: "dina.appeal_drafter.v1",
    workerSlug: "dina",
    version: "v1_2026-05-14",
    systemPromptRef: "lib/anthropic/billing/appeal-drafter.ts",
  },
  {
    key: "marketing.review_response.v1",
    workerSlug: "marketing",
    version: "v1",
    systemPromptRef: "lib/anthropic/marketing/review-response.ts",
  },
  {
    key: "outcomes.synthesis.v1",
    workerSlug: "outcomes",
    version: "v1",
    systemPromptRef: "lib/anthropic/outcomes/synthesis.ts",
  },
];

const emptyJsonSchema = JSON.stringify({
  type: "object",
  properties: {},
});

const allWorkerSlugs = [
  "maya",
  "iris",
  "ezra",
  "nora",
  "scribe",
  "clara",
  "dina",
  "ramon",
  "marketing",
  "outcomes",
];

const forbiddenAgentActions = [
  "sign_clinical_note",
  "make_clinical_diagnosis",
  "issue_refund_without_approval",
  "finalize_crisis_assessment",
];

const agentToolSeeds = [
  {
    slug: "run_eligibility",
    workerSlugs: ["ezra"],
    sideEffectType: "external_call" as const,
    requiresApproval: false,
    status: "active" as const,
    permissionScope: "staff",
  },
  {
    slug: "check_authorization_status",
    workerSlugs: ["ezra"],
    sideEffectType: "write" as const,
    requiresApproval: false,
    status: "active" as const,
    permissionScope: "staff",
  },
  {
    slug: "draft_authorization_request",
    workerSlugs: ["ezra"],
    sideEffectType: "write" as const,
    requiresApproval: true,
    status: "active" as const,
    permissionScope: "staff",
  },
  {
    slug: "create_video_room",
    workerSlugs: ["nora"],
    sideEffectType: "external_call" as const,
    requiresApproval: false,
    status: "active" as const,
    permissionScope: "staff",
  },
  {
    slug: "rank_matches",
    workerSlugs: ["nora"],
    sideEffectType: "write" as const,
    requiresApproval: false,
    status: "active" as const,
    permissionScope: "staff",
  },
  {
    slug: "schedule_visit_reminders",
    workerSlugs: ["nora"],
    sideEffectType: "notify" as const,
    requiresApproval: false,
    status: "active" as const,
    permissionScope: "staff",
  },
  {
    slug: "send_sms",
    workerSlugs: ["maya", "nora", "iris"],
    sideEffectType: "notify" as const,
    requiresApproval: false,
    status: "active" as const,
    permissionScope: "staff",
  },
  {
    slug: "send_email",
    workerSlugs: ["maya", "nora", "clara"],
    sideEffectType: "notify" as const,
    requiresApproval: false,
    status: "active" as const,
    permissionScope: "staff",
  },
  {
    slug: "draft_prior_auth_narrative",
    workerSlugs: ["clara"],
    sideEffectType: "none" as const,
    requiresApproval: true,
    status: "active" as const,
    permissionScope: "staff",
  },
  {
    slug: "score_phq9",
    workerSlugs: ["iris"],
    sideEffectType: "write" as const,
    requiresApproval: false,
    status: "active" as const,
    permissionScope: "staff",
  },
  {
    slug: "score_gad7",
    workerSlugs: ["iris"],
    sideEffectType: "write" as const,
    requiresApproval: false,
    status: "active" as const,
    permissionScope: "staff",
  },
  {
    slug: "score_cssrs",
    workerSlugs: ["iris"],
    sideEffectType: "write" as const,
    requiresApproval: false,
    status: "active" as const,
    permissionScope: "staff",
  },
  {
    slug: "run_crisis_classifier",
    workerSlugs: ["maya", "scribe", "iris"],
    sideEffectType: "clinical" as const,
    requiresApproval: true,
    status: "active" as const,
    permissionScope: "clinical_staff",
  },
  {
    slug: "draft_soap_note",
    workerSlugs: ["scribe"],
    sideEffectType: "write" as const,
    requiresApproval: true,
    status: "active" as const,
    permissionScope: "clinical_staff",
  },
  {
    slug: "build_claim",
    workerSlugs: ["clara"],
    sideEffectType: "financial" as const,
    requiresApproval: true,
    status: "active" as const,
    permissionScope: "billing_staff",
  },
  {
    slug: "scrub_claim",
    workerSlugs: ["clara"],
    sideEffectType: "financial" as const,
    requiresApproval: false,
    status: "active" as const,
    permissionScope: "billing_staff",
  },
  {
    slug: "run_claim_scrubber",
    workerSlugs: ["clara"],
    sideEffectType: "none" as const,
    requiresApproval: false,
    status: "active" as const,
    permissionScope: "billing_staff",
  },
  {
    slug: "apply_safe_claim_repair",
    workerSlugs: ["clara"],
    sideEffectType: "financial" as const,
    requiresApproval: true,
    status: "active" as const,
    permissionScope: "billing_staff",
  },
  {
    slug: "queue_claim_batch",
    workerSlugs: ["clara"],
    sideEffectType: "financial" as const,
    requiresApproval: true,
    status: "active" as const,
    permissionScope: "billing_staff",
  },
  {
    slug: "generate_837p",
    workerSlugs: ["clara"],
    sideEffectType: "none" as const,
    requiresApproval: false,
    status: "active" as const,
    permissionScope: "billing_staff",
  },
  {
    slug: "validate_837p_local",
    workerSlugs: ["clara"],
    sideEffectType: "none" as const,
    requiresApproval: false,
    status: "active" as const,
    permissionScope: "billing_staff",
  },
  {
    slug: "validate_clearinghouse_sandbox",
    workerSlugs: ["clara"],
    sideEffectType: "external_call" as const,
    requiresApproval: false,
    status: "active" as const,
    permissionScope: "billing_staff",
  },
  {
    slug: "validate_optum_sandbox",
    workerSlugs: ["clara"],
    sideEffectType: "external_call" as const,
    requiresApproval: true,
    status: "active" as const,
    permissionScope: "billing_staff",
  },
  {
    slug: "submit_mock_clearinghouse",
    workerSlugs: ["clara"],
    sideEffectType: "financial" as const,
    requiresApproval: true,
    status: "active" as const,
    permissionScope: "billing_staff",
  },
  {
    slug: "ingest_999",
    workerSlugs: ["clara"],
    sideEffectType: "financial" as const,
    requiresApproval: true,
    status: "active" as const,
    permissionScope: "billing_staff",
  },
  {
    slug: "ingest_277ca",
    workerSlugs: ["clara"],
    sideEffectType: "financial" as const,
    requiresApproval: true,
    status: "active" as const,
    permissionScope: "billing_staff",
  },
  {
    slug: "ingest_835",
    workerSlugs: ["clara", "dina"],
    sideEffectType: "financial" as const,
    requiresApproval: true,
    status: "active" as const,
    permissionScope: "billing_staff",
  },
  {
    slug: "group_claim_batch",
    workerSlugs: ["clara"],
    sideEffectType: "financial" as const,
    requiresApproval: true,
    status: "active" as const,
    permissionScope: "billing_staff",
  },
  {
    slug: "calculate_patient_responsibility",
    workerSlugs: ["clara"],
    sideEffectType: "financial" as const,
    requiresApproval: false,
    status: "active" as const,
    permissionScope: "billing_staff",
  },
  {
    slug: "draft_appeal",
    workerSlugs: ["dina"],
    sideEffectType: "none" as const,
    requiresApproval: true,
    status: "active" as const,
    permissionScope: "billing_staff",
  },
  {
    slug: "classify_denial",
    workerSlugs: ["dina"],
    sideEffectType: "none" as const,
    requiresApproval: false,
    status: "active" as const,
    permissionScope: "billing_staff",
  },
  {
    slug: "assemble_denial_evidence",
    workerSlugs: ["dina"],
    sideEffectType: "none" as const,
    requiresApproval: false,
    status: "active" as const,
    permissionScope: "billing_staff",
  },
  {
    slug: "assemble_evidence_packet",
    workerSlugs: ["dina"],
    sideEffectType: "none" as const,
    requiresApproval: false,
    status: "active" as const,
    permissionScope: "billing_staff",
  },
  {
    slug: "recommend_recovery_path",
    workerSlugs: ["dina"],
    sideEffectType: "write" as const,
    requiresApproval: true,
    status: "active" as const,
    permissionScope: "billing_staff",
  },
  {
    slug: "draft_procedural_memory",
    workerSlugs: ["dina"],
    sideEffectType: "none" as const,
    requiresApproval: true,
    status: "active" as const,
    permissionScope: "billing_staff",
  },
  {
    slug: "create_human_escalation",
    workerSlugs: ["clara", "dina", "ezra", "nora", "scribe", "iris", "maya"],
    sideEffectType: "write" as const,
    requiresApproval: false,
    status: "active" as const,
    permissionScope: "staff",
  },
  {
    slug: "book_appointment",
    workerSlugs: ["nora"],
    sideEffectType: "write" as const,
    requiresApproval: false,
    status: "active" as const,
    permissionScope: "staff",
  },
  {
    slug: "lookup_caller_by_phone",
    workerSlugs: ["maya"],
    sideEffectType: "none" as const,
    requiresApproval: false,
    status: "disabled" as const,
    permissionScope: "sandbox_prompt10",
  },
  {
    slug: "create_lead_from_call",
    workerSlugs: ["maya"],
    sideEffectType: "write" as const,
    requiresApproval: false,
    status: "disabled" as const,
    permissionScope: "sandbox_prompt10",
  },
  {
    slug: "dispatch_intake_sms_sandbox",
    workerSlugs: ["maya", "iris"],
    sideEffectType: "notify" as const,
    requiresApproval: false,
    status: "disabled" as const,
    permissionScope: "sandbox_prompt10",
  },
  {
    slug: "escalate_to_human",
    workerSlugs: allWorkerSlugs,
    sideEffectType: "write" as const,
    requiresApproval: false,
    status: "active" as const,
    permissionScope: "staff",
  },
];

const agentWorkerSeeds = [
  {
    slug: "maya",
    displayName: "Maya",
    role: "front_door",
    allowedToolSlugs: [
      "lookup_caller_by_phone",
      "create_lead_from_call",
      "send_sms",
      "run_crisis_classifier",
      "dispatch_intake_sms_sandbox",
      "escalate_to_human",
    ],
    activeModel: "claude-haiku-4-5",
    costCeilingCentsDaily: 2000,
  },
  {
    slug: "iris",
    displayName: "Iris",
    role: "intake",
    allowedToolSlugs: [
      "score_phq9",
      "score_gad7",
      "score_cssrs",
      "run_crisis_classifier",
      "escalate_to_human",
    ],
    activeModel: "claude-sonnet-4-5",
    costCeilingCentsDaily: 1000,
  },
  {
    slug: "ezra",
    displayName: "Ezra",
    role: "eligibility",
    allowedToolSlugs: [
      "run_eligibility",
      "check_authorization_status",
      "draft_authorization_request",
      "escalate_to_human",
    ],
    activeModel: "claude-haiku-4-5",
    costCeilingCentsDaily: 500,
  },
  {
    slug: "nora",
    displayName: "Nora",
    role: "booking",
    allowedToolSlugs: [
      "book_appointment",
      "create_video_room",
      "rank_matches",
      "schedule_visit_reminders",
      "send_sms",
      "send_email",
      "escalate_to_human",
    ],
    activeModel: "claude-haiku-4-5",
    costCeilingCentsDaily: 500,
  },
  {
    slug: "scribe",
    displayName: "Scribe",
    role: "scribe",
    allowedToolSlugs: [
      "draft_soap_note",
      "run_crisis_classifier",
      "escalate_to_human",
    ],
    activeModel: "claude-sonnet-4-5",
    costCeilingCentsDaily: 5000,
  },
  {
    slug: "clara",
    displayName: "Clara",
    role: "billing",
    allowedToolSlugs: [
      "build_claim",
      "scrub_claim",
      "run_claim_scrubber",
      "apply_safe_claim_repair",
      "group_claim_batch",
      "queue_claim_batch",
      "generate_837p",
      "validate_837p_local",
      "validate_clearinghouse_sandbox",
      "validate_optum_sandbox",
      "submit_mock_clearinghouse",
      "ingest_999",
      "ingest_277ca",
      "ingest_835",
      "calculate_patient_responsibility",
      "draft_prior_auth_narrative",
      "escalate_to_human",
      "create_human_escalation",
    ],
    activeModel: "claude-sonnet-4-5",
    costCeilingCentsDaily: 2000,
    activePromptVersionKey: "clara.claim_builder.v1",
  },
  {
    slug: "dina",
    displayName: "Dina",
    role: "denials",
    allowedToolSlugs: [
      "classify_denial",
      "assemble_denial_evidence",
      "assemble_evidence_packet",
      "recommend_recovery_path",
      "draft_appeal",
      "draft_procedural_memory",
      "ingest_835",
      "escalate_to_human",
      "create_human_escalation",
    ],
    activeModel: "claude-sonnet-4-5",
    costCeilingCentsDaily: 2000,
    activePromptVersionKey: "dina.denial_classifier.v1",
  },
  {
    slug: "ramon",
    displayName: "Ramon",
    role: "human_loop",
    allowedToolSlugs: ["escalate_to_human"],
    activeModel: "claude-haiku-4-5",
    costCeilingCentsDaily: 200,
  },
  {
    slug: "marketing",
    displayName: "Marketing",
    role: "marketing_response",
    allowedToolSlugs: [],
    activeModel: "claude-haiku-4-5",
    costCeilingCentsDaily: 200,
  },
  {
    slug: "outcomes",
    displayName: "Outcomes",
    role: "outcomes_analysis",
    allowedToolSlugs: [],
    activeModel: "claude-sonnet-4-5",
    costCeilingCentsDaily: 500,
  },
];

const proceduralPayorSeeds = [
  "BCBSM",
  "Priority Health",
  "Meridian",
  "Molina",
  "McLaren",
];

export const seedAgentPrompts = mutation({
  args: {
    adminClerkUserId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const adminClerkUserId = args.adminClerkUserId ?? "codex-local-admin";
    await ensureAppUser(ctx, {
      clerkUserId: adminClerkUserId,
      email: "codex-local-admin@example.test",
      firstName: "Codex",
      lastName: "Admin",
      role: "admin",
    });

    let inserted = 0;
    let skipped = 0;
    const ids: Id<"agentPrompts">[] = [];

    for (const seed of agentPromptSeeds) {
      const existing = await ctx.db
        .query("agentPrompts")
        .withIndex("by_key", (q) => q.eq("key", seed.key))
        .first();

      if (existing) {
        skipped += 1;
        ids.push(existing._id);
        continue;
      }

      const id = await ctx.db.insert("agentPrompts", {
        ...seed,
        approvedByClerkUserId: adminClerkUserId,
        approvedAt: now,
        status: "active",
        createdAt: now,
        updatedAt: now,
      });
      inserted += 1;
      ids.push(id);
    }

    return { inserted, skipped, ids };
  },
});

export const seedAgentTools = mutation({
  args: {
    adminClerkUserId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const adminClerkUserId = args.adminClerkUserId ?? "codex-local-admin";
    await ensureAppUser(ctx, {
      clerkUserId: adminClerkUserId,
      email: "codex-local-admin@example.test",
      firstName: "Codex",
      lastName: "Admin",
      role: "admin",
    });

    let inserted = 0;
    let skipped = 0;
    const ids: Id<"agentTools">[] = [];

    for (const seed of agentToolSeeds) {
      const existing = await ctx.db
        .query("agentTools")
        .withIndex("by_slug", (q) => q.eq("slug", seed.slug))
        .unique();

      if (existing) {
        await ctx.db.patch(existing._id, {
          workerSlugs: seed.workerSlugs,
          inputSchemaJson: emptyJsonSchema,
          outputSchemaJson: emptyJsonSchema,
          sideEffectType: seed.sideEffectType,
          requiresApproval: seed.requiresApproval,
          permissionScope: seed.permissionScope,
          status: seed.status,
          updatedAt: now,
        });
        skipped += 1;
        ids.push(existing._id);
        continue;
      }

      const id = await ctx.db.insert("agentTools", {
        slug: seed.slug,
        workerSlugs: seed.workerSlugs,
        inputSchemaJson: emptyJsonSchema,
        outputSchemaJson: emptyJsonSchema,
        sideEffectType: seed.sideEffectType,
        requiresApproval: seed.requiresApproval,
        permissionScope: seed.permissionScope,
        status: seed.status,
        createdAt: now,
        updatedAt: now,
      });
      inserted += 1;
      ids.push(id);
    }

    return { inserted, skipped, ids };
  },
});

export const seedAgentWorkers = mutation({
  args: {
    adminClerkUserId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const adminClerkUserId = args.adminClerkUserId ?? "codex-local-admin";
    await ensureAppUser(ctx, {
      clerkUserId: adminClerkUserId,
      email: "codex-local-admin@example.test",
      firstName: "Codex",
      lastName: "Admin",
      role: "admin",
    });

    let inserted = 0;
    let skipped = 0;
    const ids: Id<"agentWorkers">[] = [];

    for (const seed of agentWorkerSeeds) {
      const existing = await ctx.db
        .query("agentWorkers")
        .withIndex("by_slug", (q) => q.eq("slug", seed.slug))
        .unique();

      if (existing) {
        await ctx.db.patch(existing._id, {
          displayName: seed.displayName,
          role: seed.role,
          allowedToolSlugs: seed.allowedToolSlugs,
          forbiddenActions: forbiddenAgentActions,
          costCeilingCentsDaily: seed.costCeilingCentsDaily,
          activePromptVersionKey: seed.activePromptVersionKey,
          activeModel: seed.activeModel,
          updatedAt: now,
        });
        skipped += 1;
        ids.push(existing._id);
        continue;
      }

      const id = await ctx.db.insert("agentWorkers", {
        slug: seed.slug,
        displayName: seed.displayName,
        role: seed.role,
        status: "inactive",
        allowedToolSlugs: seed.allowedToolSlugs,
        forbiddenActions: forbiddenAgentActions,
        ownerClerkUserId: adminClerkUserId,
        costCeilingCentsDaily: seed.costCeilingCentsDaily,
        activePromptVersionKey: seed.activePromptVersionKey,
        activeModel: seed.activeModel,
        createdAt: now,
        updatedAt: now,
      });
      inserted += 1;
      ids.push(id);
    }

    return { inserted, skipped, ids };
  },
});

export const seedMemoryPlaybooks = mutation({
  args: {
    adminClerkUserId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const adminClerkUserId = args.adminClerkUserId ?? "codex-local-admin";
    await ensureAppUser(ctx, {
      clerkUserId: adminClerkUserId,
      email: "codex-local-admin@example.test",
      firstName: "Codex",
      lastName: "Admin",
      role: "admin",
    });

    let inserted = 0;
    let skipped = 0;
    const ids: Id<"memoryProcedural">[] = [];

    for (const payor of proceduralPayorSeeds) {
      const existing = await ctx.db
        .query("memoryProcedural")
        .withIndex("by_workflow_scope", (q) =>
          q
            .eq("workflowKey", "eligibility.run")
            .eq("scopeKey", payor)
            .eq("status", "active"),
        )
        .first();

      if (existing) {
        skipped += 1;
        ids.push(existing._id);
        continue;
      }

      const id = await ctx.db.insert("memoryProcedural", {
        workflowKey: "eligibility.run",
        scopeKey: payor,
        ruleText: "Sandbox placeholder - fill in real payor logic in Phase 2.",
        ownerRole: "admin",
        version: "sandbox_v1",
        effectiveAt: now,
        status: "active",
        createdAt: now,
        updatedAt: now,
      });
      inserted += 1;
      ids.push(id);
    }

    return { inserted, skipped, ids };
  },
});

type SyntheticClaimScenario = {
  key: string;
  label: string;
  sequence: number;
  patientName: string;
  cpt: string;
  minutes: number;
  icd10: string[];
  modifiers: string[];
  placeOfService: "02" | "10";
  payerName: string;
  payerCategory: "medicaid" | "commercial";
  eligibilityStatus:
    | "eligible"
    | "ineligible"
    | "prior_auth_required"
    | "secondary_only"
    | "error";
  eligibilityReasonCode?:
    | "member_id_not_found"
    | "plan_terminated"
    | "requires_prior_auth"
    | "secondary_only"
    | "missing_insurance"
    | "clearinghouse_error";
  eligibilityMockScenario:
    | "covered"
    | "denied_member_not_found"
    | "denied_plan_terminated"
    | "prior_auth_required"
    | "secondary_only"
    | "error";
  authorizationStatus?: "approved" | "requested" | "denied" | "expired";
  requiresAuth?: boolean;
  claimStatus:
    | "draft"
    | "submitted"
    | "accepted_by_clearinghouse"
    | "rejected_by_clearinghouse"
    | "accepted_by_payer"
    | "rejected_by_payer"
    | "paid"
    | "denied";
  chargeStatus:
    | "approved"
    | "submitted"
    | "accepted"
    | "paid"
    | "denied"
    | "rejected";
  expectedReimbursementCents: number;
  patientOwesCents?: number;
  denialCategory?:
    | "eligibility"
    | "auth"
    | "coding"
    | "documentation"
    | "medical_necessity"
    | "timely_filing"
    | "other";
  denialReasonText?: string;
};

const syntheticBillingScenarios: SyntheticClaimScenario[] = [
  {
    key: "clean_teletherapy_90791",
    label: "Clean teletherapy 90791",
    sequence: 1,
    patientName: "Test Patient Alpha",
    cpt: "90791",
    minutes: 60,
    icd10: ["F411"],
    modifiers: ["95"],
    placeOfService: "10",
    payerName: "Optum Sandbox TEST",
    payerCategory: "commercial",
    eligibilityStatus: "eligible",
    eligibilityMockScenario: "covered",
    authorizationStatus: "approved",
    claimStatus: "draft",
    chargeStatus: "approved",
    expectedReimbursementCents: 16500,
  },
  {
    key: "clean_teletherapy_90834",
    label: "Clean teletherapy 90834",
    sequence: 2,
    patientName: "Test Patient Beta",
    cpt: "90834",
    minutes: 45,
    icd10: ["F331"],
    modifiers: ["95"],
    placeOfService: "10",
    payerName: "Optum Sandbox TEST",
    payerCategory: "commercial",
    eligibilityStatus: "eligible",
    eligibilityMockScenario: "covered",
    claimStatus: "draft",
    chargeStatus: "approved",
    expectedReimbursementCents: 11200,
  },
  {
    key: "missing_subscriber_id",
    label: "Missing subscriber ID",
    sequence: 3,
    patientName: "Test Patient Gamma",
    cpt: "90834",
    minutes: 45,
    icd10: ["F4310"],
    modifiers: ["95"],
    placeOfService: "10",
    payerName: "Optum Sandbox TEST",
    payerCategory: "commercial",
    eligibilityStatus: "ineligible",
    eligibilityReasonCode: "member_id_not_found",
    eligibilityMockScenario: "denied_member_not_found",
    claimStatus: "rejected_by_clearinghouse",
    chargeStatus: "rejected",
    expectedReimbursementCents: 11200,
    denialCategory: "eligibility",
    denialReasonText: "Synthetic subscriber/member ID missing.",
  },
  {
    key: "stale_eligibility",
    label: "Stale eligibility",
    sequence: 4,
    patientName: "Test Patient Delta",
    cpt: "90834",
    minutes: 45,
    icd10: ["F419"],
    modifiers: ["95"],
    placeOfService: "10",
    payerName: "Meridian TEST Medicaid",
    payerCategory: "medicaid",
    eligibilityStatus: "eligible",
    eligibilityMockScenario: "covered",
    claimStatus: "draft",
    chargeStatus: "approved",
    expectedReimbursementCents: 9400,
  },
  {
    key: "missing_auth",
    label: "Missing authorization",
    sequence: 5,
    patientName: "Test Patient Epsilon",
    cpt: "90837",
    minutes: 55,
    icd10: ["F331"],
    modifiers: ["95"],
    placeOfService: "10",
    payerName: "Priority TEST Medicaid",
    payerCategory: "medicaid",
    eligibilityStatus: "prior_auth_required",
    eligibilityReasonCode: "requires_prior_auth",
    eligibilityMockScenario: "prior_auth_required",
    requiresAuth: true,
    claimStatus: "denied",
    chargeStatus: "denied",
    expectedReimbursementCents: 12600,
    denialCategory: "auth",
    denialReasonText: "Synthetic auth missing denial.",
  },
  {
    key: "invalid_modifier",
    label: "Invalid modifier",
    sequence: 6,
    patientName: "Test Patient Zeta",
    cpt: "90834",
    minutes: 45,
    icd10: ["F4323"],
    modifiers: ["GT"],
    placeOfService: "10",
    payerName: "Optum Sandbox TEST",
    payerCategory: "commercial",
    eligibilityStatus: "eligible",
    eligibilityMockScenario: "covered",
    claimStatus: "rejected_by_clearinghouse",
    chargeStatus: "rejected",
    expectedReimbursementCents: 11200,
    denialCategory: "coding",
    denialReasonText: "Synthetic modifier conflict.",
  },
  {
    key: "invalid_place_of_service",
    label: "Invalid place of service",
    sequence: 7,
    patientName: "Test Patient Eta",
    cpt: "90834",
    minutes: 45,
    icd10: ["F411"],
    modifiers: ["95"],
    placeOfService: "02",
    payerName: "Optum Sandbox TEST",
    payerCategory: "commercial",
    eligibilityStatus: "eligible",
    eligibilityMockScenario: "covered",
    claimStatus: "rejected_by_clearinghouse",
    chargeStatus: "rejected",
    expectedReimbursementCents: 11200,
    denialCategory: "coding",
    denialReasonText: "Synthetic payer expects POS 10 for patient at home.",
  },
  {
    key: "duplicate_claim",
    label: "Duplicate claim",
    sequence: 8,
    patientName: "Test Patient Theta",
    cpt: "90834",
    minutes: 45,
    icd10: ["F419"],
    modifiers: ["95"],
    placeOfService: "10",
    payerName: "Optum Sandbox TEST",
    payerCategory: "commercial",
    eligibilityStatus: "eligible",
    eligibilityMockScenario: "covered",
    claimStatus: "rejected_by_payer",
    chargeStatus: "rejected",
    expectedReimbursementCents: 11200,
    denialCategory: "other",
    denialReasonText: "Synthetic duplicate claim risk.",
  },
  {
    key: "cob_issue",
    label: "COB issue",
    sequence: 9,
    patientName: "Test Patient Iota",
    cpt: "90834",
    minutes: 45,
    icd10: ["F4310"],
    modifiers: ["95"],
    placeOfService: "10",
    payerName: "Molina TEST Medicaid",
    payerCategory: "medicaid",
    eligibilityStatus: "secondary_only",
    eligibilityReasonCode: "secondary_only",
    eligibilityMockScenario: "secondary_only",
    claimStatus: "denied",
    chargeStatus: "denied",
    expectedReimbursementCents: 9200,
    denialCategory: "eligibility",
    denialReasonText: "Synthetic coordination of benefits issue.",
  },
  {
    key: "payer_rejects_277ca",
    label: "Payer rejects 277CA",
    sequence: 10,
    patientName: "Test Patient Kappa",
    cpt: "90834",
    minutes: 45,
    icd10: ["F411"],
    modifiers: ["95"],
    placeOfService: "10",
    payerName: "Optum Sandbox TEST",
    payerCategory: "commercial",
    eligibilityStatus: "eligible",
    eligibilityMockScenario: "covered",
    claimStatus: "rejected_by_payer",
    chargeStatus: "rejected",
    expectedReimbursementCents: 11200,
    denialCategory: "coding",
    denialReasonText: "Synthetic payer-level 277CA rejection.",
  },
  {
    key: "era_paid_full",
    label: "ERA paid full",
    sequence: 11,
    patientName: "Test Patient Lambda",
    cpt: "90834",
    minutes: 45,
    icd10: ["F411"],
    modifiers: ["95"],
    placeOfService: "10",
    payerName: "Optum Sandbox TEST",
    payerCategory: "commercial",
    eligibilityStatus: "eligible",
    eligibilityMockScenario: "covered",
    claimStatus: "paid",
    chargeStatus: "paid",
    expectedReimbursementCents: 11200,
  },
  {
    key: "era_partial_patient_responsibility",
    label: "ERA partial patient responsibility",
    sequence: 12,
    patientName: "Test Patient Mu",
    cpt: "90834",
    minutes: 45,
    icd10: ["F331"],
    modifiers: ["95"],
    placeOfService: "10",
    payerName: "Optum Sandbox TEST",
    payerCategory: "commercial",
    eligibilityStatus: "eligible",
    eligibilityMockScenario: "covered",
    claimStatus: "accepted_by_payer",
    chargeStatus: "accepted",
    expectedReimbursementCents: 11200,
    patientOwesCents: 2500,
  },
  {
    key: "era_denied_auth",
    label: "ERA denied auth",
    sequence: 13,
    patientName: "Test Patient Nu",
    cpt: "90837",
    minutes: 55,
    icd10: ["F331"],
    modifiers: ["95"],
    placeOfService: "10",
    payerName: "Priority TEST Medicaid",
    payerCategory: "medicaid",
    eligibilityStatus: "prior_auth_required",
    eligibilityReasonCode: "requires_prior_auth",
    eligibilityMockScenario: "prior_auth_required",
    requiresAuth: true,
    claimStatus: "denied",
    chargeStatus: "denied",
    expectedReimbursementCents: 12600,
    denialCategory: "auth",
    denialReasonText: "CARC 197 synthetic missing authorization.",
  },
  {
    key: "era_denied_eligibility",
    label: "ERA denied eligibility",
    sequence: 14,
    patientName: "Test Patient Xi",
    cpt: "90834",
    minutes: 45,
    icd10: ["F419"],
    modifiers: ["95"],
    placeOfService: "10",
    payerName: "Meridian TEST Medicaid",
    payerCategory: "medicaid",
    eligibilityStatus: "ineligible",
    eligibilityReasonCode: "plan_terminated",
    eligibilityMockScenario: "denied_plan_terminated",
    claimStatus: "denied",
    chargeStatus: "denied",
    expectedReimbursementCents: 9400,
    denialCategory: "eligibility",
    denialReasonText: "Synthetic plan terminated denial.",
  },
  {
    key: "era_denied_coding",
    label: "ERA denied coding",
    sequence: 15,
    patientName: "Test Patient Omicron",
    cpt: "90837",
    minutes: 45,
    icd10: ["F411"],
    modifiers: ["95"],
    placeOfService: "10",
    payerName: "Optum Sandbox TEST",
    payerCategory: "commercial",
    eligibilityStatus: "eligible",
    eligibilityMockScenario: "covered",
    claimStatus: "denied",
    chargeStatus: "denied",
    expectedReimbursementCents: 12600,
    denialCategory: "coding",
    denialReasonText: "Synthetic time-based coding denial.",
  },
];

function syntheticExternalClaimId(scenario: SyntheticClaimScenario) {
  return `synth-${scenario.key}-${String(scenario.sequence).padStart(6, "0")}`;
}

function synthetic837Preview(scenario: SyntheticClaimScenario) {
  return [
    "ISA*00*          *00*          *ZZ*TELETHERAPYTEST *ZZ*OPTUMSANDBOX   *260514*1200*^*00501*000000001*0*T*:~",
    "GS*HC*TELETHERAPYTEST*OPTUMSANDBOX*20260514*1200*1*X*005010X222A1~",
    "ST*837*0001*005010X222A1~",
    `BHT*0019*00*${syntheticExternalClaimId(scenario)}*20260514*1200*CH~`,
    `CLM*${syntheticExternalClaimId(scenario)}*${(scenario.expectedReimbursementCents / 100).toFixed(2)}***${scenario.placeOfService}:B:1*Y*A*Y*Y~`,
    "NM1*85*2*EXAMPLE BEHAVIORAL CLINIC TEST*****XX*1942788757~",
    "NM1*IL*1*DOEONE*JOHNONE****MI*0000000001~",
    `SV1*HC:${scenario.cpt}:${scenario.modifiers.join(":")}*${(scenario.expectedReimbursementCents / 100).toFixed(2)}*UN*1***1~`,
    "SE*8*0001~GE*1*1~IEA*1*000000001~",
  ].join("");
}

async function ensureSyntheticInsurance(
  ctx: MutationCtx,
  args: {
    patientId: Id<"patients">;
    clerkUserId: string;
    scenario: SyntheticClaimScenario;
  },
) {
  const now = Date.now();
  const existing = (
    await ctx.db
      .query("patientInsurance")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .filter((q) => q.eq(q.field("coverageOrder"), "primary"))
      .take(1)
  )[0];
  const patch = {
    clerkUserId: args.clerkUserId,
    patientId: args.patientId,
    coverageStatus: "insured" as const,
    coverageOrder: "primary" as const,
    eligibilityMockScenario: args.scenario.eligibilityMockScenario,
    encryptedMemberId:
      args.scenario.key === "missing_subscriber_id"
        ? undefined
        : `TEST-MBR-${String(args.scenario.sequence).padStart(6, "0")}`,
    encryptedGroupNumber: "TEST-GRP-000001",
    encryptedPlanName: `${args.scenario.payerName} Synthetic Plan`,
    encryptedPayer: args.scenario.payerName,
    ocrTextPreview: "SYNTHETIC TEST INSURANCE CARD - NO REAL PHI",
    confirmedAt: now,
    retentionPolicy: "dev_synthetic_no_phi",
    updatedAt: now,
  };
  if (existing) {
    await ctx.db.patch(existing._id, patch);
    return existing._id;
  }
  return await ctx.db.insert("patientInsurance", {
    ...patch,
    createdAt: now,
  });
}

async function ensureSyntheticDiagnosis(
  ctx: MutationCtx,
  args: {
    patientId: Id<"patients">;
    therapistId: Id<"therapists">;
    actorClerkUserId: string;
    icd10Code: string;
  },
) {
  const existing = (
    await ctx.db
      .query("patientDiagnoses")
      .withIndex("by_patient_active", (q) =>
        q.eq("patientId", args.patientId).eq("status", "active"),
      )
      .filter((q) => q.eq(q.field("icd10Code"), args.icd10Code))
      .take(1)
  )[0];
  const now = Date.now();
  const patch = {
    patientId: args.patientId,
    therapistId: args.therapistId,
    recordedByClerkUserId: args.actorClerkUserId,
    axis: "primary" as const,
    status: "active" as const,
    icd10Code: args.icd10Code,
    icd10Title: "Synthetic behavioral health diagnosis for claim testing",
    onsetDate: "2026-01-01",
    rationale: "Synthetic diagnosis fixture. Do not use as clinical truth.",
    updatedAt: now,
  };
  if (existing) {
    await ctx.db.patch(existing._id, patch);
    return existing._id;
  }
  return await ctx.db.insert("patientDiagnoses", {
    ...patch,
    createdAt: now,
  });
}

async function ensureSyntheticClaim(
  ctx: MutationCtx,
  args: {
    actorClerkUserId: string;
    therapistId: Id<"therapists">;
    patientId: Id<"patients">;
    appointmentId: Id<"appointments">;
    sessionId: Id<"sessions">;
    authorizationId?: Id<"authorizations">;
    scenario: SyntheticClaimScenario;
  },
) {
  const now = Date.now();
  const scenario = args.scenario;
  const existingCharge = await ctx.db
    .query("charges")
    .withIndex("by_appointment", (q) => q.eq("appointmentId", args.appointmentId))
    .unique();
  const chargePatch = {
    sessionId: args.sessionId,
    appointmentId: args.appointmentId,
    patientId: args.patientId,
    therapistId: args.therapistId,
    status: scenario.chargeStatus,
    cpt: scenario.cpt,
    icd10: scenario.icd10,
    modifiers: scenario.modifiers,
    placeOfService: scenario.placeOfService,
    authorizationId: args.authorizationId,
    authorizationNumber: args.authorizationId
      ? `AUTH-TEST-${String(scenario.sequence).padStart(6, "0")}`
      : undefined,
    expectedReimbursementCents: scenario.expectedReimbursementCents,
    patientOwesCents: scenario.patientOwesCents,
    revenueCategory: "insurance" as const,
    dateOfServiceUtcMs: Date.now() - (scenario.sequence + 2) * dayMs,
    approvedAt: now,
    submittedAt:
      scenario.claimStatus === "draft" ? undefined : now - 2 * 60 * 60 * 1000,
    acceptedAt:
      scenario.claimStatus === "accepted_by_clearinghouse" ||
      scenario.claimStatus === "paid"
        ? now - 60 * 60 * 1000
        : undefined,
    rejectedAt:
      scenario.claimStatus === "rejected_by_clearinghouse" ||
      scenario.claimStatus === "denied"
        ? now - 60 * 60 * 1000
        : undefined,
    paidAt: scenario.claimStatus === "paid" ? now - 30 * 60 * 1000 : undefined,
    deniedAt:
      scenario.claimStatus === "denied" ? now - 30 * 60 * 1000 : undefined,
    createdByClerkUserId: args.actorClerkUserId,
    approvedByClerkUserId: args.actorClerkUserId,
    updatedAt: now,
  };
  const chargeId = existingCharge
    ? (await ctx.db.patch(existingCharge._id, chargePatch), existingCharge._id)
    : await ctx.db.insert("charges", {
        ...chargePatch,
        createdAt: now,
      });

  const externalClaimId = syntheticExternalClaimId(scenario);
  const existingClaim = (
    await ctx.db
      .query("claims")
      .withIndex("by_created_at", (q) => q.gte("createdAt", 0))
      .order("desc")
      .take(500)
  ).find((claim) => claim.externalClaimId === externalClaimId);

  const claimPatch = {
    chargeIds: [chargeId],
    status: scenario.claimStatus,
    payerSequence: "primary" as const,
    clearinghouse: "optum_sandbox_validation",
    payerName: scenario.payerName,
    payerCategory: scenario.payerCategory,
    edi837p: synthetic837Preview(scenario),
    edi277ca:
      scenario.claimStatus === "draft"
        ? undefined
        : `SYNTHETIC 277CA ${scenario.claimStatus}`,
    denialCategory: scenario.denialCategory,
    denialCodesJson: scenario.denialCategory
      ? JSON.stringify([{ system: "CARC", code: "TEST", description: "Synthetic denial fixture" }])
      : undefined,
    denialReasonText: scenario.denialReasonText,
    denialReceivedAt: scenario.denialReasonText ? now - 30 * 60 * 1000 : undefined,
    submittedAt:
      scenario.claimStatus === "draft" ? undefined : now - 2 * 60 * 60 * 1000,
    acceptedAt:
      scenario.claimStatus === "accepted_by_clearinghouse" ||
      scenario.claimStatus === "accepted_by_payer" ||
      scenario.claimStatus === "paid"
        ? now - 60 * 60 * 1000
        : undefined,
    rejectedAt:
      scenario.claimStatus === "rejected_by_clearinghouse" ||
      scenario.claimStatus === "rejected_by_payer"
        ? now - 60 * 60 * 1000
        : undefined,
    externalClaimId,
    rejectionReason: scenario.denialReasonText,
    earliestDosUtcMs: chargePatch.dateOfServiceUtcMs,
    daysFromDosToSubmission: Math.max(
      0,
      Math.floor((now - chargePatch.dateOfServiceUtcMs) / dayMs),
    ),
    createdByClerkUserId: args.actorClerkUserId,
    updatedAt: now,
  };
  const claimId = existingClaim
    ? (await ctx.db.patch(existingClaim._id, claimPatch), existingClaim._id)
    : await ctx.db.insert("claims", {
        ...claimPatch,
        createdAt: now,
      });

  const existingEvents = await ctx.db
    .query("claimEvents")
    .withIndex("by_claim", (q) => q.eq("claimId", claimId))
    .collect();
  if (existingEvents.length === 0) {
    await ctx.db.insert("claimEvents", {
      claimId,
      actorClerkUserId: args.actorClerkUserId,
      eventType: "synthetic_seeded",
      metadataJson: JSON.stringify({
        scenarioKey: scenario.key,
        externalClaimId,
        testOnly: true,
      }),
      createdAt: now,
    });
  }

  return { claimId, chargeId, externalClaimId };
}

export const seedSyntheticBillingScenarios = mutation({
  args: {
    actorClerkUserId: v.optional(v.string()),
    scenarioKeys: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    if (process.env.ALLOW_PRODUCTION_CLAIMS === "true") {
      throw new Error(
        "Synthetic billing seed is disabled when production claims are allowed.",
      );
    }

    const now = Date.now();
    const actorClerkUserId = args.actorClerkUserId ?? "codex-local-admin";
    await ensureAppUser(ctx, {
      clerkUserId: actorClerkUserId,
      email: "codex-local-admin@example.test",
      firstName: "Codex",
      lastName: "Admin",
      role: "admin",
    });
    await ensureSettings(ctx, actorClerkUserId, {
      preferredName: "Codex Local Admin",
      phone: "555-0101",
      timezone: "America/New_York",
    });

    const selectedKeys = new Set(args.scenarioKeys ?? []);
    const scenarios =
      selectedKeys.size > 0
        ? syntheticBillingScenarios.filter((s) => selectedKeys.has(s.key))
        : syntheticBillingScenarios;
    if (scenarios.length === 0) {
      throw new Error("No synthetic billing scenarios matched.");
    }

    const therapistId = await ensureTherapist(ctx, {
      displayName: "Dr. Demo Provider (TEST)",
      email: "dr.demo.provider@example.test",
      clerkUserId: "synth-provider-clerk",
      specialties: ["Teletherapy testing", "Billing QA"],
      languages: ["English"],
      acceptedInsurance: ["Optum Sandbox TEST", "Priority TEST Medicaid"],
      shortBio: "Synthetic provider profile for claim testing only.",
      licenseType: "LCSW",
      licenseNumber: "TEST-LIC-000001",
      npiNumber: "1942788757",
    });
    await ensureAvailability(ctx, therapistId);
    const replayPayers = Array.from(
      new Set(scenarios.map((scenario) => scenario.payerName)),
    );
    for (const payerName of replayPayers) {
      await ensureProviderPayerCredential(ctx, {
        therapistId,
        payerName,
        actorClerkUserId,
      });
    }

    const created: Array<{
      scenarioKey: string;
      patientId: string;
      appointmentId: string;
      chargeId: string;
      claimId: string;
      externalClaimId: string;
    }> = [];

    for (const scenario of scenarios) {
      const clerkUserId = `synth-patient-${String(scenario.sequence).padStart(6, "0")}`;
      const patientId = await ensurePatient(ctx, {
        clerkUserId,
        displayName: `${scenario.patientName} (TEST)`,
        email: `synth.patient.${String(scenario.sequence).padStart(6, "0")}@example.test`,
        phone: `555-${String(2000 + scenario.sequence).padStart(4, "0")}`,
        dateOfBirth: `1990-01-${String(((scenario.sequence - 1) % 27) + 1).padStart(2, "0")}`,
        status: "active",
      });
      await ctx.db.patch(patientId, {
        addressLine1: "100 Synthetic Test Way",
        city: "Testville",
        stateOfResidence: "WA",
        postalCode: "981010000",
        updatedAt: now,
      });
      await ensureSyntheticInsurance(ctx, {
        patientId,
        clerkUserId,
        scenario,
      });
      for (const icd10Code of scenario.icd10) {
        await ensureSyntheticDiagnosis(ctx, {
          patientId,
          therapistId,
          actorClerkUserId,
          icd10Code,
        });
      }

      const insuranceRecord = (
        await ctx.db
          .query("patientInsurance")
          .withIndex("by_patient", (q) => q.eq("patientId", patientId))
          .filter((q) => q.eq(q.field("coverageOrder"), "primary"))
          .take(1)
      )[0];
      const existingEligibility = (
        await ctx.db
          .query("eligibilityChecks")
          .withIndex("by_patient", (q) => q.eq("patientId", patientId))
          .order("desc")
          .take(20)
      ).find((row) => row.responseJson?.includes(`"scenarioKey":"${scenario.key}"`));
      const eligibilityPatch = {
        patientId,
        clerkUserId: actorClerkUserId,
        insuranceRecordId: insuranceRecord?._id,
        clearinghouse: "mock_synthetic",
        status: scenario.eligibilityStatus,
        reasonCode: scenario.eligibilityReasonCode,
        reasonText: `Synthetic eligibility fixture: ${scenario.label}`,
        copayCents: scenario.patientOwesCents ?? 0,
        coverageEndDateIso:
          scenario.eligibilityReasonCode === "plan_terminated"
            ? isoDate(-15)
            : isoDate(120),
        expiresAt:
          scenario.key === "stale_eligibility" ? now - dayMs : now + dayMs,
        durationMs: 50,
        responseJson: JSON.stringify({
          testOnly: true,
          scenarioKey: scenario.key,
          payerName: scenario.payerName,
        }),
        checkedAt:
          scenario.key === "stale_eligibility" ? now - 3 * dayMs : now,
      };
      const eligibilityId = existingEligibility
        ? (await ctx.db.patch(existingEligibility._id, eligibilityPatch),
          existingEligibility._id)
        : await ctx.db.insert("eligibilityChecks", {
            ...eligibilityPatch,
            createdAt: now,
          });

      let authorizationId: Id<"authorizations"> | undefined;
      if (scenario.authorizationStatus) {
        const authorizationNumber = `AUTH-TEST-${String(scenario.sequence).padStart(6, "0")}`;
        const existingAuthorization = (
          await ctx.db
            .query("authorizations")
            .withIndex("by_patient", (q) =>
              q.eq("patientId", patientId).gte("endDateIso", "1900-01-01"),
            )
            .collect()
        ).find((row) => row.authorizationNumber === authorizationNumber);
        const authorizationPatch = {
          patientId,
          payerName: scenario.payerName,
          serviceTypes: ["initial", "individual"] as Array<
            "initial" | "individual" | "family" | "group"
          >,
          status: scenario.authorizationStatus,
          authorizedUnits: scenario.authorizationStatus === "approved" ? 12 : 0,
          startDateIso: isoDate(-30),
          endDateIso:
            scenario.authorizationStatus === "expired" ? isoDate(-1) : isoDate(60),
          authorizationNumber:
            scenario.authorizationStatus === "approved"
              ? authorizationNumber
              : undefined,
          clinicalJustification:
            "Synthetic authorization fixture for billing pipeline testing.",
          requestedAt: now - 7 * dayMs,
          submittedAt: now - 6 * dayMs,
          decidedAt:
            scenario.authorizationStatus === "approved" ? now - 5 * dayMs : undefined,
          createdByClerkUserId: actorClerkUserId,
          updatedByClerkUserId: actorClerkUserId,
          updatedAt: now,
        };
        authorizationId = existingAuthorization
          ? (await ctx.db.patch(existingAuthorization._id, authorizationPatch),
            existingAuthorization._id)
          : await ctx.db.insert("authorizations", {
              ...authorizationPatch,
              createdAt: now - 7 * dayMs,
            });
      }

      const startsAt = atLocalHour(10 + (scenario.sequence % 6), 0, -scenario.sequence - 2);
      const appointmentId = await ensureAppointment(ctx, {
        patientId,
        therapistId,
        startsAt,
        durationMinutes: scenario.minutes,
        status: "completed",
        visitType: scenario.cpt === "90791" ? "initial" : "individual",
        actorClerkUserId,
        authorizationId,
        authorizationNumber: authorizationId
          ? `AUTH-TEST-${String(scenario.sequence).padStart(6, "0")}`
          : undefined,
        copayCents: scenario.patientOwesCents ?? 0,
      });
      await ctx.db.patch(appointmentId, {
        modality: "telehealth",
        eligibilityCheckId: eligibilityId,
        updatedAt: now,
      });
      const sessionId = await ensureSession(
        ctx,
        appointmentId,
        patientId,
        therapistId,
        "completed",
      );
      await ensureAssignment(ctx, therapistId, patientId, undefined, startsAt);
      await ensureClinicalNote(
        ctx,
        patientId,
        therapistId,
        appointmentId,
        "signed",
        startsAt + dayMs,
      );

      const existingSelection = (
        await ctx.db
          .query("billingCodeSelections")
          .withIndex("by_appointment", (q) => q.eq("appointmentId", appointmentId))
          .take(1)
      )[0];
      if (!existingSelection) {
        await ctx.db.insert("billingCodeSelections", {
          appointmentId,
          sessionId,
          patientId,
          therapistId,
          selectedByClerkUserId: actorClerkUserId,
          selectedByRole: "admin",
          cpt: scenario.cpt,
          modifier95: scenario.modifiers.includes("95"),
          pos: scenario.placeOfService,
          addOn90785: false,
          addOn99354: false,
          modality: "telehealth",
          visitType: scenario.cpt === "90791" ? "initial" : "individual",
          minutes: scenario.minutes,
          participantCount: 2,
          medicaidState: scenario.payerCategory === "medicaid" ? "MI" : undefined,
          denialRiskFlags: [`Synthetic scenario: ${scenario.key}`],
          createdAt: now,
        });
      }

      const claim = await ensureSyntheticClaim(ctx, {
        actorClerkUserId,
        therapistId,
        patientId,
        appointmentId,
        sessionId,
        authorizationId,
        scenario,
      });
      created.push({
        scenarioKey: scenario.key,
        patientId: String(patientId),
        appointmentId: String(appointmentId),
        chargeId: String(claim.chargeId),
        claimId: String(claim.claimId),
        externalClaimId: claim.externalClaimId,
      });
    }

    await ctx.db.insert("auditEvents", {
      actorId: actorClerkUserId,
      action: "synthetic_billing.seeded",
      resourceType: "syntheticBillingScenarios",
      resourceId: "synthetic-billing",
      metadata: JSON.stringify({
        scenarioCount: created.length,
        scenarioKeys: created.map((row) => row.scenarioKey),
        testOnly: true,
      }).slice(0, 5000),
      createdAt: now,
    });

    return {
      seeded: created.length,
      scenarios: created,
      note: "Synthetic billing data only. Do not use real PHI.",
    };
  },
});

export const listSyntheticBillingScenarios = query({
  args: {
    actorClerkUserId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actorClerkUserId = args.actorClerkUserId ?? "codex-local-admin";
    const actor = await ctx.db
      .query("appUsers")
      .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", actorClerkUserId))
      .unique();
    if (!actor || actor.deletedAt || !isStaffRole(actor.role as AppRole)) {
      throw new Error("Not authorized.");
    }

    const recentClaims = await ctx.db
      .query("claims")
      .withIndex("by_created_at", (q) => q.gte("createdAt", 0))
      .order("desc")
      .take(500);
    return syntheticBillingScenarios.map((scenario) => {
      const externalClaimId = syntheticExternalClaimId(scenario);
      const claim = recentClaims.find((row) => row.externalClaimId === externalClaimId);
      return {
        key: scenario.key,
        label: scenario.label,
        externalClaimId,
        claimId: claim?._id ?? null,
        status: claim?.status ?? "not_seeded",
        payerName: scenario.payerName,
        cpt: scenario.cpt,
        testOnly: true,
      };
    });
  },
});
