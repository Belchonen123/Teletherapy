import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  appUsers: defineTable({
    clerkUserId: v.string(),
    email: v.optional(v.string()),
    firstName: v.optional(v.string()),
    lastName: v.optional(v.string()),
    imageUrl: v.optional(v.string()),
    role: v.union(
      v.literal("patient"),
      v.literal("therapist"),
      v.literal("supervisor"),
      v.literal("admin"),
    ),
    mfaRequired: v.boolean(),
    emailVerified: v.boolean(),
    twoFactorEnabled: v.boolean(),
    legalAdmin: v.optional(v.boolean()),
    createdAt: v.number(),
    updatedAt: v.number(),
    lastSignInAt: v.optional(v.number()),
    deletedAt: v.optional(v.number()),
  })
    .index("by_clerk_user_id", ["clerkUserId"])
    .index("by_role", ["role"])
    .index("by_email", ["email"]),

  userSettings: defineTable({
    clerkUserId: v.string(),
    preferredName: v.optional(v.string()),
    phone: v.optional(v.string()),
    timezone: v.optional(v.string()),
    pronouns: v.optional(v.string()),
    notificationEmail: v.boolean(),
    notificationSms: v.boolean(),
    appointmentReminders: v.boolean(),
    billingNotifications: v.boolean(),
    productUpdates: v.boolean(),
    // Do not contact for any proactive outreach (re-engagement, marketing, etc).
    doNotContact: v.optional(v.boolean()),
    emergencyContactName: v.optional(v.string()),
    emergencyContactPhone: v.optional(v.string()),
    emergencyContactRelationship: v.optional(v.string()),
    licenseType: v.optional(v.string()),
    licenseNumber: v.optional(v.string()),
    licenseState: v.optional(v.string()),
    licenseExpiresAt: v.optional(v.string()),
    npiNumber: v.optional(v.string()),
    expoPushToken: v.optional(v.string()),
    preferredLanguage: v.optional(v.string()), // BCP-47-ish, e.g. "en", "es"
    highTouchRemindersOptOut: v.optional(v.boolean()),
    quietHoursStartLocal: v.optional(v.string()), // "HH:mm" (default 21:00)
    quietHoursEndLocal: v.optional(v.string()), // "HH:mm" (default 08:00)
    deletionRequestedAt: v.optional(v.number()),
    deletionReason: v.optional(v.string()),
    deletionStatus: v.optional(
      v.union(
        v.literal("not_requested"),
        v.literal("pending_retention_review"),
        v.literal("approved_for_limited_deletion"),
        v.literal("denied_retention_required"),
      ),
    ),
    therapistToolsPanelCollapsed: v.optional(v.boolean()),
    // Default note template per visit type (can be overridden per session).
    noteTemplateInitial: v.optional(
      v.union(v.literal("soap"), v.literal("dap"), v.literal("birp")),
    ),
    noteTemplateIndividual: v.optional(
      v.union(v.literal("soap"), v.literal("dap"), v.literal("birp")),
    ),
    noteTemplateFamily: v.optional(
      v.union(v.literal("soap"), v.literal("dap"), v.literal("birp")),
    ),
    noteTemplateGroup: v.optional(
      v.union(v.literal("soap"), v.literal("dap"), v.literal("birp")),
    ),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_clerk_user_id", ["clerkUserId"])
    .index("by_phone", ["phone"]),

  dataExportRequests: defineTable({
    clerkUserId: v.string(),
    status: v.union(v.literal("completed"), v.literal("failed")),
    requestedAt: v.number(),
    completedAt: v.optional(v.number()),
    metadata: v.optional(v.string()),
  })
    .index("by_clerk_user_id", ["clerkUserId"])
    .index("by_requested_at", ["requestedAt"]),

  patientInsurance: defineTable({
    clerkUserId: v.string(),
    patientId: v.id("patients"),
    coverageStatus: v.union(
      v.literal("insured"),
      v.literal("self_pay"),
      v.literal("sliding_scale"),
      v.literal("no_insurance"),
    ),
    coverageOrder: v.union(v.literal("primary"), v.literal("secondary")),
    // Dev/test helper: lets us simulate clearinghouse responses without embedding PHI.
    eligibilityMockScenario: v.optional(
      v.union(
        v.literal("auto"),
        v.literal("covered"),
        v.literal("denied_member_not_found"),
        v.literal("denied_plan_terminated"),
        v.literal("prior_auth_required"),
        v.literal("secondary_only"),
        v.literal("error"),
      ),
    ),
    encryptedMemberId: v.optional(v.string()),
    encryptedGroupNumber: v.optional(v.string()),
    encryptedPlanName: v.optional(v.string()),
    encryptedPayer: v.optional(v.string()),
    frontStorageId: v.optional(v.id("_storage")),
    backStorageId: v.optional(v.id("_storage")),
    frontFileAssetId: v.optional(v.id("fileAssets")),
    backFileAssetId: v.optional(v.id("fileAssets")),
    ocrTextPreview: v.optional(v.string()),
    confirmedAt: v.optional(v.number()),
    retentionPolicy: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_patient", ["patientId"])
    .index("by_clerk_user_id", ["clerkUserId"])
    .index("by_coverage_order", ["clerkUserId", "coverageOrder"]),

  patientConsents: defineTable({
    clerkUserId: v.string(),
    patientId: v.id("patients"),
    formType: v.union(
      v.literal("hipaa_acknowledgment"),
      v.literal("telehealth_informed_consent"),
      v.literal("release_of_information"),
      v.literal("financial_responsibility"),
      v.literal("guardian_consent"),
    ),
    formVersion: v.string(),
    title: v.string(),
    status: v.union(v.literal("signed"), v.literal("skipped")),
    pdfStorageId: v.optional(v.id("_storage")),
    fileAssetId: v.optional(v.id("fileAssets")),
    signedName: v.optional(v.string()),
    signedAt: v.optional(v.number()),
    skippedAt: v.optional(v.number()),
    ipAddress: v.optional(v.string()),
    emailDeliveryStatus: v.union(
      v.literal("pending"),
      v.literal("sent"),
      v.literal("skipped"),
      v.literal("failed"),
    ),
    emailDeliveryError: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_patient", ["patientId"])
    .index("by_clerk_user_id", ["clerkUserId"])
    .index("by_form_type", ["clerkUserId", "formType"]),

  intakeResponses: defineTable({
    clerkUserId: v.string(),
    patientId: v.id("patients"),
    encryptedWhatBringsYouHere: v.optional(v.string()),
    symptoms: v.array(v.string()),
    priorTherapy: v.optional(
      v.union(
        v.literal("yes"),
        v.literal("no"),
        v.literal("not_sure"),
        v.literal("prefer_not_to_say"),
      ),
    ),
    encryptedPriorTherapyDetails: v.optional(v.string()),
    encryptedCurrentMedications: v.optional(v.string()),
    encryptedEmergencyContactName: v.optional(v.string()),
    encryptedEmergencyContactPhone: v.optional(v.string()),
    encryptedEmergencyContactRelationship: v.optional(v.string()),
    therapistGenderPreference: v.union(
      v.literal("no_preference"),
      v.literal("woman"),
      v.literal("man"),
      v.literal("nonbinary"),
      v.literal("self_describe"),
    ),
    encryptedTherapistGenderSelfDescribe: v.optional(v.string()),
    preferredLanguages: v.array(v.string()),
    specialtyInterests: v.array(v.string()),
    encryptedClinicalSummary: v.optional(v.string()),
    summaryStatus: v.optional(
      v.union(
        v.literal("pending"),
        v.literal("generated"),
        v.literal("fallback"),
        v.literal("failed"),
      ),
    ),
    intakeStep: v.number(),
    status: v.union(v.literal("draft"), v.literal("submitted")),
    savedForLaterAt: v.optional(v.number()),
    submittedAt: v.optional(v.number()),
    durationMs: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_patient", ["patientId", "updatedAt"])
    .index("by_clerk_user_id", ["clerkUserId"])
    .index("by_status", ["status", "updatedAt"])
    .index("by_symptoms", ["status"]),

  screenings: defineTable({
    clerkUserId: v.string(),
    patientId: v.id("patients"),
    screeningType: v.union(
      v.literal("phq9"),
      v.literal("gad7"),
      v.literal("cssrs"),
    ),
    responses: v.array(
      v.object({
        questionId: v.string(),
        score: v.number(),
      }),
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
    interpretation: v.string(),
    q9Score: v.number(),
    highRisk: v.boolean(),
    durationMs: v.optional(v.number()),
    assignmentId: v.optional(v.id("screeningAssignments")),
    completedAt: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_patient", ["patientId", "completedAt"])
    .index("by_clerk_user_id", ["clerkUserId", "completedAt"])
    .index("by_type", ["screeningType", "completedAt"])
    .index("by_patient_type", ["patientId", "screeningType", "completedAt"])
    .index("by_severity", ["severity", "completedAt"])
    .index("by_high_risk", ["highRisk", "completedAt"]),

  screeningAssignments: defineTable({
    patientId: v.id("patients"),
    patientClerkUserId: v.optional(v.string()),
    screeningType: v.union(
      v.literal("phq9"),
      v.literal("gad7"),
      v.literal("cssrs"),
    ),
    assignedByClerkUserId: v.string(),
    status: v.union(
      v.literal("assigned"),
      v.literal("completed"),
      v.literal("cancelled"),
    ),
    reason: v.optional(v.string()),
    assignedAt: v.number(),
    dueAt: v.optional(v.number()),
    lastRemindedAt: v.optional(v.number()),
    reminderCount: v.optional(v.number()),
    completedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_patient", ["patientId", "assignedAt"])
    .index("by_patient_status", ["patientId", "status", "assignedAt"])
    .index("by_status_due", ["status", "dueAt"])
    .index("by_assigned_by", ["assignedByClerkUserId", "assignedAt"]),

  clinicalAlerts: defineTable({
    clerkUserId: v.string(),
    patientId: v.id("patients"),
    screeningId: v.optional(v.id("screenings")),
    alertType: v.union(
      v.literal("phq9_q9_positive"),
      v.literal("cssrs_high_risk"),
    ),
    severity: v.union(v.literal("high"), v.literal("urgent")),
    status: v.union(
      v.literal("open"),
      v.literal("acknowledged"),
      v.literal("resolved"),
    ),
    message: v.string(),
    q9Score: v.number(),
    riskLevel: v.optional(
      v.union(v.literal("low"), v.literal("high"), v.literal("imminent")),
    ),
    totalScore: v.optional(v.number()),
    emailStatus: v.optional(
      v.union(
        v.literal("pending"),
        v.literal("sent"),
        v.literal("skipped"),
        v.literal("failed"),
      ),
    ),
    smsStatus: v.optional(
      v.union(
        v.literal("pending"),
        v.literal("sent"),
        v.literal("skipped"),
        v.literal("failed"),
      ),
    ),
    primaryTherapistStatus: v.optional(
      v.union(
        v.literal("not_assigned"),
        v.literal("pending"),
        v.literal("notified"),
        v.literal("failed"),
      ),
    ),
    dashboardBannerStatus: v.optional(v.literal("active")),
    channelErrors: v.optional(v.string()),
    triggeredAt: v.number(),
    acknowledgedAt: v.optional(v.number()),
    resolvedAt: v.optional(v.number()),
    firstClinicalContactAt: v.optional(v.number()),
    responseTimeMs: v.optional(v.number()),
    escalationId: v.optional(v.id("agentEscalations")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_patient", ["patientId", "triggeredAt"])
    .index("by_status", ["status", "triggeredAt"])
    .index("by_clerk_user_id", ["clerkUserId", "triggeredAt"]),

  clinicalResponseContacts: defineTable({
    alertId: v.id("clinicalAlerts"),
    patientId: v.id("patients"),
    recordedByClerkUserId: v.string(),
    contactMethod: v.union(
      v.literal("phone"),
      v.literal("sms"),
      v.literal("video"),
      v.literal("in_person"),
      v.literal("other"),
    ),
    contactedAt: v.number(),
    responseTimeMs: v.number(),
    notes: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_alert", ["alertId", "contactedAt"])
    .index("by_patient", ["patientId", "contactedAt"]),

  clerkWebhookEvents: defineTable({
    eventId: v.string(),
    eventType: v.string(),
    clerkUserId: v.string(),
    processedAt: v.number(),
  })
    .index("by_event_id", ["eventId"])
    .index("by_clerk_user_id", ["clerkUserId"]),

  patients: defineTable({
    clerkUserId: v.optional(v.string()),
    isMinor: v.optional(v.boolean()),
    minorStateCode: v.optional(v.string()),
    minorConfidentialityAge: v.optional(v.number()),
    minorNeedsGuardianMediation: v.optional(v.boolean()),
    hasClaimTransitionRule: v.optional(v.boolean()),
    minorCanClaimFromAge: v.optional(v.number()),
    minorClaimToken: v.optional(v.string()),
    minorClaimExpiresAt: v.optional(v.number()),
    claimedByClerkUserId: v.optional(v.string()),
    displayName: v.string(),
    dateOfBirth: v.optional(v.string()),
    email: v.optional(v.string()),
    phone: v.optional(v.string()),
    addressLine1: v.optional(v.string()),
    addressLine2: v.optional(v.string()),
    city: v.optional(v.string()),
    stateOfResidence: v.optional(v.string()),
    postalCode: v.optional(v.string()),
    encryptedFirstName: v.optional(v.string()),
    encryptedLastName: v.optional(v.string()),
    encryptedPreferredName: v.optional(v.string()),
    encryptedDateOfBirth: v.optional(v.string()),
    encryptedEmail: v.optional(v.string()),
    encryptedPhone: v.optional(v.string()),
    encryptedAddressLine1: v.optional(v.string()),
    encryptedAddressLine2: v.optional(v.string()),
    encryptedCity: v.optional(v.string()),
    encryptedStateOfResidence: v.optional(v.string()),
    encryptedPostalCode: v.optional(v.string()),
    registrationStep: v.optional(v.number()),
    registrationCompletedAt: v.optional(v.number()),
    savedForLaterAt: v.optional(v.number()),
    status: v.union(
      v.literal("intake"),
      v.literal("active"),
      v.literal("inactive"),
      v.literal("archived"),
    ),
    guardianConsentState: v.optional(v.string()),
    isGuardianManagedMinor: v.optional(v.boolean()),
    financialDecisionAuthority: v.optional(
      v.union(v.literal("guardian"), v.literal("shared"), v.literal("patient")),
    ),
    clinicianConfidentialityNotes: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_clerk_user_id", ["clerkUserId"])
    .index("by_status", ["status"])
    .index("by_display_name", ["displayName"])
    .index("by_minor_flag", ["isMinor", "status"]),

  patientGuardianships: defineTable({
    patientId: v.id("patients"),
    guardianClerkUserId: v.optional(v.string()),
    guardianName: v.optional(v.string()),
    guardianEmail: v.optional(v.string()),
    guardianPhone: v.optional(v.string()),
    guardianRelationship: v.optional(v.string()),
    guardianRole: v.union(
      v.literal("primary"),
      v.literal("secondary"),
      v.literal("financial_authority"),
      v.literal("shared"),
    ),
    canMakeMedicalDecisions: v.boolean(),
    canMakeFinancialDecisions: v.boolean(),
    canReceiveClinicalCopy: v.boolean(),
    sharedCustody: v.optional(v.boolean()),
    isVerified: v.optional(v.boolean()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_patient", ["patientId"])
    .index("by_guardian", ["guardianClerkUserId"])
    .index("by_patient_guardian", ["patientId", "guardianClerkUserId"]),

  therapists: defineTable({
    displayName: v.string(),
    email: v.string(),
    clerkUserId: v.optional(v.string()),
    phone: v.optional(v.string()),
    gender: v.optional(v.string()),
    shortBio: v.optional(v.string()),
    bio: v.optional(v.string()),
    treatmentApproach: v.optional(v.string()),
    credentials: v.optional(v.string()),
    licenseType: v.optional(v.string()),
    licenseNumber: v.optional(v.string()),
    npiNumber: v.optional(v.string()),
    taxonomyCode: v.optional(v.string()),
    licenseExpiration: v.optional(v.string()),
    clinicianLevel: v.optional(
      v.union(v.literal("associate"), v.literal("licensed")),
    ),
    supervisorTherapistId: v.optional(v.id("therapists")),
    supervisionReviewWindowHours: v.optional(v.number()),
    medicaidEnrollmentStatus: v.optional(
      v.union(
        v.literal("enrolled"),
        v.literal("pending"),
        v.literal("not_enrolled"),
        v.literal("unknown"),
      ),
    ),
    licenseStates: v.optional(v.array(v.string())),
    specialties: v.optional(v.array(v.string())),
    modalities: v.optional(v.array(v.string())),
    languages: v.optional(v.array(v.string())),
    acceptedInsurance: v.optional(v.array(v.string())),
    availabilityMode: v.optional(v.string()),
    acceptingNewPatients: v.optional(v.boolean()),
    photoAssetId: v.optional(v.id("fileAssets")),
    videoIntroductionUrl: v.optional(v.string()),
    pendingBio: v.optional(
      v.object({
        bio: v.optional(v.string()),
        treatmentApproach: v.optional(v.string()),
        credentials: v.optional(v.string()),
        specialties: v.optional(v.array(v.string())),
        modalities: v.optional(v.array(v.string())),
        languages: v.optional(v.array(v.string())),
        acceptedInsurance: v.optional(v.array(v.string())),
        shortBio: v.optional(v.string()),
        availabilityMode: v.optional(v.string()),
        acceptingNewPatients: v.optional(v.boolean()),
        videoIntroductionUrl: v.optional(v.string()),
        submittedByClerkUserId: v.optional(v.string()),
        submittedAt: v.optional(v.number()),
      }),
    ),
    pendingBioStatus: v.optional(
      v.union(
        v.literal("none"),
        v.literal("pending"),
        v.literal("approved"),
        v.literal("rejected"),
      ),
    ),
    pendingBioReviewNotes: v.optional(v.string()),
    pendingBioReviewedBy: v.optional(v.string()),
    pendingBioReviewedAt: v.optional(v.number()),
    status: v.union(v.literal("active"), v.literal("inactive")),
    timezone: v.optional(v.string()),
    bufferMinutes: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_status", ["status"])
    .index("by_email", ["email"])
    .index("by_clerk_user_id", ["clerkUserId"]),

  therapistAvailability: defineTable({
    therapistId: v.id("therapists"),
    timezone: v.string(),
    kind: v.union(
      v.literal("weekly_rule"),
      v.literal("one_off_block"),
      v.literal("vacation_block"),
    ),
    status: v.union(
      v.literal("available"),
      v.literal("blocked"),
      v.literal("in_person_only"),
    ),
    visitTypes: v.optional(
      v.array(
        v.union(
          v.literal("initial"),
          v.literal("individual"),
          v.literal("family"),
          v.literal("group"),
        ),
      ),
    ),
    // For weekly rules: 0=Sunday ... 6=Saturday, local minutes from midnight.
    weekday: v.optional(v.number()),
    startMinuteLocal: v.optional(v.number()),
    endMinuteLocal: v.optional(v.number()),
    // For one-off blocks and vacations: local date range in ISO (YYYY-MM-DD).
    startDateLocal: v.optional(v.string()),
    endDateLocal: v.optional(v.string()),
    // For one-off blocks: local wall-clock range on that date.
    startTimeLocal: v.optional(v.string()),
    endTimeLocal: v.optional(v.string()),
    note: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_therapist", ["therapistId"])
    .index("by_kind", ["therapistId", "kind"]),

  therapistMatchCaches: defineTable({
    clerkUserId: v.string(),
    patientId: v.id("patients"),
    hardConstraints: v.object({
      stateOfResidence: v.optional(v.string()),
      insurance: v.optional(v.string()),
      acceptingNewPatientsOnly: v.boolean(),
    }),
    model: v.optional(v.string()),
    matches: v.array(
      v.object({
        therapistId: v.id("therapists"),
        score: v.number(),
        explanation: v.string(),
      }),
    ),
    createdAt: v.number(),
    expiresAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_patient", ["patientId"])
    .index("by_clerk_user_id", ["clerkUserId"])
    .index("by_expires_at", ["expiresAt"]),

  therapistMatchOverrides: defineTable({
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    staffClerkUserId: v.string(),
    reason: v.optional(v.string()),
    active: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_patient_active", ["patientId", "active"])
    .index("by_staff", ["staffClerkUserId"]),

  therapistMatchSelections: defineTable({
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    clerkUserId: v.string(),
    source: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_patient", ["patientId", "createdAt"])
    .index("by_therapist", ["therapistId", "createdAt"]),

  appointments: defineTable({
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    startsAt: v.number(),
    endsAt: v.number(),
    durationMinutes: v.optional(v.number()),
    seriesId: v.optional(v.string()),
    seriesIndex: v.optional(v.number()),
    modality: v.optional(
      v.union(v.literal("telehealth"), v.literal("in_person")),
    ),
    status: v.union(
      v.literal("scheduled"),
      v.literal("completed"),
      v.literal("cancelled"),
      v.literal("no_show"),
    ),
    visitType: v.union(
      v.literal("initial"),
      v.literal("individual"),
      v.literal("family"),
      v.literal("group"),
    ),
    bookedByClerkUserId: v.optional(v.string()),
    eligibilityCheckId: v.optional(v.id("eligibilityChecks")),
    authorizationId: v.optional(v.id("authorizations")),
    authorizationNumber: v.optional(v.string()),
    copayCents: v.optional(v.number()),
    // Self-pay / sliding-scale bookkeeping for receipts + grant reporting.
    selfPayStandardFeeCents: v.optional(v.number()),
    slidingScaleDiscountCents: v.optional(v.number()),
    selfPayMode: v.optional(
      v.union(v.literal("self_pay"), v.literal("sliding_scale")),
    ),
    confirmationEmailStatus: v.optional(
      v.union(
        v.literal("pending"),
        v.literal("sent"),
        v.literal("skipped"),
        v.literal("failed"),
      ),
    ),
    confirmationSmsStatus: v.optional(
      v.union(
        v.literal("pending"),
        v.literal("sent"),
        v.literal("skipped"),
        v.literal("failed"),
      ),
    ),
    cancelledAt: v.optional(v.number()),
    cancelledByClerkUserId: v.optional(v.string()),
    cancellationReason: v.optional(
      v.union(
        v.literal("feeling_better"),
        v.literal("scheduling_conflict"),
        v.literal("too_expensive"),
        v.literal("not_a_fit"),
        v.literal("other"),
      ),
    ),
    cancellationNote: v.optional(v.string()),
    rescheduledFromAppointmentId: v.optional(v.id("appointments")),
    rescheduledAt: v.optional(v.number()),
    policyOverrideByClerkUserId: v.optional(v.string()),
    policyOverrideReason: v.optional(v.string()),
    patientConfirmedAt: v.optional(v.number()),
    patientConfirmationSource: v.optional(v.string()),
    runningLateAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_patient", ["patientId", "startsAt"])
    .index("by_therapist", ["therapistId", "startsAt"])
    .index("by_status", ["status"])
    .index("by_series", ["seriesId", "startsAt"]),

  authorizations: defineTable({
    patientId: v.id("patients"),
    payerName: v.string(),
    // Visit/service types covered by this authorization.
    serviceTypes: v.array(
      v.union(
        v.literal("initial"),
        v.literal("individual"),
        v.literal("family"),
        v.literal("group"),
      ),
    ),
    status: v.union(
      v.literal("draft"),
      v.literal("requested"),
      v.literal("submitted"),
      v.literal("approved"),
      v.literal("partial_approved"),
      v.literal("denied"),
      v.literal("expired"),
      v.literal("cancelled"),
    ),
    authorizedUnits: v.number(),
    startDateIso: v.string(), // YYYY-MM-DD (payer effective start)
    endDateIso: v.string(), // YYYY-MM-DD (payer effective end)
    authorizationNumber: v.optional(v.string()),
    clinicalJustification: v.optional(v.string()),
    denialReason: v.optional(v.string()),
    partialApprovedUnits: v.optional(v.number()),
    requestedAt: v.optional(v.number()),
    submittedAt: v.optional(v.number()),
    decidedAt: v.optional(v.number()),
    parentAuthorizationId: v.optional(v.id("authorizations")),
    createdByClerkUserId: v.string(),
    updatedByClerkUserId: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_patient", ["patientId", "endDateIso"])
    .index("by_status_end", ["status", "endDateIso"])
    .index("by_created_at", ["createdAt"]),

  authorizationEvents: defineTable({
    authorizationId: v.id("authorizations"),
    actorClerkUserId: v.string(),
    eventType: v.string(), // created, updated, submitted, approved, denied, reauth_started
    metadataJson: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_authorization", ["authorizationId", "createdAt"])
    .index("by_created_at", ["createdAt"]),

  appointmentEvents: defineTable({
    appointmentId: v.id("appointments"),
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    actorClerkUserId: v.string(),
    eventType: v.union(
      v.literal("cancelled"),
      v.literal("rescheduled"),
      v.literal("no_show_marked"),
      v.literal("kept"),
      v.literal("late_cancel"),
      v.literal("same_day_reschedule"),
      v.literal("policy_override"),
      v.literal("patient_confirmed"),
      v.literal("patient_requested_reschedule"),
      v.literal("reminder_sent"),
    ),
    reason: v.optional(
      v.union(
        v.literal("feeling_better"),
        v.literal("scheduling_conflict"),
        v.literal("too_expensive"),
        v.literal("not_a_fit"),
        v.literal("other"),
      ),
    ),
    note: v.optional(v.string()),
    metadata: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_patient", ["patientId", "createdAt"])
    .index("by_therapist", ["therapistId", "createdAt"])
    .index("by_appointment", ["appointmentId", "createdAt"])
    .index("by_event_type", ["eventType", "createdAt"]),

  patientAppointmentStats: defineTable({
    patientId: v.id("patients"),
    noShowCount: v.number(),
    lateCancelCount: v.number(),
    sameDayRescheduleCount: v.number(),
    lastFiveOutcomes: v.array(
      v.union(
        v.literal("kept"),
        v.literal("cancelled"),
        v.literal("late_cancel"),
        v.literal("no_show"),
        v.literal("rescheduled"),
      ),
    ),
    updatedAt: v.number(),
  }).index("by_patient", ["patientId"]),

  waitlistEntries: defineTable({
    patientId: v.id("patients"),
    clerkUserId: v.string(),
    therapistId: v.optional(v.id("therapists")), // If omitted, match any therapist meeting criteria.
    criteria: v.object({
      state: v.optional(v.string()),
      specialties: v.array(v.string()),
      languages: v.array(v.string()),
      insurance: v.array(v.string()),
      visitType: v.optional(
        v.union(
          v.literal("initial"),
          v.literal("individual"),
          v.literal("family"),
          v.literal("group"),
        ),
      ),
      modality: v.optional(
        v.union(v.literal("telehealth"), v.literal("in_person")),
      ),
    }),
    priority: v.number(), // Lower = higher priority.
    status: v.union(
      v.literal("active"),
      v.literal("offered"),
      v.literal("booked"),
      v.literal("cancelled"),
    ),
    note: v.optional(v.string()),
    offeredAt: v.optional(v.number()),
    fulfilledAt: v.optional(v.number()),
    cancelledAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_patient_status", ["patientId", "status", "createdAt"])
    .index("by_therapist_status_priority", [
      "therapistId",
      "status",
      "priority",
      "createdAt",
    ])
    .index("by_status_priority", ["status", "priority", "createdAt"])
    .index("by_clerk_user_id", ["clerkUserId", "createdAt"]),

  waitlistOffers: defineTable({
    entryId: v.id("waitlistEntries"),
    patientId: v.id("patients"),
    clerkUserId: v.string(),
    therapistId: v.id("therapists"),
    slotStartsAt: v.number(),
    slotEndsAt: v.number(),
    visitType: v.optional(
      v.union(
        v.literal("initial"),
        v.literal("individual"),
        v.literal("family"),
        v.literal("group"),
      ),
    ),
    modality: v.optional(
      v.union(v.literal("telehealth"), v.literal("in_person")),
    ),
    status: v.union(
      v.literal("pending"),
      v.literal("accepted"),
      v.literal("declined"),
      v.literal("expired"),
      v.literal("cancelled"),
    ),
    // One slot can have multiple sequential offers. This increments as we roll down the waitlist.
    offerSequence: v.number(),
    expiresAt: v.number(),
    respondedAt: v.optional(v.number()),
    appointmentId: v.optional(v.id("appointments")),
    delivery: v.optional(
      v.object({
        emailStatus: v.optional(v.string()),
        smsStatus: v.optional(v.string()),
        pushStatus: v.optional(v.string()),
        lastError: v.optional(v.string()),
      }),
    ),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_patient_status", ["patientId", "status", "expiresAt"])
    .index("by_slot", ["therapistId", "slotStartsAt"])
    .index("by_entry", ["entryId", "createdAt"])
    .index("by_status_expires", ["status", "expiresAt"]),

  practicePolicies: defineTable({
    key: v.union(v.literal("default")),
    cancelNoticeHours: v.number(),
    sameDayThresholdHours: v.number(),
    lateCancelFeeCents: v.number(),
    noShowFeeCents: v.number(),
    allowTherapistOverride: v.boolean(),
    // Billing policies
    autoWriteOffSmallBalanceCents: v.optional(v.number()), // e.g., 500 => write off balances under $5
    updatedAt: v.number(),
  }).index("by_key", ["key"]),

  notificationDeliveries: defineTable({
    appointmentId: v.id("appointments"),
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    kind: v.string(), // e.g., "24h", "1h", "start", "join_10m", "risk_extra"
    channel: v.union(v.literal("sms"), v.literal("email"), v.literal("push")),
    status: v.union(
      v.literal("pending"),
      v.literal("sent"),
      v.literal("skipped"),
      v.literal("failed"),
    ),
    scheduledFor: v.number(),
    sentAt: v.optional(v.number()),
    botVariant: v.optional(
      v.union(v.literal("baseline"), v.literal("noshow_bot")),
    ),
    riskProbability: v.optional(v.number()),
    costCents: v.optional(v.number()),
    error: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_appointment_kind_channel", ["appointmentId", "kind", "channel"])
    .index("by_therapist_status_scheduled", [
      "therapistId",
      "status",
      "scheduledFor",
    ])
    .index("by_patient_status_scheduled", [
      "patientId",
      "status",
      "scheduledFor",
    ])
    .index("by_status_scheduled", ["status", "scheduledFor"]),

  noShowReductionKpiDaily: defineTable({
    dayIso: v.string(), // YYYY-MM-DD UTC
    baselineKept: v.number(),
    baselineTotal: v.number(),
    highTouchKept: v.number(),
    highTouchTotal: v.number(),
    liftPct: v.optional(v.number()),
    reminderCostCents: v.number(),
    savedRevenueCents: v.number(),
    capturedAt: v.number(),
  }).index("by_day", ["dayIso"]),

  noShowBotPatientStats: defineTable({
    patientId: v.id("patients"),
    smsKept: v.number(),
    smsNoShow: v.number(),
    callKept: v.number(),
    callNoShow: v.number(),
    emailKept: v.number(),
    emailNoShow: v.number(),
    lastOutcomeAt: v.optional(v.number()),
    bestChannel: v.optional(
      v.union(v.literal("sms"), v.literal("call"), v.literal("email")),
    ),
    highTouchOptOut: v.optional(v.boolean()),
    updatedAt: v.number(),
    createdAt: v.number(),
  }).index("by_patient", ["patientId"]),

  noShowNearMissSurveyRequests: defineTable({
    appointmentId: v.id("appointments"),
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    status: v.union(
      v.literal("sent"),
      v.literal("responded"),
      v.literal("expired"),
    ),
    channel: v.union(v.literal("sms"), v.literal("email")),
    sentAt: v.number(),
    respondedAt: v.optional(v.number()),
    responseCode: v.optional(v.string()),
    responseText: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_patient_status", ["patientId", "status", "sentAt"])
    .index("by_appointment", ["appointmentId"]),

  appointmentNoShowPredictions: defineTable({
    appointmentId: v.id("appointments"),
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    probability: v.number(), // 0..1
    model: v.string(),
    promptVersion: v.string(),
    rationale: v.string(), // ops-only; must not include PHI
    features: v.optional(v.string()), // JSON string snapshot (no PHI)
    createdAt: v.number(),
    updatedAt: v.number(),
    expiresAt: v.number(),
  })
    .index("by_appointment", ["appointmentId", "createdAt"])
    .index("by_patient", ["patientId", "createdAt"])
    .index("by_therapist", ["therapistId", "createdAt"])
    .index("by_expires_at", ["expiresAt"]),

  appointmentNoShowOutcomes: defineTable({
    appointmentId: v.id("appointments"),
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    predictedProbability: v.optional(v.number()),
    outcome: v.union(
      v.literal("kept"),
      v.literal("no_show"),
      v.literal("cancelled"),
    ),
    occurredAt: v.number(),
    createdAt: v.number(),
  })
    .index("by_appointment", ["appointmentId"])
    .index("by_occurred_at", ["occurredAt"])
    .index("by_outcome", ["outcome", "occurredAt"]),

  appointmentSeries: defineTable({
    seriesId: v.string(),
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    timezone: v.string(),
    weekday: v.number(), // 0..6 local
    timeLocal: v.string(), // HH:mm local
    weeks: v.number(),
    intervalWeeks: v.optional(v.number()), // 1=weekly (default), 2=biweekly, etc.
    durationMinutes: v.number(),
    visitType: v.union(
      v.literal("initial"),
      v.literal("individual"),
      v.literal("family"),
      v.literal("group"),
    ),
    modality: v.union(v.literal("telehealth"), v.literal("in_person")),
    holidayPolicy: v.union(v.literal("skip"), v.literal("offer_alternative")),
    status: v.union(
      v.literal("active"),
      v.literal("cancelled"),
      v.literal("completed"),
    ),
    proposedByTherapist: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
    cancelledAt: v.optional(v.number()),
  })
    .index("by_patient", ["patientId", "createdAt"])
    .index("by_therapist", ["therapistId", "createdAt"])
    .index("by_series_id", ["seriesId"]),

  recurringSeriesProposals: defineTable({
    proposalId: v.string(),
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    createdByClerkUserId: v.string(),
    timezone: v.string(),
    weekday: v.number(),
    timeLocal: v.string(),
    weeks: v.number(),
    intervalWeeks: v.optional(v.number()), // 1=weekly (default), 2=biweekly, etc.
    durationMinutes: v.number(),
    visitType: v.union(
      v.literal("initial"),
      v.literal("individual"),
      v.literal("family"),
      v.literal("group"),
    ),
    modality: v.union(v.literal("telehealth"), v.literal("in_person")),
    holidayPolicy: v.union(v.literal("skip"), v.literal("offer_alternative")),
    status: v.union(
      v.literal("pending"),
      v.literal("accepted"),
      v.literal("declined"),
      v.literal("expired"),
    ),
    message: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
    respondedAt: v.optional(v.number()),
  })
    .index("by_patient_status", ["patientId", "status"])
    .index("by_therapist_status", ["therapistId", "status"])
    .index("by_proposal_id", ["proposalId"]),

  eligibilityChecks: defineTable({
    patientId: v.id("patients"),
    // Actor who initiated the check (or "system" for scheduled rechecks).
    clerkUserId: v.string(),
    appointmentId: v.optional(v.id("appointments")),
    insuranceRecordId: v.optional(v.id("patientInsurance")),
    clearinghouse: v.string(), // placeholder: "mock" until real integration
    status: v.union(
      v.literal("eligible"),
      v.literal("ineligible"),
      v.literal("prior_auth_required"),
      v.literal("secondary_only"),
      v.literal("error"),
    ),
    reasonCode: v.optional(
      v.union(
        v.literal("member_id_not_found"),
        v.literal("plan_terminated"),
        v.literal("requires_prior_auth"),
        v.literal("secondary_only"),
        v.literal("missing_insurance"),
        v.literal("clearinghouse_error"),
      ),
    ),
    reasonText: v.optional(v.string()),
    copayCents: v.optional(v.number()),
    coverageEndDateIso: v.optional(v.string()), // YYYY-MM-DD (placeholder)
    medicaidRedeterminationDateIso: v.optional(v.string()), // YYYY-MM-DD (placeholder)
    // Cached until this time; default 24h.
    expiresAt: v.number(),
    durationMs: v.optional(v.number()),
    // Stored for audit/dispute resolution. Placeholder mock responses should avoid PHI.
    responseJson: v.optional(v.string()),
    escalationId: v.optional(v.id("agentEscalations")),
    checkedAt: v.number(),
    createdAt: v.number(),
  })
    .index("by_patient", ["patientId", "checkedAt"])
    .index("by_patient_status", ["patientId", "status", "checkedAt"])
    .index("by_clerk_user_id", ["clerkUserId", "checkedAt"])
    .index("by_checked_at", ["checkedAt"]),

  sessions: defineTable({
    appointmentId: v.id("appointments"),
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    status: v.union(
      v.literal("pending"),
      v.literal("in_progress"),
      v.literal("completed"),
      v.literal("locked"),
    ),
    waitingRoomStatus: v.optional(
      v.union(
        v.literal("not_waiting"),
        v.literal("waiting"),
        v.literal("admitted"),
        v.literal("left"),
      ),
    ),
    waitingSince: v.optional(v.number()),
    admittedAt: v.optional(v.number()),
    leftWaitingRoomAt: v.optional(v.number()),
    waitingStatusMessage: v.optional(v.string()),
    dailyRoomName: v.optional(v.string()),
    dailyRoomUrl: v.optional(v.string()),
    consentVersion: v.optional(v.string()),
    patientConsentedAt: v.optional(v.number()),
    therapistConsentedAt: v.optional(v.number()),
    patientJoinedAt: v.optional(v.number()),
    therapistJoinedAt: v.optional(v.number()),
    patientRecordingConsentedAt: v.optional(v.number()),
    therapistRecordingConsentedAt: v.optional(v.number()),
    recordingActive: v.optional(v.boolean()),
    dailyRecordingId: v.optional(v.string()),
    recordingStartedAt: v.optional(v.number()),
    recordingStoppedAt: v.optional(v.number()),
    recordingExpiresAt: v.optional(v.number()),
    recordingRevokedAt: v.optional(v.number()),
    callMode: v.optional(v.union(v.literal("video"), v.literal("audio_only"))),
    callModeUpdatedAt: v.optional(v.number()),

    transcriptionEnabled: v.optional(v.boolean()),
    patientTranscriptionConsentedAt: v.optional(v.number()),
    therapistTranscriptionConsentedAt: v.optional(v.number()),
    transcriptionStartedAt: v.optional(v.number()),
    transcriptionStoppedAt: v.optional(v.number()),

    extendedUntil: v.optional(v.number()),
    extensionReason: v.optional(v.string()),
    extendedByClerkUserId: v.optional(v.string()),
    extendedAt: v.optional(v.number()),
    recordingFileId: v.optional(v.id("fileAssets")),
    startedAt: v.optional(v.number()),
    endedAt: v.optional(v.number()),

    // Crisis escalation monitor state (server-side).
    crisisMonitorStartedAt: v.optional(v.number()),
    lastCrisisScanAt: v.optional(v.number()),
    activeCrisisEventId: v.optional(v.id("crisisEvents")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_appointment", ["appointmentId"])
    .index("by_patient", ["patientId", "createdAt"])
    .index("by_therapist", ["therapistId", "createdAt"])
    .index("by_therapist_waiting", [
      "therapistId",
      "waitingRoomStatus",
      "waitingSince",
    ]),

  sessionMessages: defineTable({
    sessionId: v.id("sessions"),
    appointmentId: v.id("appointments"),
    senderClerkUserId: v.string(),
    senderRole: v.union(
      v.literal("patient"),
      v.literal("therapist"),
      v.literal("staff"),
    ),
    body: v.string(),
    createdAt: v.number(),
  })
    .index("by_session", ["sessionId", "createdAt"])
    .index("by_appointment", ["appointmentId", "createdAt"]),

  secureMessageThreads: defineTable({
    patientId: v.id("patients"),
    patientClerkUserId: v.optional(v.string()),
    recipientKind: v.union(
      v.literal("therapist"),
      v.literal("supervisor"),
      v.literal("admin"),
    ),
    therapistId: v.optional(v.id("therapists")),
    staffClerkUserId: v.optional(v.string()),
    recipientLabel: v.string(),
    subject: v.string(),
    status: v.union(v.literal("open"), v.literal("closed")),
    lastMessageAt: v.number(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_patient", ["patientId", "lastMessageAt"])
    .index("by_recipient_kind", ["recipientKind", "lastMessageAt"])
    .index("by_staff", ["staffClerkUserId", "lastMessageAt"])
    .index("by_therapist", ["therapistId", "lastMessageAt"]),

  secureMessages: defineTable({
    threadId: v.id("secureMessageThreads"),
    patientId: v.id("patients"),
    senderClerkUserId: v.string(),
    senderRole: v.union(
      v.literal("patient"),
      v.literal("therapist"),
      v.literal("supervisor"),
      v.literal("admin"),
      v.literal("staff"),
    ),
    body: v.string(),
    createdAt: v.number(),
  })
    .index("by_thread", ["threadId", "createdAt"])
    .index("by_patient", ["patientId", "createdAt"]),

  crisisEvents: defineTable({
    sessionId: v.id("sessions"),
    appointmentId: v.id("appointments"),
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    category: v.union(
      v.literal("suicide"),
      v.literal("homicide"),
      v.literal("abuse"),
    ),
    confidence: v.number(), // 0..1
    matchedTerms: v.array(v.string()),
    snippet: v.string(), // PHI - keep short, necessary context only.
    status: v.union(
      v.literal("open"),
      v.literal("dismissed"),
      v.literal("resolved"),
    ),
    detectedAt: v.number(),
    dismissedAt: v.optional(v.number()),
    dismissedByClerkUserId: v.optional(v.string()),
    dismissedReason: v.optional(v.string()),
    resolvedAt: v.optional(v.number()),
    resolutionOutcome: v.optional(
      v.union(
        v.literal("resolved_in_session"),
        v.literal("hospitalized"),
        v.literal("er_referred"),
        v.literal("welfare_check"),
        v.literal("follow_up_scheduled"),
        v.literal("unknown"),
      ),
    ),
    resolutionNote: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_session", ["sessionId", "detectedAt"])
    .index("by_patient", ["patientId", "detectedAt"])
    .index("by_therapist", ["therapistId", "detectedAt"])
    .index("by_status", ["status", "detectedAt"]),

  crisisEventActions: defineTable({
    crisisEventId: v.id("crisisEvents"),
    sessionId: v.id("sessions"),
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    actorClerkUserId: v.string(),
    actionType: v.union(
      v.literal("called_988"),
      v.literal("called_911"),
      v.literal("safety_plan_completed"),
      v.literal("sent_to_er"),
      v.literal("welfare_check_requested"),
      v.literal("mandatory_report_filed"),
      v.literal("contacted_supervisor"),
      v.literal("other"),
    ),
    note: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_event", ["crisisEventId", "createdAt"])
    .index("by_session", ["sessionId", "createdAt"])
    .index("by_patient", ["patientId", "createdAt"])
    .index("by_therapist", ["therapistId", "createdAt"]),

  staffAlerts: defineTable({
    kind: v.union(v.literal("crisis")),
    crisisEventId: v.id("crisisEvents"),
    sessionId: v.id("sessions"),
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    createdAt: v.number(),
    ackAt: v.optional(v.number()),
    ackByClerkUserId: v.optional(v.string()),
    escalationId: v.optional(v.id("agentEscalations")),
  })
    .index("by_created_at", ["createdAt"])
    .index("by_kind", ["kind", "createdAt"]),

  transcriptSegments: defineTable({
    sessionId: v.id("sessions"),
    appointmentId: v.id("appointments"),
    speakerLabel: v.string(), // "Speaker 0", "Speaker 1", etc.
    speakerRole: v.optional(
      v.union(
        v.literal("patient"),
        v.literal("therapist"),
        v.literal("unknown"),
      ),
    ),
    text: v.string(),
    editedText: v.optional(v.string()),
    confidence: v.optional(v.number()), // 0..1 (provider dependent)
    startMs: v.optional(v.number()),
    endMs: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_session", ["sessionId", "createdAt"])
    .index("by_appointment", ["appointmentId", "createdAt"]),

  transcriptMarkers: defineTable({
    sessionId: v.id("sessions"),
    appointmentId: v.id("appointments"),
    segmentId: v.optional(v.id("transcriptSegments")),
    actorClerkUserId: v.string(),
    note: v.string(),
    createdAt: v.number(),
  })
    .index("by_session", ["sessionId", "createdAt"])
    .index("by_appointment", ["appointmentId", "createdAt"]),

  sessionScratchpads: defineTable({
    sessionId: v.id("sessions"),
    appointmentId: v.id("appointments"),
    therapistClerkUserId: v.string(),
    body: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_session", ["sessionId", "updatedAt"])
    .index("by_therapist", ["therapistClerkUserId", "updatedAt"]),

  sessionMoments: defineTable({
    sessionId: v.id("sessions"),
    appointmentId: v.id("appointments"),
    therapistClerkUserId: v.string(),
    title: v.string(),
    note: v.optional(v.string()),
    atMs: v.optional(v.number()),
    segmentId: v.optional(v.id("transcriptSegments")),
    createdAt: v.number(),
  })
    .index("by_session", ["sessionId", "createdAt"])
    .index("by_appointment", ["appointmentId", "createdAt"]),

  sessionFeedbackRequests: defineTable({
    sessionId: v.id("sessions"),
    appointmentId: v.id("appointments"),
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    token: v.string(),
    sentEmailAt: v.optional(v.number()),
    sentSmsAt: v.optional(v.number()),
    emailStatus: v.optional(
      v.union(v.literal("sent"), v.literal("skipped"), v.literal("failed")),
    ),
    smsStatus: v.optional(
      v.union(v.literal("sent"), v.literal("skipped"), v.literal("failed")),
    ),
    error: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_token", ["token"])
    .index("by_session", ["sessionId", "createdAt"])
    .index("by_therapist", ["therapistId", "createdAt"]),

  sessionFeedbackResponses: defineTable({
    requestId: v.id("sessionFeedbackRequests"),
    sessionId: v.id("sessions"),
    appointmentId: v.id("appointments"),
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    rating: v.number(), // 1-5
    feltHeard: v.boolean(),
    freeText: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_request", ["requestId"])
    .index("by_session", ["sessionId", "createdAt"])
    .index("by_therapist", ["therapistId", "createdAt"])
    .index("by_patient", ["patientId", "createdAt"]),

  therapistFeedbackSummaries: defineTable({
    therapistId: v.id("therapists"),
    lookbackDays: v.number(),
    summary: v.string(),
    createdAt: v.number(),
  }).index("by_therapist", ["therapistId", "createdAt"]),

  notes: defineTable({
    sessionId: v.id("sessions"),
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    noteType: v.union(
      v.literal("intake"),
      v.literal("progress"),
      v.literal("treatment_plan"),
      v.literal("discharge"),
    ),
    // Note template type used for structured content.
    template: v.optional(
      v.union(v.literal("soap"), v.literal("dap"), v.literal("birp")),
    ),
    // Workflow status.
    status: v.union(
      v.literal("draft"),
      v.literal("awaiting_supervisor_review"),
      v.literal("signed_final"),
      v.literal("void"),
    ),
    // Current version pointer (immutable versions are stored in noteVersions).
    currentVersionId: v.optional(v.id("noteVersions")),
    // Legacy/freeform body (kept for backwards compatibility).
    body: v.optional(v.string()),
    createdByClerkUserId: v.optional(v.string()),
    lastEditedByClerkUserId: v.optional(v.string()),
    signedByClerkUserId: v.optional(v.string()),
    signedAt: v.optional(v.number()),
    lastAiDraftVersionId: v.optional(v.id("noteVersions")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_session", ["sessionId"])
    .index("by_patient", ["patientId", "createdAt"])
    .index("by_therapist", ["therapistId", "createdAt"])
    .index("by_therapist_status", ["therapistId", "status", "updatedAt"]),

  noteVersions: defineTable({
    noteId: v.id("notes"),
    sessionId: v.id("sessions"),
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    template: v.union(v.literal("soap"), v.literal("dap"), v.literal("birp")),
    // Structured fields as plain strings for portability.
    fieldsJson: v.string(),
    // Optional rich-text (markdown) fields as JSON, kept minimal.
    richTextJson: v.optional(v.string()),
    origin: v.optional(v.union(v.literal("human"), v.literal("ai"))),
    aiModel: v.optional(v.string()),
    aiPromptVersion: v.optional(v.string()),
    aiSourceSnippetsJson: v.optional(v.string()),
    version: v.number(),
    createdByClerkUserId: v.string(),
    createdAt: v.number(),
    // Amendment tracking
    amendedFromVersionId: v.optional(v.id("noteVersions")),
    amendmentReason: v.optional(v.string()),
    signedAt: v.optional(v.number()),
    signedByClerkUserId: v.optional(v.string()),
  })
    .index("by_note", ["noteId", "version"])
    .index("by_session", ["sessionId", "createdAt"])
    .index("by_patient", ["patientId", "createdAt"])
    .index("by_therapist", ["therapistId", "createdAt"]),

  noteReviewStates: defineTable({
    noteId: v.id("notes"),
    noteVersionId: v.id("noteVersions"),
    template: v.union(v.literal("soap"), v.literal("dap"), v.literal("birp")),
    reviewedSections: v.array(v.string()),
    // If current version was generated from AI, keep pointer for quality metrics.
    aiDraftVersionId: v.optional(v.id("noteVersions")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_note", ["noteId", "updatedAt"])
    .index("by_note_version", ["noteId", "noteVersionId"]),

  patientDiagnoses: defineTable({
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    recordedByClerkUserId: v.string(),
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
    icd10Code: v.string(),
    icd10Title: v.string(),
    onsetDate: v.optional(v.string()), // YYYY-MM-DD
    endDate: v.optional(v.string()), // YYYY-MM-DD
    noteId: v.optional(v.id("notes")),
    sessionId: v.optional(v.id("sessions")),
    rationale: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_patient", ["patientId", "createdAt"])
    .index("by_patient_active", ["patientId", "status", "updatedAt"])
    .index("by_therapist", ["therapistId", "createdAt"]),

  diagnosisSuggestions: defineTable({
    noteId: v.id("notes"),
    sessionId: v.id("sessions"),
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    template: v.union(v.literal("soap"), v.literal("dap"), v.literal("birp")),
    model: v.string(),
    promptVersion: v.string(),
    // JSON payload: { suggestions: [...] }
    suggestionsJson: v.string(),
    createdAt: v.number(),
    acceptedAt: v.optional(v.number()),
    acceptedByClerkUserId: v.optional(v.string()),
    acceptedDiagnosesJson: v.optional(v.string()),
    overrideUsed: v.optional(v.boolean()),
  })
    .index("by_note", ["noteId", "createdAt"])
    .index("by_patient", ["patientId", "createdAt"])
    .index("by_therapist", ["therapistId", "createdAt"]),

  billingCodeSelections: defineTable({
    appointmentId: v.id("appointments"),
    sessionId: v.optional(v.id("sessions")),
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    selectedByClerkUserId: v.string(),
    selectedByRole: v.union(
      v.literal("therapist"),
      v.literal("billing_staff"),
      v.literal("supervisor"),
      v.literal("admin"),
    ),
    // Primary CPT + modifiers/POS
    cpt: v.string(),
    modifier95: v.boolean(),
    pos: v.union(v.literal("02"), v.literal("10")),
    // Add-ons (starter set)
    addOn90785: v.boolean(),
    addOn99354: v.boolean(),
    // Context
    modality: v.union(v.literal("telehealth"), v.literal("in_person")),
    visitType: v.union(
      v.literal("initial"),
      v.literal("individual"),
      v.literal("family"),
      v.literal("group"),
    ),
    minutes: v.number(),
    participantCount: v.number(),
    medicaidState: v.optional(v.string()),
    // Denial risk flags shown at selection time (non-PHI).
    denialRiskFlags: v.array(v.string()),
    createdAt: v.number(),
  })
    .index("by_appointment", ["appointmentId", "createdAt"])
    .index("by_session", ["sessionId", "createdAt"])
    .index("by_patient", ["patientId", "createdAt"])
    .index("by_therapist", ["therapistId", "createdAt"]),

  billingClaimEvents: defineTable({
    appointmentId: v.id("appointments"),
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    eventType: v.union(
      v.literal("submitted"),
      v.literal("paid"),
      v.literal("denied"),
    ),
    cpt: v.optional(v.string()),
    modifier95: v.optional(v.boolean()),
    pos: v.optional(v.string()),
    denialReason: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_appointment", ["appointmentId", "createdAt"])
    .index("by_event_type", ["eventType", "createdAt"]),

  therapistPatientAssignments: defineTable({
    therapistId: v.id("therapists"),
    patientId: v.id("patients"),
    assignedAt: v.number(),
    lastSessionAt: v.optional(v.number()),
    nextSessionAt: v.optional(v.number()),
    active: v.boolean(),
  })
    .index("by_therapist_active", ["therapistId", "active"])
    .index("by_patient", ["patientId"]),

  clinicalNotes: defineTable({
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    appointmentId: v.optional(v.id("appointments")),
    status: v.union(
      v.literal("draft"),
      v.literal("pending_signature"),
      v.literal("signed"),
      v.literal("overdue"),
    ),
    dueAt: v.number(),
    sessionDate: v.optional(v.number()),
    signedAt: v.optional(v.number()),
    escalationId: v.optional(v.id("agentEscalations")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_therapist_status", ["therapistId", "status"])
    .index("by_patient", ["patientId", "updatedAt"])
    .index("by_patient_status", ["patientId", "status", "updatedAt"]),

  sessionHandoffs: defineTable({
    sessionId: v.id("sessions"),
    appointmentId: v.id("appointments"),
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    status: v.union(v.literal("in_progress"), v.literal("completed")),

    // Checklist state
    noteDrafted: v.boolean(),
    billingCaptured: v.boolean(),
    nextVisitScheduled: v.boolean(),
    homeworkAssigned: v.boolean(),
    recapSent: v.boolean(),

    // Handoff data
    noteDraft: v.optional(v.string()),
    homework: v.optional(v.string()),
    billingCptCode: v.optional(v.string()),
    billingUnitsOrMinutes: v.optional(v.number()),
    billingModifier95: v.optional(v.boolean()),
    billingPosCode: v.optional(v.union(v.literal("02"), v.literal("10"))),
    billingAddOn90785: v.optional(v.boolean()),
    billingAddOn99354: v.optional(v.boolean()),
    billingDenialRiskFlags: v.optional(v.array(v.string())),
    recapDraft: v.optional(v.string()),
    recapFinal: v.optional(v.string()),

    // Booking proposal (optional)
    cadence: v.optional(v.union(v.literal("weekly"), v.literal("biweekly"))),
    proposedRecurringId: v.optional(v.string()), // recurringSeriesProposals.proposalId

    startedAt: v.number(),
    completedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_session", ["sessionId"])
    .index("by_therapist_status", ["therapistId", "status", "updatedAt"])
    .index("by_status", ["status", "updatedAt"])
    .index("by_patient", ["patientId", "updatedAt"]),

  treatmentPlans: defineTable({
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    status: v.union(
      v.literal("draft"),
      v.literal("active"),
      v.literal("superseded"),
    ),
    version: v.number(),
    title: v.string(),
    summary: v.optional(v.string()),
    diagnoses: v.optional(v.array(v.string())), // ICD-10 strings (e.g., "F41.1")
    effectiveAt: v.optional(v.number()),
    nextReviewDueAt: v.optional(v.number()),
    lastReviewedAt: v.optional(v.number()),
    requiresPatientAcknowledgment: v.boolean(),
    patientAcknowledgedAt: v.optional(v.number()),
    patientAcknowledgmentPdfStorageId: v.optional(v.id("_storage")),
    patientAcknowledgmentFileAssetId: v.optional(v.id("fileAssets")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_patient", ["patientId", "createdAt"])
    .index("by_patient_status", ["patientId", "status", "updatedAt"])
    .index("by_therapist_status", ["therapistId", "status", "updatedAt"])
    .index("by_status_updatedAt", ["status", "updatedAt"]),

  reengagementOutreach: defineTable({
    patientId: v.id("patients"),
    clerkUserId: v.optional(v.union(v.string(), v.null())),
    planId: v.id("treatmentPlans"),
    stage: v.union(
      v.literal("sms_0"),
      v.literal("email_7"),
      v.literal("closing_30"),
    ),
    language: v.string(),
    channel: v.optional(
      v.union(v.literal("sms"), v.literal("email"), v.null()),
    ),
    status: v.union(
      v.literal("pending"),
      v.literal("sent"),
      v.literal("responded"),
      v.literal("skipped"),
      v.literal("failed"),
    ),
    messageSubject: v.optional(v.union(v.string(), v.null())),
    messageBody: v.string(),
    usedAi: v.boolean(),
    providerMessageId: v.optional(v.union(v.string(), v.null())),
    sentAt: v.optional(v.number()),
    respondedAt: v.optional(v.number()),
    responseBody: v.optional(v.string()),
    responseIntent: v.optional(
      v.union(
        v.literal("schedule"),
        v.literal("switch"),
        v.literal("close"),
        v.literal("unknown"),
      ),
    ),
    responseCause: v.optional(
      v.union(
        v.literal("financial"),
        v.literal("scheduling"),
        v.literal("clinical_fit"),
        v.literal("life_events"),
        v.literal("other"),
        v.literal("unknown"),
      ),
    ),
    error: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_created_at", ["createdAt"])
    .index("by_clerk_user_id", ["clerkUserId", "createdAt"])
    .index("by_status_updatedAt", ["status", "updatedAt"])
    .index("by_patient_created", ["patientId", "createdAt"]),

  treatmentPlanGoals: defineTable({
    planId: v.id("treatmentPlans"),
    patientId: v.id("patients"),
    title: v.string(),
    measure: v.optional(v.string()), // e.g., "PHQ-9 score", "panic attacks/week"
    baseline: v.optional(v.string()),
    target: v.optional(v.string()),
    targetDate: v.optional(v.number()),
    modalities: v.optional(v.array(v.string())), // e.g., ["CBT"]
    frequency: v.optional(v.string()), // human label (weekly, biweekly, etc.)
    status: v.union(
      v.literal("in_progress"),
      v.literal("achieved"),
      v.literal("modified"),
      v.literal("discontinued"),
    ),
    statusReason: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_plan", ["planId", "createdAt"])
    .index("by_patient", ["patientId", "createdAt"])
    .index("by_plan_status", ["planId", "status", "updatedAt"]),

  treatmentGoalProgressEvents: defineTable({
    goalId: v.id("treatmentPlanGoals"),
    planId: v.id("treatmentPlans"),
    patientId: v.id("patients"),
    actorClerkUserId: v.string(),
    kind: v.union(
      v.literal("note"),
      v.literal("status_change"),
      v.literal("screening_snapshot"),
    ),
    narrative: v.optional(v.string()),
    screeningType: v.optional(v.string()), // e.g. "phq9", "gad7"
    screeningScore: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_goal", ["goalId", "createdAt"])
    .index("by_plan", ["planId", "createdAt"])
    .index("by_patient", ["patientId", "createdAt"]),

  treatmentPlanReviewTasks: defineTable({
    planId: v.id("treatmentPlans"),
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    dueAt: v.number(),
    status: v.union(
      v.literal("pending"),
      v.literal("done"),
      v.literal("dismissed"),
    ),
    completedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_therapist_status_due", ["therapistId", "status", "dueAt"])
    .index("by_plan", ["planId", "createdAt"]),

  fileAssets: defineTable({
    ownerType: v.union(
      v.literal("patient"),
      v.literal("therapist"),
      v.literal("session"),
      v.literal("appointment"),
    ),
    ownerId: v.string(),
    storageId: v.optional(v.id("_storage")),
    fileKind: v.union(
      v.literal("insurance_card"),
      v.literal("signed_consent"),
      v.literal("treatment_plan"),
      v.literal("mandatory_report"),
      v.literal("session_recording"),
      v.literal("income_document"),
      v.literal("superbill"),
      v.literal("prior_auth_packet"),
      v.literal("credentialing_cv"),
      v.literal("credentialing_license"),
      v.literal("credentialing_malpractice"),
      v.literal("credentialing_w9"),
      v.literal("credentialing_packet"),
      v.literal("other"),
    ),
    displayName: v.string(),
    contentType: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_owner", ["ownerType", "ownerId"])
    .index("by_file_kind", ["fileKind"]),

  priorAuthPackets: defineTable({
    authorizationId: v.id("authorizations"),
    patientId: v.id("patients"),
    payerName: v.string(),
    state: v.string(),
    submissionChannel: v.union(
      v.literal("fax"),
      v.literal("portal"),
      v.literal("manual"),
    ),
    payerPortalUrl: v.optional(v.union(v.string(), v.null())),
    status: v.union(
      v.literal("draft"),
      v.literal("submitted"),
      v.literal("decided"),
    ),
    aiUsed: v.boolean(),
    promptVersion: v.string(),
    encryptedMedicalNecessityDraft: v.optional(v.string()),
    pdfStorageId: v.optional(v.union(v.id("_storage"), v.null())),
    packetFileAssetId: v.optional(v.union(v.id("fileAssets"), v.null())),
    pdfError: v.optional(v.union(v.string(), v.null())),
    submissionReference: v.optional(v.union(v.string(), v.null())),
    submittedAt: v.optional(v.union(v.number(), v.null())),
    decidedAt: v.optional(v.union(v.number(), v.null())),
    outcome: v.optional(
      v.union(
        v.literal("approved"),
        v.literal("denied"),
        v.literal("partial"),
        v.null(),
      ),
    ),
    denialReason: v.optional(v.union(v.string(), v.null())),
    lastFollowUpAt: v.optional(v.union(v.number(), v.null())),
    createdByClerkUserId: v.string(),
    updatedByClerkUserId: v.string(),
    escalationId: v.optional(v.id("agentEscalations")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_created_at", ["createdAt"])
    .index("by_patient", ["patientId", "createdAt"])
    .index("by_authorization", ["authorizationId", "createdAt"])
    .index("by_status_updatedAt", ["status", "updatedAt"])
    .index("by_payer_outcome", ["payerName", "outcome", "decidedAt"]),

  priorAuthPacketEvents: defineTable({
    packetId: v.id("priorAuthPackets"),
    actorClerkUserId: v.string(),
    eventType: v.union(
      v.literal("submitted"),
      v.literal("decided"),
      v.literal("follow_up_sent"),
      v.literal("note"),
    ),
    note: v.optional(v.union(v.string(), v.null())),
    createdAt: v.number(),
  })
    .index("by_packet", ["packetId", "createdAt"])
    .index("by_created_at", ["createdAt"]),

  providerCredentialingProfiles: defineTable({
    therapistId: v.id("therapists"),
    // Documents (stored as fileAssets so they can be securely downloaded via Convex storage).
    cvFileAssetId: v.optional(v.id("fileAssets")),
    w9FileAssetId: v.optional(v.id("fileAssets")),
    licenseFileAssetId: v.optional(v.id("fileAssets")),
    malpracticeFileAssetId: v.optional(v.id("fileAssets")),
    // Metadata that credentialing workflows often require.
    caqhId: v.optional(v.string()),
    caqhAttestationDueAt: v.optional(v.number()),
    malpracticePolicyNumber: v.optional(v.string()),
    malpracticeCarrier: v.optional(v.string()),
    updatedByClerkUserId: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_therapist", ["therapistId", "updatedAt"])
    .index("by_updated_at", ["updatedAt"]),

  providerCredentialingDeadlines: defineTable({
    therapistId: v.id("therapists"),
    kind: v.union(
      v.literal("license_expiration"),
      v.literal("caqh_attestation"),
      v.literal("malpractice_renewal"),
      v.literal("medicaid_revalidation"),
      v.literal("panel_recredentialing"),
      v.literal("custom"),
    ),
    stateCode: v.optional(v.string()), // state-specific requirements
    payerName: v.optional(v.string()), // for payer-specific windows
    title: v.string(),
    dueAt: v.number(),
    status: v.union(
      v.literal("open"),
      v.literal("completed"),
      v.literal("dismissed"),
    ),
    completedAt: v.optional(v.number()),
    completedByClerkUserId: v.optional(v.string()),
    // JSON array of levels already notified: [90,60,30,7,1]
    notifiedLevelsJson: v.string(),
    lastNotifiedAt: v.optional(v.number()),
    createdByClerkUserId: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_due", ["status", "dueAt"])
    .index("by_therapist_due", ["therapistId", "status", "dueAt"])
    .index("by_payer_due", ["payerName", "status", "dueAt"]),

  providerPayerCredentials: defineTable({
    therapistId: v.id("therapists"),
    payerName: v.string(),
    stateCode: v.optional(v.string()),
    status: v.union(
      v.literal("not_started"),
      v.literal("submitted"),
      v.literal("in_review"),
      v.literal("awaiting_documentation"),
      v.literal("approved"),
      v.literal("denied"),
      v.literal("expired"),
    ),
    effectiveAt: v.optional(v.number()),
    expiresAt: v.optional(v.number()),
    notes: v.optional(v.string()),
    updatedByClerkUserId: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_payer", ["payerName", "status", "updatedAt"])
    .index("by_therapist", ["therapistId", "payerName"])
    .index("by_status", ["status", "updatedAt"]),

  credentialingApplications: defineTable({
    therapistId: v.id("therapists"),
    payerName: v.string(),
    stateCode: v.optional(v.string()),
    status: v.union(
      v.literal("draft"),
      v.literal("submitted"),
      v.literal("in_review"),
      v.literal("approved"),
      v.literal("denied"),
      v.literal("awaiting_documentation"),
    ),
    portalUrl: v.optional(v.string()),
    submittedAt: v.optional(v.number()),
    decidedAt: v.optional(v.number()),
    lastTouchedAt: v.number(),
    createdByClerkUserId: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_therapist", ["therapistId", "updatedAt"])
    .index("by_payer", ["payerName", "status", "updatedAt"])
    .index("by_status", ["status", "updatedAt"])
    .index("by_updated_at", ["updatedAt"]),

  credentialingApplicationEvents: defineTable({
    applicationId: v.id("credentialingApplications"),
    therapistId: v.id("therapists"),
    actorClerkUserId: v.string(),
    eventType: v.string(), // status_changed, note_added, autofill_started, packet_generated, etc.
    metadataJson: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_application", ["applicationId", "createdAt"])
    .index("by_therapist", ["therapistId", "createdAt"])
    .index("by_created_at", ["createdAt"]),

  credentialingPackets: defineTable({
    therapistId: v.id("therapists"),
    payerName: v.optional(v.string()),
    status: v.union(
      v.literal("pending"),
      v.literal("ready"),
      v.literal("failed"),
    ),
    token: v.string(),
    fileAssetId: v.optional(v.id("fileAssets")),
    createdByClerkUserId: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_therapist", ["therapistId", "createdAt"])
    .index("by_token", ["token"])
    .index("by_status", ["status", "updatedAt"]),

  homeworkTemplates: defineTable({
    key: v.string(), // stable key (e.g., "cbt_thought_record")
    title: v.string(),
    modality: v.union(
      v.literal("CBT"),
      v.literal("DBT"),
      v.literal("Mindfulness"),
      v.literal("BehavioralActivation"),
      v.literal("Sleep"),
      v.literal("Custom"),
    ),
    description: v.string(),
    // JSON payload to keep template structure flexible.
    // Example: { fields: [{ id, label, placeholder }] }
    templateJson: v.string(),
    isCustom: v.boolean(),
    createdByTherapistId: v.optional(v.id("therapists")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_key", ["key"])
    .index("by_modality", ["modality", "updatedAt"])
    .index("by_custom", ["isCustom", "updatedAt"]),

  homeworkAssignments: defineTable({
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    appointmentId: v.optional(v.id("appointments")),
    sessionId: v.optional(v.id("sessions")),
    assignedByClerkUserId: v.string(),
    // Copy of template at assignment-time so future template edits don't change the record.
    templateKey: v.optional(v.string()),
    templateSnapshotJson: v.string(),
    customTitle: v.optional(v.string()),
    instructions: v.optional(v.string()),
    status: v.union(
      v.literal("not_started"),
      v.literal("started"),
      v.literal("completed"),
    ),
    assignedAt: v.number(),
    dueAt: v.optional(v.number()),
    startedAt: v.optional(v.number()),
    completedAt: v.optional(v.number()),
    reminderCadenceDays: v.number(), // default 2
    lastReminderSentAt: v.optional(v.number()),
    aiSummaryStatus: v.optional(
      v.union(
        v.literal("pending"),
        v.literal("generated"),
        v.literal("failed"),
      ),
    ),
    aiSummary: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_patient_status", ["patientId", "status", "updatedAt"])
    .index("by_patient", ["patientId", "updatedAt"])
    .index("by_therapist", ["therapistId", "updatedAt"])
    .index("by_session", ["sessionId", "createdAt"])
    .index("by_due_status", ["status", "dueAt"]),

  homeworkEntries: defineTable({
    assignmentId: v.id("homeworkAssignments"),
    patientId: v.id("patients"),
    actorClerkUserId: v.string(),
    kind: v.union(
      v.literal("response"),
      v.literal("journal"),
      v.literal("status_change"),
    ),
    payloadJson: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_assignment", ["assignmentId", "createdAt"])
    .index("by_patient", ["patientId", "createdAt"]),

  homeworkReminderDeliveries: defineTable({
    assignmentId: v.id("homeworkAssignments"),
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    channel: v.union(v.literal("sms"), v.literal("email"), v.literal("push")),
    status: v.union(
      v.literal("pending"),
      v.literal("sent"),
      v.literal("skipped"),
      v.literal("failed"),
    ),
    scheduledFor: v.number(),
    sentAt: v.optional(v.number()),
    error: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_assignment_channel", ["assignmentId", "channel", "scheduledFor"])
    .index("by_patient_status_scheduled", [
      "patientId",
      "status",
      "scheduledFor",
    ])
    .index("by_therapist_status_scheduled", [
      "therapistId",
      "status",
      "scheduledFor",
    ])
    .index("by_status_scheduled", ["status", "scheduledFor"]),

  patientTimelineExports: defineTable({
    patientId: v.id("patients"),
    requestedByClerkUserId: v.string(),
    purpose: v.string(), // e.g., "outside_provider"
    status: v.union(
      v.literal("pending"),
      v.literal("completed"),
      v.literal("failed"),
    ),
    consentVerified: v.boolean(),
    fileStorageId: v.optional(v.id("_storage")),
    fileAssetId: v.optional(v.id("fileAssets")),
    error: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_patient", ["patientId", "createdAt"])
    .index("by_status", ["status", "createdAt"]),

  patientSessionAiSummaries: defineTable({
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),
    generatedByClerkUserId: v.string(),
    // JSON: { sessionIds: [...], summary: "...", sources: [...] }
    summaryJson: v.string(),
    model: v.string(),
    promptVersion: v.string(),
    createdAt: v.number(),
    expiresAt: v.number(),
  })
    .index("by_patient", ["patientId", "createdAt"])
    .index("by_patient_expires", ["patientId", "expiresAt"]),

  connectionChecks: defineTable({
    message: v.string(),
    source: v.string(),
    createdAt: v.number(),
  }).index("by_created_at", ["createdAt"]),

  supervisionNoteReviews: defineTable({
    noteId: v.id("notes"),
    noteVersionId: v.id("noteVersions"),
    patientId: v.id("patients"),
    sessionId: v.id("sessions"),
    associateTherapistId: v.id("therapists"),
    supervisorTherapistId: v.id("therapists"),
    status: v.union(
      v.literal("pending"),
      v.literal("approved"),
      v.literal("rejected"),
    ),
    submittedByClerkUserId: v.string(),
    submittedAt: v.number(),
    // Supervisor response
    supervisorClerkUserId: v.optional(v.string()),
    supervisorComments: v.optional(v.string()),
    supervisorSignedAt: v.optional(v.number()),
    supervisorIpAddress: v.optional(v.string()),
    // Metrics
    timeToDecisionMs: v.optional(v.number()),
    supervisorEdited: v.optional(v.boolean()),
    editDeltaChars: v.optional(v.number()),
    escalationId: v.optional(v.id("agentEscalations")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_note", ["noteId", "submittedAt"])
    .index("by_supervisor_status", [
      "supervisorTherapistId",
      "status",
      "submittedAt",
    ])
    .index("by_associate", ["associateTherapistId", "submittedAt"])
    .index("by_patient", ["patientId", "submittedAt"]),

  supervisionGroupSessions: defineTable({
    supervisorTherapistId: v.id("therapists"),
    supervisorClerkUserId: v.string(),
    dateIso: v.string(), // YYYY-MM-DD (local to supervisor)
    durationMinutes: v.number(),
    attendeesTherapistIds: v.array(v.id("therapists")),
    notes: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_supervisor", ["supervisorTherapistId", "dateIso"])
    .index("by_date", ["dateIso"]),

  charges: defineTable({
    sessionId: v.id("sessions"),
    appointmentId: v.id("appointments"),
    patientId: v.id("patients"),
    therapistId: v.id("therapists"),

    status: v.union(
      v.literal("draft"),
      v.literal("approved"),
      v.literal("submitted"),
      v.literal("accepted"),
      v.literal("rejected"),
      v.literal("paid"),
      v.literal("denied"),
      v.literal("appealed"),
      v.literal("written_off"),
    ),

    // Billing codes
    cpt: v.string(),
    icd10: v.array(v.string()),
    modifiers: v.array(v.string()),
    placeOfService: v.optional(v.string()),

    // Prior auth linking (when applicable)
    authorizationId: v.optional(v.id("authorizations")),
    authorizationNumber: v.optional(v.string()),
    holdCodes: v.optional(v.array(v.string())),

    // Amounts (placeholder; fee schedule integration comes later)
    expectedReimbursementCents: v.optional(v.number()),
    patientOwesCents: v.optional(v.number()),
    patientPaidCents: v.optional(v.number()),
    patientWriteOffCents: v.optional(v.number()),
    revenueCategory: v.optional(
      v.union(
        v.literal("insurance"),
        v.literal("self_pay"),
        v.literal("sliding_scale_adjustment"),
      ),
    ),
    slidingScaleDiscountCents: v.optional(v.number()),

    // Operational timestamps
    dateOfServiceUtcMs: v.number(),
    approvedAt: v.optional(v.number()),
    submittedAt: v.optional(v.number()),
    acceptedAt: v.optional(v.number()),
    rejectedAt: v.optional(v.number()),
    paidAt: v.optional(v.number()),
    deniedAt: v.optional(v.number()),
    writtenOffAt: v.optional(v.number()),

    createdByClerkUserId: v.string(),
    approvedByClerkUserId: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_status", ["status", "updatedAt"])
    .index("by_patient", ["patientId", "dateOfServiceUtcMs"])
    .index("by_therapist", ["therapistId", "dateOfServiceUtcMs"])
    .index("by_session", ["sessionId"])
    .index("by_appointment", ["appointmentId"]),

  claims: defineTable({
    // A claim may include one or more charges (batching).
    chargeIds: v.array(v.id("charges")),
    status: v.union(
      v.literal("draft"),
      v.literal("submitted"),
      v.literal("accepted_by_clearinghouse"),
      v.literal("rejected_by_clearinghouse"),
      v.literal("accepted_by_payer"),
      v.literal("rejected_by_payer"),
      v.literal("paid"),
      v.literal("denied"),
      v.literal("voided"),
    ),
    previousClaimId: v.optional(v.id("claims")),
    payerSequence: v.optional(
      v.union(
        v.literal("primary"),
        v.literal("secondary"),
        v.literal("tertiary"),
      ),
    ),
    clearinghouse: v.string(), // placeholder: "office_ally_mock"
    payerName: v.optional(v.string()),
    payerCategory: v.optional(
      v.union(
        v.literal("medicaid"),
        v.literal("medicare"),
        v.literal("commercial"),
        v.literal("self_pay"),
        v.literal("unknown"),
      ),
    ),

    // Stored for audit: EDI payloads (837P and 277CA).
    edi837p: v.string(),
    edi277ca: v.optional(v.string()),

    // Denial metadata (from 277/835). Stored as JSON for flexibility.
    denialCategory: v.optional(
      v.union(
        v.literal("eligibility"),
        v.literal("auth"),
        v.literal("coding"),
        v.literal("documentation"),
        v.literal("medical_necessity"),
        v.literal("timely_filing"),
        v.literal("other"),
      ),
    ),
    denialCodesJson: v.optional(v.string()), // array of { system: "CARC"|"RARC", code, group?, description?, amountCents? }
    denialReasonText: v.optional(v.string()),
    denialReceivedAt: v.optional(v.number()),
    escalationId: v.optional(v.id("agentEscalations")),

    // Submission metadata
    submittedAt: v.optional(v.number()),
    acceptedAt: v.optional(v.number()),
    rejectedAt: v.optional(v.number()),
    externalClaimId: v.optional(v.string()),
    rejectionReason: v.optional(v.string()),

    // Revenue cycle metrics
    earliestDosUtcMs: v.number(),
    daysFromDosToSubmission: v.optional(v.number()),

    createdByClerkUserId: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_status", ["status", "updatedAt"])
    .index("by_previous_claim", ["previousClaimId", "updatedAt"])
    .index("by_payer_status", ["payerName", "status", "updatedAt"])
    .index("by_created_at", ["createdAt"])
    .index("by_submitted_at", ["submittedAt"]),

  billingScrubRules: defineTable({
    payerName: v.string(), // e.g. "NY Medicaid", "Aetna"
    status: v.union(v.literal("active"), v.literal("archived")),
    // JSON blob describing payer-specific rules/quirks learned from denials.
    // Keep this human-reviewable; it's editable by billing staff.
    rulesJson: v.string(),
    createdByClerkUserId: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_payer", ["payerName", "status", "updatedAt"])
    .index("by_status", ["status", "updatedAt"]),

  feeScheduleRates: defineTable({
    payerCategory: v.union(
      v.literal("medicaid"),
      v.literal("commercial"),
      v.literal("self_pay"),
    ),
    payerName: v.optional(v.string()),
    state: v.optional(v.string()),
    cpt: v.string(),
    modifiers: v.array(v.string()),
    rateCents: v.number(),
    status: v.union(v.literal("active"), v.literal("archived")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_lookup", ["payerCategory", "cpt", "status"])
    .index("by_payer", ["payerName", "payerCategory", "status"])
    .index("by_status", ["status", "updatedAt"]),

  billingScrubRuns: defineTable({
    actorClerkUserId: v.string(),
    payerName: v.optional(v.string()),
    payerCategory: v.optional(
      v.union(
        v.literal("medicaid"),
        v.literal("medicare"),
        v.literal("commercial"),
        v.literal("self_pay"),
        v.literal("unknown"),
      ),
    ),
    chargeIds: v.array(v.id("charges")),
    // "blocker" means should be fixed before submission; "warning" is advisory.
    blockerCount: v.number(),
    warningCount: v.number(),
    savedRevenueCents: v.number(), // heuristic: sum of expected reimbursement for blocked charges
    aiEnabled: v.boolean(),
    aiModel: v.optional(v.string()),
    findingsJson: v.string(), // array of {severity, code, message, chargeId?, suggestedFix?}
    overridden: v.boolean(),
    overrideReason: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_created_at", ["createdAt"])
    .index("by_actor", ["actorClerkUserId", "createdAt"])
    .index("by_payer", ["payerName", "createdAt"])
    .index("by_saved_revenue", ["savedRevenueCents", "createdAt"]),

  claimRepairAttempts: defineTable({
    claimId: v.id("claims"),
    actorClerkUserId: v.string(),
    attemptNumber: v.number(),
    status: v.union(
      v.literal("clean"),
      v.literal("repaired_clean"),
      v.literal("blocked_human_review"),
      v.literal("unsafe_to_repair"),
    ),
    repairAttemptCount: v.number(),
    repairsApplied: v.array(v.string()),
    scrubFailureReasons: v.array(v.string()),
    scrubRunIds: v.array(v.string()),
    routedToHumanAt: v.optional(v.number()),
    escalationId: v.optional(v.id("agentEscalations")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_claim", ["claimId", "createdAt"])
    .index("by_status", ["status", "createdAt"])
    .index("by_created_at", ["createdAt"]),

  denialReplayOutcomes: defineTable({
    claimId: v.id("claims"),
    remittanceLineId: v.optional(v.id("remittanceLines")),
    appealId: v.optional(v.id("appeals")),
    escalationId: v.optional(v.id("agentEscalations")),
    category: v.union(
      v.literal("eligibility"),
      v.literal("authorization"),
      v.literal("coding"),
      v.literal("documentation"),
      v.literal("medical_necessity"),
      v.literal("timely_filing"),
      v.literal("COB"),
      v.literal("duplicate"),
      v.literal("other"),
    ),
    recoveryLane: v.union(
      v.literal("corrected_claim"),
      v.literal("retro_auth"),
      v.literal("appeal"),
      v.literal("patient_responsibility_review"),
      v.literal("writeoff_review"),
      v.literal("human_investigation"),
    ),
    recommendationSummary: v.string(),
    recommendedAction: v.string(),
    humanOnlyReasons: v.array(v.string()),
    evidencePacketJson: v.string(),
    status: v.union(
      v.literal("recommended"),
      v.literal("task_created"),
      v.literal("escalated"),
      v.literal("closed"),
    ),
    createdByClerkUserId: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_claim", ["claimId", "createdAt"])
    .index("by_remittance_line", ["remittanceLineId", "createdAt"])
    .index("by_category", ["category", "createdAt"])
    .index("by_recovery_lane", ["recoveryLane", "createdAt"])
    .index("by_status", ["status", "createdAt"]),

  billingScrubWeeklyReports: defineTable({
    windowStartMs: v.number(),
    windowEndMs: v.number(),
    reportJson: v.string(), // { totalRuns, totalBlockers, totalWarnings, savedRevenueCents, byPayer: {...} }
    capturedAt: v.number(),
  }).index("by_captured_at", ["capturedAt"]),

  arSnapshots: defineTable({
    capturedAt: v.number(),
    windowDays: v.number(),
    snapshotJson: v.string(), // aggregated AR report payload
    createdByClerkUserId: v.string(),
    createdAt: v.number(),
  })
    .index("by_captured_at", ["capturedAt"])
    .index("by_created_at", ["createdAt"]),

  billingAccounts: defineTable({
    clerkUserId: v.string(),
    stripeCustomerId: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_clerk_user_id", ["clerkUserId"]),

  patientStatements: defineTable({
    patientId: v.id("patients"),
    clerkUserId: v.string(),
    status: v.union(v.literal("open"), v.literal("paid"), v.literal("void")),
    totalDueCents: v.number(),
    dueDateIso: v.optional(v.string()),
    payToken: v.string(),
    lastSentAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_patient", ["patientId", "createdAt"])
    .index("by_token", ["payToken"])
    .index("by_status", ["status", "updatedAt"]),

  patientStatementItems: defineTable({
    statementId: v.id("patientStatements"),
    chargeId: v.optional(v.id("charges")),
    description: v.string(),
    amountCents: v.number(),
    createdAt: v.number(),
  })
    .index("by_statement", ["statementId", "createdAt"])
    .index("by_charge", ["chargeId", "createdAt"]),

  patientPayments: defineTable({
    patientId: v.id("patients"),
    clerkUserId: v.string(),
    statementId: v.optional(v.id("patientStatements")),
    paymentPlanId: v.optional(v.id("paymentPlans")),
    appointmentId: v.optional(v.id("appointments")),
    kind: v.union(
      v.literal("copay"),
      v.literal("statement"),
      v.literal("payment_plan"),
    ),
    amountCents: v.number(),
    status: v.union(
      v.literal("pending"),
      v.literal("succeeded"),
      v.literal("failed"),
      v.literal("refunded"),
    ),
    stripeCheckoutSessionId: v.optional(v.string()),
    stripePaymentIntentId: v.optional(v.string()),
    failureReason: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
    succeededAt: v.optional(v.number()),
  })
    .index("by_patient", ["patientId", "createdAt"])
    .index("by_status", ["status", "updatedAt"])
    .index("by_stripe_session", ["stripeCheckoutSessionId"]),

  paymentPlans: defineTable({
    patientId: v.id("patients"),
    clerkUserId: v.string(),
    status: v.union(
      v.literal("active"),
      v.literal("paused"),
      v.literal("completed"),
      v.literal("cancelled"),
    ),
    totalCents: v.number(),
    installmentCents: v.number(),
    intervalDays: v.number(),
    stripeCustomerId: v.optional(v.string()),
    stripePaymentMethodId: v.optional(v.string()),
    nextChargeAt: v.optional(v.number()),
    createdByClerkUserId: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_patient", ["patientId", "createdAt"]),

  superbills: defineTable({
    patientId: v.id("patients"),
    clerkUserId: v.string(),
    startDateIso: v.string(),
    endDateIso: v.string(),
    status: v.union(
      v.literal("pending"),
      v.literal("ready"),
      v.literal("failed"),
    ),
    token: v.string(),
    pdfStorageId: v.optional(v.id("_storage")),
    fileAssetId: v.optional(v.id("fileAssets")),
    lastEmailedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_patient", ["patientId", "createdAt"])
    .index("by_clerk_user_id", ["clerkUserId", "createdAt"])
    .index("by_token", ["token"])
    .index("by_status", ["status", "updatedAt"]),

  superbillDownloads: defineTable({
    superbillId: v.id("superbills"),
    patientId: v.id("patients"),
    actorClerkUserId: v.string(),
    downloadedAt: v.number(),
  })
    .index("by_superbill", ["superbillId", "downloadedAt"])
    .index("by_patient", ["patientId", "downloadedAt"])
    .index("by_downloaded_at", ["downloadedAt"]),

  slidingScaleProfiles: defineTable({
    patientId: v.id("patients"),
    clerkUserId: v.string(),
    householdSize: v.number(),
    annualIncomeCents: v.number(),
    // Optional docs in file storage (paystub, W-2, tax return).
    incomeDocFileAssetIds: v.array(v.id("fileAssets")),
    verificationStatus: v.union(
      v.literal("not_provided"),
      v.literal("pending_review"),
      v.literal("verified"),
      v.literal("expired"),
      v.literal("denied"),
    ),
    verifiedAt: v.optional(v.number()),
    recertDueAt: v.optional(v.number()),
    staffOverrideFeeCents: v.optional(v.number()),
    staffOverrideReason: v.optional(v.string()),
    staffOverrideByClerkUserId: v.optional(v.string()),
    updatedAt: v.number(),
    createdAt: v.number(),
  })
    .index("by_patient", ["patientId", "updatedAt"])
    .index("by_clerk_user_id", ["clerkUserId", "updatedAt"])
    .index("by_status_recert", ["verificationStatus", "recertDueAt"]),

  slidingScaleTiers: defineTable({
    key: v.union(v.literal("default")),
    tiersJson: v.string(), // array of { householdSize, maxIncomeCents, feeCents }
    updatedAt: v.number(),
  }).index("by_key", ["key"]),

  claimEvents: defineTable({
    claimId: v.id("claims"),
    actorClerkUserId: v.string(),
    eventType: v.string(), // created, submitted, 277ca_received, status_updated, resubmitted
    metadataJson: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_claim", ["claimId", "createdAt"])
    .index("by_created_at", ["createdAt"]),

  clearinghouseTransactions: defineTable({
    vendor: v.string(),
    mode: v.union(
      v.literal("mock"),
      v.literal("optum_sandbox"),
      v.literal("stedi_test"),
      v.literal("availity_demo"),
      v.literal("production"),
    ),
    transactionType: v.union(
      v.literal("837p"),
      v.literal("999"),
      v.literal("277ca"),
      v.literal("835"),
      v.literal("validation"),
      v.literal("status"),
    ),
    direction: v.union(v.literal("outbound"), v.literal("inbound")),
    relatedClaimId: v.optional(v.id("claims")),
    relatedBatchId: v.optional(v.string()),
    payloadHash: v.string(),
    payloadPreview: v.optional(v.string()),
    responseStatus: v.optional(v.string()),
    responsePreview: v.optional(v.string()),
    externalTransactionId: v.optional(v.string()),
    idempotencyKey: v.string(),
    createdByClerkUserId: v.string(),
    createdAt: v.number(),
  })
    .index("by_claim", ["relatedClaimId", "createdAt"])
    .index("by_vendor_mode", ["vendor", "mode", "createdAt"])
    .index("by_external_transaction_id", ["externalTransactionId"])
    .index("by_created_at", ["createdAt"]),

  claimBatches: defineTable({
    batchControlNumber: v.string(),
    mode: v.union(
      v.literal("mock"),
      v.literal("optum_sandbox"),
      v.literal("stedi_test"),
      v.literal("availity_demo"),
      v.literal("production"),
    ),
    vendor: v.string(),
    status: v.union(
      v.literal("draft"),
      v.literal("generated"),
      v.literal("submitted"),
      v.literal("file_accepted"),
      v.literal("file_rejected"),
      v.literal("partially_accepted"),
      v.literal("completed"),
      v.literal("cancelled"),
    ),
    generated837PayloadHash: v.optional(v.string()),
    generated837PayloadPreview: v.optional(v.string()),
    submittedAt: v.optional(v.number()),
    createdByClerkUserId: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_status", ["status", "updatedAt"])
    .index("by_vendor_mode", ["vendor", "mode", "createdAt"])
    .index("by_created_at", ["createdAt"]),

  claimBatchItems: defineTable({
    batchId: v.id("claimBatches"),
    claimId: v.id("claims"),
    externalClaimId: v.string(),
    itemStatus: v.union(
      v.literal("queued"),
      v.literal("generated"),
      v.literal("submitted"),
      v.literal("accepted"),
      v.literal("rejected"),
      v.literal("paid"),
      v.literal("denied"),
      v.literal("cancelled"),
    ),
    rejectionCategory: v.optional(v.string()),
    rejectionReason: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_batch", ["batchId", "createdAt"])
    .index("by_claim", ["claimId", "createdAt"])
    .index("by_status", ["itemStatus", "updatedAt"])
    .index("by_external_claim_id", ["externalClaimId"]),

  claimAcknowledgments: defineTable({
    claimId: v.optional(v.id("claims")),
    batchId: v.id("claimBatches"),
    ackType: v.union(v.literal("999"), v.literal("277ca")),
    status: v.union(
      v.literal("accepted"),
      v.literal("rejected"),
      v.literal("pending"),
      v.literal("unknown"),
    ),
    rejectionCategory: v.optional(v.string()),
    rejectionReason: v.optional(v.string()),
    payerControlNumber: v.optional(v.string()),
    clearinghouseTraceId: v.optional(v.string()),
    rawPayloadHash: v.optional(v.string()),
    payloadPreview: v.optional(v.string()),
    receivedAt: v.number(),
    createdAt: v.number(),
  })
    .index("by_batch", ["batchId", "createdAt"])
    .index("by_claim", ["claimId", "createdAt"])
    .index("by_status", ["status", "createdAt"]),

  remittanceReports: defineTable({
    vendor: v.string(),
    mode: v.union(
      v.literal("mock"),
      v.literal("optum_sandbox"),
      v.literal("stedi_test"),
      v.literal("availity_demo"),
      v.literal("production"),
    ),
    eraTraceId: v.string(),
    checkOrEftNumber: v.optional(v.string()),
    payerName: v.optional(v.string()),
    receivedAt: v.number(),
    totalPaidCents: v.number(),
    status: v.union(
      v.literal("received"),
      v.literal("parsed"),
      v.literal("posted"),
      v.literal("partially_posted"),
      v.literal("review"),
    ),
    rawPayloadHash: v.optional(v.string()),
    payloadPreview: v.optional(v.string()),
    createdByClerkUserId: v.string(),
    createdAt: v.number(),
  })
    .index("by_status", ["status", "createdAt"])
    .index("by_vendor_mode", ["vendor", "mode", "createdAt"])
    .index("by_created_at", ["createdAt"]),

  remittanceLines: defineTable({
    remittanceReportId: v.id("remittanceReports"),
    claimId: v.optional(v.id("claims")),
    externalClaimId: v.string(),
    serviceDate: v.optional(v.string()),
    cpt: v.optional(v.string()),
    billedCents: v.number(),
    allowedCents: v.optional(v.number()),
    paidCents: v.number(),
    adjustmentCents: v.optional(v.number()),
    patientResponsibilityCents: v.optional(v.number()),
    carcCodes: v.optional(v.array(v.string())),
    rarcCodes: v.optional(v.array(v.string())),
    status: v.union(
      v.literal("paid"),
      v.literal("partial"),
      v.literal("denied"),
      v.literal("cob"),
      v.literal("overpayment"),
      v.literal("unmatched"),
      v.literal("review"),
    ),
    createdAt: v.number(),
  })
    .index("by_report", ["remittanceReportId", "createdAt"])
    .index("by_claim", ["claimId", "createdAt"])
    .index("by_status", ["status", "createdAt"])
    .index("by_external_claim_id", ["externalClaimId"]),

  clearinghouseReplayScenarios: defineTable({
    scenarioKey: v.string(),
    title: v.string(),
    description: v.string(),
    mode: v.union(
      v.literal("mock"),
      v.literal("optum_sandbox"),
      v.literal("stedi_test"),
      v.literal("availity_demo"),
      v.literal("production"),
    ),
    expected999Status: v.union(
      v.literal("accepted"),
      v.literal("rejected"),
      v.literal("pending"),
      v.literal("unknown"),
    ),
    expected277caStatus: v.union(
      v.literal("accepted"),
      v.literal("rejected"),
      v.literal("pending"),
      v.literal("unknown"),
    ),
    expected835Status: v.union(
      v.literal("paid"),
      v.literal("partial"),
      v.literal("denied"),
      v.literal("cob"),
      v.literal("overpayment"),
      v.literal("unmatched"),
      v.literal("review"),
    ),
    active: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_scenario_key", ["scenarioKey"])
    .index("by_status", ["active", "updatedAt"])
    .index("by_created_at", ["createdAt"]),

  clearinghouseReplayRuns: defineTable({
    scenarioKey: v.string(),
    startedAt: v.number(),
    completedAt: v.optional(v.number()),
    status: v.union(
      v.literal("running"),
      v.literal("passed"),
      v.literal("failed"),
      v.literal("partial"),
    ),
    expectedBatchStatus: v.optional(v.string()),
    actualBatchStatus: v.optional(v.string()),
    expectedClaimStatus: v.optional(v.string()),
    actualClaimStatus: v.optional(v.string()),
    expected999Status: v.optional(v.string()),
    actual999Status: v.optional(v.string()),
    expected277caStatus: v.optional(v.string()),
    actual277caStatus: v.optional(v.string()),
    expected835Status: v.optional(v.string()),
    actual835Status: v.optional(v.string()),
    expectedHumanReview: v.optional(v.string()),
    actualHumanReview: v.optional(v.string()),
    notes: v.optional(v.string()),
    createdByClerkUserId: v.string(),
  })
    .index("by_scenario_started", ["scenarioKey", "startedAt"])
    .index("by_status_started", ["status", "startedAt"])
    .index("by_created_by_started", ["createdByClerkUserId", "startedAt"])
    .index("by_started", ["startedAt"]),

  clearinghouseReplayRunSteps: defineTable({
    replayRunId: v.id("clearinghouseReplayRuns"),
    stepKey: v.string(),
    stepLabel: v.string(),
    expected: v.optional(v.string()),
    actual: v.optional(v.string()),
    status: v.union(
      v.literal("passed"),
      v.literal("failed"),
      v.literal("skipped"),
      v.literal("running"),
    ),
    errorMessage: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_run", ["replayRunId", "createdAt"])
    .index("by_run_step", ["replayRunId", "stepKey"]),

  appeals: defineTable({
    claimId: v.id("claims"),
    payerName: v.optional(v.string()),
    status: v.union(
      v.literal("draft"),
      v.literal("filed"),
      v.literal("awaiting_response"),
      v.literal("won"),
      v.literal("lost"),
      v.literal("partial"),
      v.literal("cancelled"),
    ),
    category: v.optional(
      v.union(
        v.literal("eligibility"),
        v.literal("auth"),
        v.literal("coding"),
        v.literal("documentation"),
        v.literal("medical_necessity"),
        v.literal("timely_filing"),
        v.literal("other"),
      ),
    ),
    denialCodesJson: v.optional(v.string()),
    denialReasonText: v.optional(v.string()),
    dateOfServiceUtcMs: v.optional(v.number()),
    deniedAmountCents: v.optional(v.number()),

    timelyFilingDeadlineIso: v.optional(v.string()), // YYYY-MM-DD (payer appeal deadline)
    filedAt: v.optional(v.number()),
    decidedAt: v.optional(v.number()),

    // Draft content (AI-assisted). Stored as plain text for now.
    draftLetterText: v.optional(v.string()),
    draftModel: v.optional(v.string()),
    draftPromptVersion: v.optional(v.string()),
    draftGeneratedAt: v.optional(v.number()),
    lastEditedAt: v.optional(v.number()),
    lastEditedByClerkUserId: v.optional(v.string()),

    // Batch appeal support
    batchId: v.optional(v.string()),

    createdByClerkUserId: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_claim", ["claimId"])
    .index("by_status", ["status", "updatedAt"])
    .index("by_payer_status", ["payerName", "status", "updatedAt"])
    .index("by_batch", ["batchId", "createdAt"])
    .index("by_deadline", ["timelyFilingDeadlineIso", "updatedAt"]),

  appealEvents: defineTable({
    appealId: v.id("appeals"),
    actorClerkUserId: v.string(),
    eventType: v.string(), // created, draft_generated, edited, filed, outcome_updated
    metadataJson: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_appeal", ["appealId", "createdAt"])
    .index("by_created_at", ["createdAt"]),

  eraFiles: defineTable({
    payerName: v.optional(v.string()),
    // Raw 835 EDI stored for audit (PHI). Treat as restricted access.
    raw835: v.string(),
    fileHash: v.optional(v.string()),
    receivedAt: v.number(),
    parsedOk: v.boolean(),
    parseError: v.optional(v.string()),
    totalClaimPayments: v.optional(v.number()),
    totalPaidCents: v.optional(v.number()),
    createdByClerkUserId: v.string(),
    createdAt: v.number(),
  })
    .index("by_received_at", ["receivedAt"])
    .index("by_created_at", ["createdAt"]),

  eraClaimPayments: defineTable({
    eraFileId: v.id("eraFiles"),
    payerName: v.optional(v.string()),
    // Claim identifiers as found in 835.
    claimControlNumber: v.optional(v.string()), // CLP01
    clearinghouseClaimId: v.optional(v.string()), // CLP07 (placeholder)
    claimId: v.optional(v.id("claims")),
    matched: v.boolean(),
    matchNote: v.optional(v.string()),

    status: v.union(
      v.literal("paid"),
      v.literal("denied"),
      v.literal("reversed"),
      v.literal("other"),
    ),

    totalChargeCents: v.optional(v.number()),
    totalPaidCents: v.number(),
    patientResponsibilityCents: v.optional(v.number()),
    adjustmentsJson: v.optional(v.string()), // array of {group, code, amountCents, description?}

    submissionToPaymentDays: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_era_file", ["eraFileId", "createdAt"])
    .index("by_claim", ["claimId", "createdAt"])
    .index("by_matched", ["matched", "createdAt"])
    .index("by_created_at", ["createdAt"]),

  eraServiceLines: defineTable({
    eraClaimPaymentId: v.id("eraClaimPayments"),
    claimId: v.optional(v.id("claims")),
    chargeId: v.optional(v.id("charges")),
    matched: v.boolean(),
    matchNote: v.optional(v.string()),

    cpt: v.optional(v.string()),
    modifiers: v.optional(v.array(v.string())),
    revenueCode: v.optional(v.string()),

    lineChargeCents: v.optional(v.number()),
    linePaidCents: v.number(),
    allowedCents: v.optional(v.number()),
    adjustmentsJson: v.optional(v.string()), // array of {group, code, amountCents}

    createdAt: v.number(),
  })
    .index("by_era_claim_payment", ["eraClaimPaymentId", "createdAt"])
    .index("by_charge", ["chargeId", "createdAt"])
    .index("by_claim", ["claimId", "createdAt"]),

  paymentPostingBatches: defineTable({
    batchNumber: v.string(),
    postedDateIso: v.string(),
    status: v.union(
      v.literal("open"),
      v.literal("balanced"),
      v.literal("closed"),
    ),
    totalReceivedCents: v.number(),
    postedTotalCents: v.number(),
    differenceCents: v.number(),
    note: v.optional(v.string()),
    createdByClerkUserId: v.string(),
    closedByClerkUserId: v.optional(v.string()),
    closedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_status", ["status", "updatedAt"])
    .index("by_posted_date", ["postedDateIso", "updatedAt"])
    .index("by_batch_number", ["batchNumber"]),

  chargePaymentPostings: defineTable({
    batchId: v.optional(v.id("paymentPostingBatches")),
    chargeId: v.id("charges"),
    eraServiceLineId: v.optional(v.id("eraServiceLines")),
    postedByClerkUserId: v.string(),
    source: v.optional(v.union(v.literal("era"), v.literal("manual"))),
    paidCents: v.number(),
    adjustmentCents: v.optional(v.number()),
    adjustmentReason: v.optional(
      v.union(
        v.literal("contractual"),
        v.literal("bad_debt"),
        v.literal("small_balance"),
        v.literal("provider_error"),
        v.literal("payer_error"),
        v.literal("timely_filing_lost"),
      ),
    ),
    patientResponsibilityCents: v.optional(v.number()),
    writeOffCents: v.optional(v.number()),
    denialCodesJson: v.optional(v.string()),
    note: v.optional(v.string()),
    postedAt: v.number(),
  })
    .index("by_batch", ["batchId", "postedAt"])
    .index("by_charge", ["chargeId", "postedAt"])
    .index("by_era_service_line", ["eraServiceLineId", "postedAt"])
    .index("by_posted_at", ["postedAt"]),

  mandatoryReports: defineTable({
    patientId: v.id("patients"),
    therapistId: v.id("therapists"), // reporting clinician (associate or licensed)
    initiatedByClerkUserId: v.string(),
    state: v.string(), // patient state of residence (decrypted/normalized for routing)
    reportType: v.union(
      v.literal("child_abuse"),
      v.literal("elder_abuse"),
      v.literal("duty_to_warn"),
    ),
    status: v.union(
      v.literal("initiated"),
      v.literal("draft"),
      v.literal("sent"),
      v.literal("closed"),
    ),
    legalHold: v.boolean(),
    // Structured fields (kept PHI-safe in access layer; stored as JSON for flexibility per state).
    formJson: v.string(),
    // Context snapshot at initiation time (transcript snippets, note refs). JSON.
    contextJson: v.optional(v.string()),
    // Delivery details
    recipientName: v.optional(v.string()),
    recipientFax: v.optional(v.string()),
    recipientPhone: v.optional(v.string()),
    outcome: v.optional(v.string()),
    sentAt: v.optional(v.number()),
    // Fax-ready PDF
    pdfStorageId: v.optional(v.id("_storage")),
    fileAssetId: v.optional(v.id("fileAssets")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_patient", ["patientId", "createdAt"])
    .index("by_status", ["status", "updatedAt"])
    .index("by_therapist_status", ["therapistId", "status", "updatedAt"]),

  mandatoryReportEvents: defineTable({
    reportId: v.id("mandatoryReports"),
    actorClerkUserId: v.string(),
    eventType: v.string(), // initiated, updated, pdf_generated, sent, outcome_updated
    metadataJson: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_report", ["reportId", "createdAt"])
    .index("by_created_at", ["createdAt"]),

  demoRequests: defineTable({
    clinicName: v.string(),
    contactName: v.string(),
    email: v.string(),
    phone: v.string(),
    numberOfTherapists: v.number(),
    currentEhr: v.string(),
    biggestPainPoint: v.string(),
    source: v.optional(v.string()),
    userAgent: v.optional(v.string()),
    ipHash: v.optional(v.string()),
    status: v.union(
      v.literal("new"),
      v.literal("contacted"),
      v.literal("qualified"),
      v.literal("closed"),
    ),
    notificationStatus: v.union(
      v.literal("pending"),
      v.literal("sent"),
      v.literal("skipped"),
      v.literal("failed"),
    ),
    notificationError: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_created_at", ["createdAt"])
    .index("by_email", ["email"])
    .index("by_status", ["status"]),

  demoRequestRateLimits: defineTable({
    key: v.string(),
    windowStart: v.number(),
    count: v.number(),
    updatedAt: v.number(),
  }).index("by_key", ["key"]),

  googleReviews: defineTable({
    platform: v.literal("google"),
    reviewId: v.string(),
    locationName: v.optional(v.string()),
    reviewerDisplayName: v.optional(v.string()),
    reviewerProfilePhotoUrl: v.optional(v.string()),
    starRating: v.number(),
    comment: v.optional(v.string()),
    createTime: v.optional(v.number()),
    updateTime: v.optional(v.number()),
    sentiment: v.union(
      v.literal("positive"),
      v.literal("neutral"),
      v.literal("negative"),
    ),
    containsTherapistName: v.optional(v.boolean()),
    mentionedTherapistNames: v.optional(v.array(v.string())),
    ownerReplied: v.optional(v.boolean()),
    ownerReplyText: v.optional(v.string()),
    ownerReplyUpdatedAt: v.optional(v.number()),
    adminSeenAt: v.optional(v.number()),
    alertSentAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_platform_review_id", ["platform", "reviewId"])
    .index("by_created_at", ["createdAt"])
    .index("by_sentiment", ["sentiment", "createdAt"]),

  reviewResponseDrafts: defineTable({
    reviewId: v.id("googleReviews"),
    platform: v.literal("google"),
    tone: v.union(
      v.literal("calm_professional"),
      v.literal("warm_apologetic"),
      v.literal("brief_neutral"),
    ),
    draftText: v.string(),
    generatedBy: v.string(),
    generatedAt: v.number(),
  })
    .index("by_review", ["reviewId", "generatedAt"])
    .index("by_generated_at", ["generatedAt"]),

  reviewRequests: defineTable({
    clerkUserId: v.string(),
    patientId: v.optional(v.id("patients")),
    source: v.string(),
    channel: v.union(v.literal("sms"), v.literal("email")),
    status: v.union(
      v.literal("queued"),
      v.literal("sent"),
      v.literal("skipped"),
      v.literal("failed"),
    ),
    error: v.optional(v.string()),
    sentAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_status", ["status", "createdAt"])
    .index("by_clerk_user", ["clerkUserId", "createdAt"]),

  googleReviewSyncState: defineTable({
    key: v.string(),
    lastSyncAt: v.optional(v.number()),
    lastError: v.optional(v.string()),
    updatedAt: v.number(),
  }).index("by_key", ["key"]),

  auditEvents: defineTable({
    actorId: v.string(),
    action: v.string(),
    resourceType: v.string(),
    resourceId: v.string(),
    metadata: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_resource", ["resourceType", "resourceId"])
    .index("by_created_at", ["createdAt"]),

  leads: defineTable({
    phone: v.string(),
    displayName: v.optional(v.string()),
    source: v.union(v.literal("call"), v.literal("web"), v.literal("referral")),
    status: v.union(
      v.literal("new"),
      v.literal("intake_sent"),
      v.literal("intake_started"),
      v.literal("converted"),
      v.literal("lost"),
    ),
    riskFlag: v.optional(
      v.union(
        v.literal("green"),
        v.literal("yellow"),
        v.literal("red"),
        v.literal("unknown"),
      ),
    ),
    lastContactedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_phone", ["phone"])
    .index("by_status_updated", ["status", "updatedAt"]),

  callSessions: defineTable({
    leadId: v.optional(v.id("leads")),
    patientId: v.optional(v.id("patients")),
    channel: v.union(
      v.literal("retell_inbound"),
      v.literal("retell_outbound"),
      v.literal("manual"),
    ),
    phone: v.string(),
    startedAt: v.number(),
    endedAt: v.optional(v.number()),
    transcriptStorageId: v.optional(v.id("_storage")),
    summaryText: v.optional(v.string()),
    riskClassification: v.union(
      v.literal("green"),
      v.literal("yellow"),
      v.literal("red"),
      v.literal("unknown"),
    ),
    retellCallId: v.optional(v.string()),
    escalationId: v.optional(v.id("agentEscalations")),
    createdAt: v.number(),
  })
    .index("by_created_at", ["createdAt"])
    .index("by_phone_created", ["phone", "createdAt"])
    .index("by_lead_created", ["leadId", "createdAt"]),

  intakeLinks: defineTable({
    leadId: v.optional(v.id("leads")),
    patientId: v.optional(v.id("patients")),
    tokenHash: v.string(),
    sentVia: v.union(v.literal("sms"), v.literal("email")),
    sentAt: v.number(),
    opened: v.boolean(),
    openedAt: v.optional(v.number()),
    completedAt: v.optional(v.number()),
    expiresAt: v.number(),
  })
    .index("by_token_hash", ["tokenHash"])
    .index("by_lead", ["leadId", "sentAt"])
    .index("by_patient", ["patientId", "sentAt"]),

  communicationEvents: defineTable({
    entityType: v.string(),
    entityId: v.string(),
    channel: v.union(v.literal("sms"), v.literal("email"), v.literal("call")),
    direction: v.union(v.literal("in"), v.literal("out")),
    provider: v.string(),
    providerMessageId: v.optional(v.string()),
    status: v.union(
      v.literal("queued"),
      v.literal("sent"),
      v.literal("delivered"),
      v.literal("failed"),
      v.literal("sandboxed"),
    ),
    bodyPreview: v.string(),
    createdAt: v.number(),
  })
    .index("by_entity", ["entityType", "entityId", "createdAt"])
    .index("by_created_at", ["createdAt"]),

  intakeSessions: defineTable({
    leadId: v.optional(v.id("leads")),
    patientId: v.optional(v.id("patients")),
    status: v.union(
      v.literal("started"),
      v.literal("abandoned"),
      v.literal("completed"),
      v.literal("escalated"),
    ),
    currentStepKey: v.string(),
    channelStarted: v.union(
      v.literal("voice"),
      v.literal("sms"),
      v.literal("web"),
      v.literal("staff"),
    ),
    resumeTokenHash: v.string(),
    lastActivityAt: v.number(),
    completedAt: v.optional(v.number()),
    riskLevel: v.optional(
      v.union(v.literal("green"), v.literal("yellow"), v.literal("red")),
    ),
    escalationId: v.optional(v.id("agentEscalations")),
    createdByAgentActionId: v.optional(v.id("agentActions")),
    createdAt: v.number(),
  })
    .index("by_resume_token", ["resumeTokenHash"])
    .index("by_patient_activity", ["patientId", "lastActivityAt"])
    .index("by_status_activity", ["status", "lastActivityAt"]),

  intakeSteps: defineTable({
    sessionId: v.id("intakeSessions"),
    stepKey: v.string(),
    answerJson: v.string(),
    validationStatus: v.union(
      v.literal("valid"),
      v.literal("needs_retry"),
      v.literal("needs_review"),
    ),
    modelUsed: v.optional(v.string()),
    confidence: v.optional(v.number()),
    submittedAt: v.number(),
  })
    .index("by_session", ["sessionId", "submittedAt"])
    .index("by_session_step", ["sessionId", "stepKey"]),

  agentWorkers: defineTable({
    slug: v.string(),
    displayName: v.string(),
    role: v.string(),
    status: v.union(
      v.literal("inactive"),
      v.literal("shadow"),
      v.literal("draft"),
      v.literal("assist"),
      v.literal("approval"),
      v.literal("autopilot_sampling"),
    ),
    allowedToolSlugs: v.array(v.string()),
    forbiddenActions: v.array(v.string()),
    ownerClerkUserId: v.string(),
    costCeilingCentsDaily: v.optional(v.number()),
    activePromptVersionKey: v.optional(v.string()),
    activeModel: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_slug", ["slug"])
    .index("by_status", ["status"]),

  agentTools: defineTable({
    slug: v.string(),
    workerSlugs: v.array(v.string()),
    inputSchemaJson: v.string(),
    outputSchemaJson: v.string(),
    sideEffectType: v.union(
      v.literal("none"),
      v.literal("notify"),
      v.literal("write"),
      v.literal("external_call"),
      v.literal("financial"),
      v.literal("clinical"),
    ),
    requiresApproval: v.boolean(),
    permissionScope: v.string(),
    status: v.union(
      v.literal("active"),
      v.literal("disabled"),
      v.literal("deprecated"),
    ),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_slug", ["slug"]),

  agentPrompts: defineTable({
    key: v.string(),
    workerSlug: v.string(),
    version: v.string(),
    systemPromptRef: v.string(),
    outputShape: v.optional(v.string()),
    changelog: v.optional(v.string()),
    approvedByClerkUserId: v.optional(v.string()),
    approvedAt: v.optional(v.number()),
    status: v.union(
      v.literal("draft"),
      v.literal("active"),
      v.literal("retired"),
    ),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_key", ["key"])
    .index("by_worker", ["workerSlug", "status"]),

  agentActions: defineTable({
    workerSlug: v.string(),
    workflowKey: v.string(),
    actionType: v.string(),
    toolSlug: v.optional(v.string()),
    promptKey: v.optional(v.string()),
    promptVersion: v.optional(v.string()),
    model: v.optional(v.string()),
    inputTokens: v.optional(v.number()),
    outputTokens: v.optional(v.number()),
    cachedInputTokens: v.optional(v.number()),
    latencyMs: v.optional(v.number()),
    costCents: v.number(),
    confidence: v.optional(v.number()),
    outcome: v.union(
      v.literal("ok"),
      v.literal("error"),
      v.literal("escalated"),
      v.literal("skipped"),
    ),
    errorMessage: v.optional(v.string()),
    entityType: v.optional(v.string()),
    entityId: v.optional(v.string()),
    inputHash: v.optional(v.string()),
    outputHash: v.optional(v.string()),
    outputSummary: v.optional(v.string()),
    escalationId: v.optional(v.id("agentEscalations")),
    humanReviewClerkUserId: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_worker_created", ["workerSlug", "createdAt"])
    .index("by_workflow_created", ["workflowKey", "createdAt"])
    .index("by_entity", ["entityType", "entityId"])
    .index("by_outcome_created", ["outcome", "createdAt"]),

  agentCost: defineTable({
    workerSlug: v.string(),
    workflowKey: v.string(),
    entityType: v.optional(v.string()),
    entityId: v.optional(v.string()),
    model: v.optional(v.string()),
    vendor: v.optional(v.string()),
    actionId: v.optional(v.id("agentActions")),
    costCents: v.number(),
    latencyMs: v.optional(v.number()),
    inputUnits: v.optional(v.number()),
    outputUnits: v.optional(v.number()),
    outcome: v.union(
      v.literal("success"),
      v.literal("failed"),
      v.literal("escalated"),
      v.literal("human_review"),
      v.literal("avoided"),
    ),
    createdAt: v.number(),
  })
    .index("by_worker_created", ["workerSlug", "createdAt"])
    .index("by_workflow_created", ["workflowKey", "createdAt"])
    .index("by_entity", ["entityType", "entityId", "createdAt"])
    .index("by_model_vendor", ["vendor", "model", "createdAt"])
    .index("by_outcome_created", ["outcome", "createdAt"])
    .index("by_action", ["actionId"]),

  agentEscalations: defineTable({
    workerSlug: v.string(),
    workflowKey: v.string(),
    entityType: v.string(),
    entityId: v.string(),
    riskClass: v.union(
      v.literal("clinical"),
      v.literal("identity"),
      v.literal("billing"),
      v.literal("coverage"),
      v.literal("legal"),
      v.literal("technical"),
      v.literal("compliance"),
    ),
    urgency: v.union(
      v.literal("routine"),
      v.literal("same_day"),
      v.literal("urgent"),
    ),
    summary: v.string(),
    evidenceJson: v.string(),
    recommendedAction: v.string(),
    status: v.union(
      v.literal("open"),
      v.literal("in_review"),
      v.literal("approved"),
      v.literal("edited"),
      v.literal("rejected"),
      v.literal("escalated"),
      v.literal("closed"),
    ),
    assignedRole: v.string(),
    assignedClerkUserId: v.optional(v.string()),
    resolvedByClerkUserId: v.optional(v.string()),
    resolutionNote: v.optional(v.string()),
    resolvedAt: v.optional(v.number()),
    dueAt: v.optional(v.number()),
    sourceAlertRef: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_status_due", ["status", "dueAt"])
    .index("by_assigned_status", ["assignedClerkUserId", "status"])
    .index("by_entity", ["entityType", "entityId"])
    .index("by_worker_status", ["workerSlug", "status"])
    .index("by_role_status", ["assignedRole", "status", "createdAt"]),

  memoryEpisodic: defineTable({
    entityType: v.string(),
    entityId: v.string(),
    workerSlug: v.string(),
    workflowKey: v.string(),
    eventType: v.string(),
    summary: v.string(),
    sourceRefsJson: v.string(),
    occurredAt: v.number(),
    createdAt: v.number(),
  })
    .index("by_entity_occurred", ["entityType", "entityId", "occurredAt"])
    .index("by_worker_occurred", ["workerSlug", "occurredAt"]),

  memorySemantic: defineTable({
    entityType: v.string(),
    entityId: v.string(),
    factKey: v.string(),
    factValue: v.string(),
    confidence: v.number(),
    source: v.string(),
    verifiedByClerkUserId: v.optional(v.string()),
    verifiedAt: v.optional(v.number()),
    supersedesId: v.optional(v.id("memorySemantic")),
    status: v.union(v.literal("active"), v.literal("retired")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_entity_key", ["entityType", "entityId", "factKey"])
    .index("by_status", ["status", "updatedAt"]),

  memoryProcedural: defineTable({
    workflowKey: v.string(),
    scopeKey: v.string(),
    ruleText: v.string(),
    inputsJson: v.optional(v.string()),
    ownerRole: v.string(),
    version: v.string(),
    effectiveAt: v.number(),
    expiresAt: v.optional(v.number()),
    status: v.union(v.literal("active"), v.literal("retired")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_workflow_scope", ["workflowKey", "scopeKey", "status"])
    .index("by_status", ["status", "effectiveAt"]),
});
