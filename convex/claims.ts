import { ConvexError, v } from "convex/values";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { api } from "./_generated/api";
import { createAgentEscalation } from "./agentEscalationHelpers";
import { build837PTestPayload, validate837PLocal } from "../lib/x12/index";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";

function isStaff(role: AppRole) {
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

async function getAppUser(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

async function audit(
  ctx: MutationCtx,
  actorId: string,
  action: string,
  resourceType: string,
  resourceId: string,
  metadata: Record<string, unknown>,
) {
  await ctx.db.insert("auditEvents", {
    actorId,
    action,
    resourceType,
    resourceId,
    metadata: JSON.stringify(metadata).slice(0, 5000),
    createdAt: Date.now(),
  });
}

async function event(
  ctx: MutationCtx,
  claimId: Id<"claims">,
  actorId: string,
  eventType: string,
  metadata: Record<string, unknown>,
) {
  await ctx.db.insert("claimEvents", {
    claimId,
    actorClerkUserId: actorId,
    eventType,
    metadataJson: JSON.stringify(metadata).slice(0, 5000),
    createdAt: Date.now(),
  });
}

function pad(n: number, len: number) {
  return String(n).padStart(len, "0");
}

function nowYYMMDD() {
  const d = new Date();
  return `${String(d.getFullYear()).slice(-2)}${pad(d.getMonth() + 1, 2)}${pad(d.getDate(), 2)}`;
}

function nowHHMM() {
  const d = new Date();
  return `${pad(d.getHours(), 2)}${pad(d.getMinutes(), 2)}`;
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function addDaysIso(days: number) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function statementPayToken() {
  return `stmt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

function diagnosisAxisRank(axis: "primary" | "secondary" | "tertiary") {
  if (axis === "primary") return 0;
  if (axis === "secondary") return 1;
  return 2;
}

function payerCategoryFromName(name?: string | null) {
  const normalized = (name ?? "").toLowerCase();
  if (!normalized) return "medicaid" as const;
  if (normalized.includes("medicaid") || normalized.includes("mco"))
    return "medicaid" as const;
  if (
    normalized.includes("aetna") ||
    normalized.includes("blue cross") ||
    normalized.includes("bcbs") ||
    normalized.includes("cigna") ||
    normalized.includes("optum") ||
    normalized.includes("united") ||
    normalized.includes("uhc")
  )
    return "commercial" as const;
  return "medicaid" as const;
}

const coverageStatus = v.union(
  v.literal("insured"),
  v.literal("self_pay"),
  v.literal("sliding_scale"),
  v.literal("no_insurance"),
);

const coverageOrder = v.union(v.literal("primary"), v.literal("secondary"));

async function requireStaffActor(
  ctx: QueryCtx | MutationCtx,
  actorClerkUserId: string,
  devRole?: AppRole,
) {
  const actor = await getAppUser(ctx, actorClerkUserId);
  if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
  const effectiveRole = effectiveStaffRole(actor.role as AppRole, devRole);
  if (!isStaff(effectiveRole)) throw new ConvexError("Not authorized.");
  return { actor, effectiveRole };
}

function mock277caFor837(args: {
  accepted: boolean;
  controlNumber: number;
  reason?: string;
}) {
  const el = "*";
  const seg = "~";
  const cn = pad(args.controlNumber, 9);
  const date = nowYYMMDD();
  const time = nowHHMM();
  const segments: string[] = [];
  segments.push(
    `ISA${el}00${el}${"".padEnd(10, " ")}${el}00${el}${"".padEnd(10, " ")}${el}ZZ${el}${"CLEARINGHOUSE".padEnd(15, " ")}${el}ZZ${el}${"TELETHERAPY".padEnd(15, " ")}${el}${date}${el}${time}${el}^${el}00501${el}${cn}${el}0${el}T${el}:${seg}`,
  );
  segments.push(
    `GS${el}HN${el}CLEARINGHOUSE${el}TELETHERAPY${el}20${date}${el}${time}${el}${cn}${el}X${el}005010X214${seg}`,
  );
  segments.push(
    `ST${el}277${el}${pad(args.controlNumber, 4)}${el}005010X214${seg}`,
  );
  segments.push(
    `BHT${el}0010${el}08${el}${cn}${el}20${date}${el}${time}${seg}`,
  );
  segments.push(`TRN${el}1${el}${cn}${el}CLEARINGHOUSE${seg}`);
  segments.push(
    `STC${el}${args.accepted ? "A1" : "R3"}${el}${date}${el}${time}${el}${args.accepted ? "" : (args.reason ?? "Rejected by clearinghouse")}${seg}`,
  );
  segments.push(
    `SE${el}${segments.length + 1}${el}${pad(args.controlNumber, 4)}${seg}`,
  );
  segments.push(`GE${el}1${el}${cn}${seg}`);
  segments.push(`IEA${el}1${el}${cn}${seg}`);
  return segments.join("");
}

export const createDraftChargeFromSession = mutation({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    sessionId: v.id("sessions"),
  },
  handler: async (ctx, args): Promise<{ chargeId: Id<"charges"> }> => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    const effectiveRole = effectiveStaffRole(
      actor.role as AppRole,
      args.devRole,
    );
    if (!isStaff(effectiveRole)) throw new ConvexError("Not authorized.");

    const session = await ctx.db.get(args.sessionId);
    if (!session) throw new ConvexError("Session not found.");
    const appt = await ctx.db.get(session.appointmentId);
    if (!appt) throw new ConvexError("Appointment not found.");

    const existing = await ctx.db
      .query("charges")
      .withIndex("by_session", (q) => q.eq("sessionId", session._id))
      .unique();
    if (existing) return { chargeId: existing._id };

    const selection = await ctx.db
      .query("billingCodeSelections")
      .withIndex("by_session", (q) => q.eq("sessionId", session._id))
      .order("desc")
      .take(1);
    const sel = selection[0];
    const cpt = sel?.cpt ?? "90834";
    const modifiers = sel?.modifier95 ? ["95"] : [];
    const pos = sel?.pos ?? (appt.modality === "telehealth" ? "10" : undefined);
    const activeDiagnoses = await ctx.db
      .query("patientDiagnoses")
      .withIndex("by_patient_active", (q) =>
        q.eq("patientId", appt.patientId).eq("status", "active"),
      )
      .collect();
    const icd10 = Array.from(
      new Set(
        activeDiagnoses
          .sort((a, b) => {
            const axisDiff =
              diagnosisAxisRank(a.axis) - diagnosisAxisRank(b.axis);
            return axisDiff || b.updatedAt - a.updatedAt;
          })
          .map((dx) => dx.icd10Code.trim().toUpperCase())
          .filter(Boolean),
      ),
    );

    const revenueCategory =
      appt.selfPayMode === "sliding_scale"
        ? ("sliding_scale_adjustment" as const)
        : appt.selfPayMode === "self_pay"
          ? ("self_pay" as const)
          : ("insurance" as const);

    const primaryInsuranceRows = await ctx.db
      .query("patientInsurance")
      .withIndex("by_patient", (q) => q.eq("patientId", appt.patientId))
      .filter((q) => q.eq(q.field("coverageOrder"), "primary"))
      .collect();
    primaryInsuranceRows.sort(
      (a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt,
    );
    const primaryInsurance = primaryInsuranceRows[0] ?? null;
    const authorization = appt.authorizationId
      ? await ctx.db.get(appt.authorizationId)
      : null;
    const payerName =
      revenueCategory === "insurance"
        ? (authorization?.payerName ?? "NY Medicaid")
        : undefined;
    const payerCategory =
      revenueCategory === "self_pay" ||
      revenueCategory === "sliding_scale_adjustment" ||
      primaryInsurance?.coverageStatus === "self_pay" ||
      primaryInsurance?.coverageStatus === "sliding_scale" ||
      primaryInsurance?.coverageStatus === "no_insurance"
        ? ("self_pay" as const)
        : payerCategoryFromName(payerName);
    const feeScheduleRate: { rateCents: number } | null = await ctx.runQuery(
      api.feeSchedule.findRateForCharge,
      {
        payerCategory,
        cpt,
        modifiers,
        payerName,
        state: payerCategory === "medicaid" ? "NY" : undefined,
      },
    );

    const now = Date.now();
    const chargeId: Id<"charges"> = await ctx.db.insert("charges", {
      sessionId: session._id,
      appointmentId: appt._id,
      patientId: appt.patientId,
      therapistId: appt.therapistId,
      status: "draft",
      cpt,
      icd10,
      modifiers,
      placeOfService: pos,
      authorizationId: appt.authorizationId,
      authorizationNumber: appt.authorizationNumber,
      expectedReimbursementCents: feeScheduleRate?.rateCents,
      holdCodes: undefined,
      dateOfServiceUtcMs: appt.startsAt,
      revenueCategory,
      slidingScaleDiscountCents: appt.slidingScaleDiscountCents,
      approvedAt: undefined,
      submittedAt: undefined,
      acceptedAt: undefined,
      rejectedAt: undefined,
      paidAt: undefined,
      deniedAt: undefined,
      writtenOffAt: undefined,
      createdByClerkUserId: args.actorClerkUserId,
      approvedByClerkUserId: undefined,
      createdAt: now,
      updatedAt: now,
    });

    await audit(
      ctx,
      args.actorClerkUserId,
      "charge.created",
      "charge",
      String(chargeId),
      {
        sessionId: session._id,
        appointmentId: appt._id,
        cpt,
      },
    );

    return { chargeId };
  },
});

export const createDraftChargeFromAppointment = mutation({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    appointmentId: v.id("appointments"),
  },
  handler: async (ctx, args): Promise<{ chargeId: Id<"charges"> }> => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    const effectiveRole = effectiveStaffRole(
      actor.role as AppRole,
      args.devRole,
    );
    if (!isStaff(effectiveRole)) throw new ConvexError("Not authorized.");

    const appointment = await ctx.db.get(args.appointmentId);
    if (!appointment) throw new ConvexError("Appointment not found.");
    const hasOccurred = appointment.endsAt <= Date.now();
    if (
      appointment.status !== "completed" &&
      (!hasOccurred ||
        appointment.status === "cancelled" ||
        appointment.status === "no_show")
    ) {
      throw new ConvexError(
        "Only completed or past attended visits can be billed.",
      );
    }

    const existingByAppointment = await ctx.db
      .query("charges")
      .withIndex("by_appointment", (q) =>
        q.eq("appointmentId", appointment._id),
      )
      .unique();
    if (existingByAppointment) return { chargeId: existingByAppointment._id };

    const sessions = await ctx.db
      .query("sessions")
      .withIndex("by_appointment", (q) =>
        q.eq("appointmentId", appointment._id),
      )
      .collect();
    sessions.sort(
      (a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt,
    );

    let session = sessions.find((row) => row.status === "completed") ?? null;
    if (!session) {
      const now = Date.now();
      const sessionId = await ctx.db.insert("sessions", {
        appointmentId: appointment._id,
        patientId: appointment.patientId,
        therapistId: appointment.therapistId,
        status: "completed",
        consentVersion: "billing-backfill",
        startedAt: appointment.startsAt,
        endedAt: appointment.endsAt,
        callMode: appointment.modality === "telehealth" ? "video" : undefined,
        createdAt: now,
        updatedAt: now,
      });
      session = (await ctx.db.get(sessionId)) ?? null;
      await audit(
        ctx,
        args.actorClerkUserId,
        "session.billing_backfill_created",
        "session",
        String(sessionId),
        { appointmentId: String(appointment._id) },
      );
    }

    if (appointment.status !== "completed") {
      await ctx.db.patch(appointment._id, {
        status: "completed",
        updatedAt: Date.now(),
      });
    }

    if (!session) throw new ConvexError("Session could not be prepared.");

    return await ctx.runMutation(api.claims.createDraftChargeFromSession, {
      actorClerkUserId: args.actorClerkUserId,
      devRole: args.devRole,
      sessionId: session._id,
    });
  },
});

export const approveCharge = mutation({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    chargeId: v.id("charges"),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    const effectiveRole = effectiveStaffRole(
      actor.role as AppRole,
      args.devRole,
    );
    if (!isStaff(effectiveRole)) throw new ConvexError("Not authorized.");

    const charge = await ctx.db.get(args.chargeId);
    if (!charge) throw new ConvexError("Charge not found.");
    if (charge.status !== "draft") return;

    const now = Date.now();
    await ctx.db.patch(charge._id, {
      status: "approved",
      approvedAt: now,
      approvedByClerkUserId: args.actorClerkUserId,
      updatedAt: now,
    });
    await audit(
      ctx,
      args.actorClerkUserId,
      "charge.approved",
      "charge",
      String(charge._id),
      {},
    );
  },
});

export const bulkApproveCharges = mutation({
  args: {
    actorClerkUserId: v.string(),
    chargeIds: v.array(v.id("charges")),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const now = Date.now();
    let approved = 0;
    let skipped = 0;
    for (const chargeId of Array.from(new Set(args.chargeIds))) {
      const charge = await ctx.db.get(chargeId);
      if (
        !charge ||
        charge.status !== "draft" ||
        (charge.holdCodes ?? []).length
      ) {
        skipped += 1;
        continue;
      }
      await ctx.db.patch(charge._id, {
        status: "approved",
        approvedAt: now,
        approvedByClerkUserId: args.actorClerkUserId,
        updatedAt: now,
      });
      approved += 1;
    }
    await audit(
      ctx,
      args.actorClerkUserId,
      "charge.bulk_approved",
      "charge",
      "bulk",
      { approved, skipped, chargeIds: args.chargeIds.map(String) },
    );
    return { approved, skipped };
  },
});

export const listBillableVisitsForStaff = query({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];
    const effectiveRole = effectiveStaffRole(
      actor.role as AppRole,
      args.devRole,
    );
    if (!isStaff(effectiveRole)) throw new ConvexError("Not authorized.");

    const limit = Math.max(1, Math.min(300, Math.floor(args.limit ?? 150)));
    const completed = await ctx.db
      .query("appointments")
      .withIndex("by_status", (q) => q.eq("status", "completed"))
      .take(limit);
    completed.sort((a, b) => b.startsAt - a.startsAt);

    return await Promise.all(
      completed
        .filter(
          (appointment) =>
            (appointment.modality ?? "telehealth") === "telehealth",
        )
        .map(async (appointment) => {
          const [patient, therapist, chargeRows, sessionRows, insuranceRows] =
            await Promise.all([
              ctx.db.get(appointment.patientId),
              ctx.db.get(appointment.therapistId),
              ctx.db
                .query("charges")
                .withIndex("by_appointment", (q) =>
                  q.eq("appointmentId", appointment._id),
                )
                .collect(),
              ctx.db
                .query("sessions")
                .withIndex("by_appointment", (q) =>
                  q.eq("appointmentId", appointment._id),
                )
                .collect(),
              ctx.db
                .query("patientInsurance")
                .withIndex("by_patient", (q) =>
                  q.eq("patientId", appointment.patientId),
                )
                .collect(),
            ]);
          chargeRows.sort(
            (a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt,
          );
          sessionRows.sort(
            (a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt,
          );
          insuranceRows.sort(
            (a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt,
          );

          const charge = chargeRows[0] ?? null;
          const session = sessionRows[0] ?? null;
          const primaryInsurance =
            insuranceRows.find((row) => row.coverageOrder === "primary") ??
            insuranceRows[0] ??
            null;
          const claimRows = charge
            ? await ctx.db
                .query("claims")
                .withIndex("by_created_at", (q) => q.gte("createdAt", 0))
                .order("desc")
                .take(100)
            : [];
          const claim =
            chargeRows.length > 0
              ? (claimRows.find((row) =>
                  row.chargeIds.some((chargeId) =>
                    chargeRows.some((candidate) => candidate._id === chargeId),
                  ),
                ) ?? null)
              : null;

          const paymentType =
            appointment.selfPayMode === "sliding_scale" ||
            charge?.revenueCategory === "sliding_scale_adjustment" ||
            primaryInsurance?.coverageStatus === "sliding_scale"
              ? "sliding_scale"
              : appointment.selfPayMode === "self_pay" ||
                  charge?.revenueCategory === "self_pay" ||
                  primaryInsurance?.coverageStatus === "self_pay" ||
                  primaryInsurance?.coverageStatus === "no_insurance"
                ? "self_pay"
                : "insurance";
          const billingState = !charge
            ? "not_charged"
            : claim
              ? "claim_created"
              : charge.status;
          const payerName =
            paymentType === "insurance"
              ? (claim?.payerName ??
                (charge?.authorizationNumber
                  ? "Medicaid / authorized payer"
                  : "NY Medicaid"))
              : paymentType === "sliding_scale"
                ? "Sliding scale"
                : "Self pay";
          const payerCategory =
            paymentType === "insurance"
              ? payerCategoryFromName(payerName)
              : ("self_pay" as const);

          return {
            appointmentId: appointment._id,
            sessionId: session?._id ?? null,
            chargeId: charge?._id ?? null,
            claimId: claim?._id ?? null,
            billingState,
            paymentType,
            payerName,
            payerCategory,
            patientId: appointment.patientId,
            patientDisplayName: patient?.displayName ?? "Unknown patient",
            therapistId: appointment.therapistId,
            therapistDisplayName: therapist?.displayName ?? "Unknown therapist",
            visitType: appointment.visitType,
            modality: appointment.modality ?? "telehealth",
            startsAt: appointment.startsAt,
            endsAt: appointment.endsAt,
            durationMinutes:
              appointment.durationMinutes ??
              Math.max(
                0,
                Math.round((appointment.endsAt - appointment.startsAt) / 60000),
              ),
            cpt: charge?.cpt ?? null,
            icd10: charge?.icd10 ?? [],
            modifiers: charge?.modifiers ?? [],
            placeOfService: charge?.placeOfService ?? null,
            expectedReimbursementCents:
              charge?.expectedReimbursementCents ??
              appointment.selfPayStandardFeeCents ??
              null,
            patientOwesCents:
              charge?.patientOwesCents ?? appointment.copayCents ?? null,
            patientPaidCents: charge?.patientPaidCents ?? null,
            authorizationNumber:
              charge?.authorizationNumber ??
              appointment.authorizationNumber ??
              null,
            insuranceCoverageStatus: primaryInsurance?.coverageStatus ?? null,
            claimStatus: claim?.status ?? null,
          };
        }),
    );
  },
});

export const listDraftChargesForStaff = query({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];
    const effectiveRole = effectiveStaffRole(
      actor.role as AppRole,
      args.devRole,
    );
    if (!isStaff(effectiveRole)) throw new ConvexError("Not authorized.");

    const limit = Math.max(1, Math.min(200, Math.floor(args.limit ?? 100)));
    const rows = await ctx.db
      .query("charges")
      .withIndex("by_status", (q) =>
        q.eq("status", "draft").gte("updatedAt", 0),
      )
      .order("desc")
      .take(limit);
    const readyRows = rows.filter((row) => (row.holdCodes ?? []).length === 0);

    return await Promise.all(
      readyRows.map(async (charge) => {
        const [appointment, patient, therapist] = await Promise.all([
          ctx.db.get(charge.appointmentId),
          ctx.db.get(charge.patientId),
          ctx.db.get(charge.therapistId),
        ]);
        const ageDays = Math.max(
          0,
          Math.floor((Date.now() - charge.createdAt) / (24 * 60 * 60 * 1000)),
        );

        return {
          ...charge,
          ageDays,
          patientDisplayName: patient?.displayName ?? "Unknown patient",
          therapistDisplayName: therapist?.displayName ?? "Unknown therapist",
          visitType: appointment?.visitType ?? null,
          modality: appointment?.modality ?? null,
          startsAt: appointment?.startsAt ?? charge.dateOfServiceUtcMs,
          endsAt: appointment?.endsAt ?? null,
        };
      }),
    );
  },
});

export const listHeldChargesForStaff = query({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];
    const effectiveRole = effectiveStaffRole(
      actor.role as AppRole,
      args.devRole,
    );
    if (!isStaff(effectiveRole)) throw new ConvexError("Not authorized.");

    const limit = Math.max(1, Math.min(200, Math.floor(args.limit ?? 100)));
    const rows = await ctx.db
      .query("charges")
      .withIndex("by_status", (q) =>
        q.eq("status", "draft").gte("updatedAt", 0),
      )
      .order("desc")
      .take(limit);
    const heldRows = rows.filter((row) => (row.holdCodes ?? []).length > 0);

    return await Promise.all(
      heldRows.map(async (charge) => {
        const [appointment, patient, therapist] = await Promise.all([
          ctx.db.get(charge.appointmentId),
          ctx.db.get(charge.patientId),
          ctx.db.get(charge.therapistId),
        ]);
        const ageDays = Math.max(
          0,
          Math.floor((Date.now() - charge.createdAt) / (24 * 60 * 60 * 1000)),
        );

        return {
          ...charge,
          ageDays,
          patientDisplayName: patient?.displayName ?? "Unknown patient",
          therapistDisplayName: therapist?.displayName ?? "Unknown therapist",
          visitType: appointment?.visitType ?? null,
          modality: appointment?.modality ?? null,
          startsAt: appointment?.startsAt ?? charge.dateOfServiceUtcMs,
          endsAt: appointment?.endsAt ?? null,
        };
      }),
    );
  },
});

export const editDraftCharge = mutation({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    chargeId: v.id("charges"),
    cpt: v.optional(v.string()),
    modifiers: v.optional(v.array(v.string())),
    placeOfService: v.optional(v.string()),
    icd10: v.optional(v.array(v.string())),
    expectedReimbursementCents: v.optional(v.number()),
    patientOwesCents: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireStaffActor(ctx, args.actorClerkUserId, args.devRole);

    const charge = await ctx.db.get(args.chargeId);
    if (!charge) throw new ConvexError("Charge not found.");
    if (charge.status !== "draft" && charge.status !== "approved")
      throw new ConvexError("Only draft or approved charges can be edited.");

    const patch: Partial<{
      cpt: string;
      modifiers: string[];
      placeOfService: string | undefined;
      icd10: string[];
      expectedReimbursementCents: number | undefined;
      patientOwesCents: number | undefined;
      updatedAt: number;
    }> = { updatedAt: Date.now() };

    if (args.cpt !== undefined) {
      const cpt = args.cpt.trim().slice(0, 20);
      if (!cpt) throw new ConvexError("CPT is required.");
      patch.cpt = cpt;
    }
    if (args.modifiers !== undefined) {
      patch.modifiers = args.modifiers
        .map((m) => m.trim().toUpperCase().slice(0, 8))
        .filter(Boolean)
        .slice(0, 8);
    }
    if (args.placeOfService !== undefined) {
      const pos = args.placeOfService.trim().slice(0, 8);
      patch.placeOfService = pos || undefined;
    }
    if (args.icd10 !== undefined) {
      patch.icd10 = args.icd10
        .map((code) => code.trim().toUpperCase().slice(0, 16))
        .filter(Boolean)
        .slice(0, 12);
    }
    if (args.expectedReimbursementCents !== undefined) {
      const cents = Math.round(args.expectedReimbursementCents);
      patch.expectedReimbursementCents = Number.isFinite(cents)
        ? Math.max(0, cents)
        : undefined;
    }
    if (args.patientOwesCents !== undefined) {
      const cents = Math.round(args.patientOwesCents);
      patch.patientOwesCents = Number.isFinite(cents)
        ? Math.max(0, cents)
        : undefined;
    }

    await ctx.db.patch(charge._id, patch);
    await audit(
      ctx,
      args.actorClerkUserId,
      "charge.edited",
      "charge",
      String(charge._id),
      {
        fields: Object.keys(patch).filter((key) => key !== "updatedAt"),
      },
    );

    return { chargeId: charge._id };
  },
});

export const setChargeHold = mutation({
  args: {
    actorClerkUserId: v.string(),
    chargeId: v.id("charges"),
    holdCodes: v.array(
      v.union(
        v.literal("pending_auth"),
        v.literal("pending_docs"),
        v.literal("pending_eligibility"),
        v.literal("manual"),
      ),
    ),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const charge = await ctx.db.get(args.chargeId);
    if (!charge) throw new ConvexError("Charge not found.");
    if (charge.status !== "draft")
      throw new ConvexError("Only draft charges can be held or released.");

    const holdCodes = Array.from(new Set(args.holdCodes));
    await ctx.db.patch(charge._id, {
      holdCodes: holdCodes.length ? holdCodes : undefined,
      updatedAt: Date.now(),
    });
    await audit(
      ctx,
      args.actorClerkUserId,
      holdCodes.length ? "charge.held" : "charge.released",
      "charge",
      String(charge._id),
      { holdCodes },
    );

    return { chargeId: charge._id, holdCodes };
  },
});

export const bulkSetChargeHold = mutation({
  args: {
    actorClerkUserId: v.string(),
    chargeIds: v.array(v.id("charges")),
    holdCodes: v.array(
      v.union(
        v.literal("pending_auth"),
        v.literal("pending_docs"),
        v.literal("pending_eligibility"),
        v.literal("manual"),
      ),
    ),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const holdCodes = Array.from(new Set(args.holdCodes));
    let updated = 0;
    let skipped = 0;
    const now = Date.now();
    for (const chargeId of Array.from(new Set(args.chargeIds))) {
      const charge = await ctx.db.get(chargeId);
      if (!charge || charge.status !== "draft") {
        skipped += 1;
        continue;
      }
      await ctx.db.patch(charge._id, {
        holdCodes: holdCodes.length ? holdCodes : undefined,
        updatedAt: now,
      });
      updated += 1;
    }
    await audit(
      ctx,
      args.actorClerkUserId,
      holdCodes.length ? "charge.bulk_held" : "charge.bulk_released",
      "charge",
      "bulk",
      { updated, skipped, holdCodes, chargeIds: args.chargeIds.map(String) },
    );
    return { updated, skipped, holdCodes };
  },
});

export const seedDraftChargesFromCompletedSessions = mutation({
  args: {
    actorClerkUserId: v.string(),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (actor.role !== "supervisor" && actor.role !== "admin") {
      throw new ConvexError("Not authorized.");
    }

    const limit = Math.max(1, Math.min(500, Math.floor(args.limit ?? 100)));
    const completedAppointments = await ctx.db
      .query("appointments")
      .withIndex("by_status", (q) => q.eq("status", "completed"))
      .take(limit);

    let created = 0;
    let skipped = 0;
    const errors: Array<{
      appointmentId: string;
      reason: string;
    }> = [];

    for (const appointment of completedAppointments) {
      try {
        const existingByAppointment = await ctx.db
          .query("charges")
          .withIndex("by_appointment", (q) =>
            q.eq("appointmentId", appointment._id),
          )
          .unique();
        if (existingByAppointment) {
          skipped += 1;
          continue;
        }

        const sessions = await ctx.db
          .query("sessions")
          .withIndex("by_appointment", (q) =>
            q.eq("appointmentId", appointment._id),
          )
          .collect();
        sessions.sort(
          (a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt,
        );
        const session = sessions.find((s) => s.status === "completed");
        if (!session) {
          skipped += 1;
          errors.push({
            appointmentId: String(appointment._id),
            reason: "No completed session found.",
          });
          continue;
        }

        const existingBySession = await ctx.db
          .query("charges")
          .withIndex("by_session", (q) => q.eq("sessionId", session._id))
          .unique();
        if (existingBySession) {
          skipped += 1;
          continue;
        }

        const selection = await ctx.db
          .query("billingCodeSelections")
          .withIndex("by_session", (q) => q.eq("sessionId", session._id))
          .order("desc")
          .take(1);
        if (!selection[0]) {
          skipped += 1;
          errors.push({
            appointmentId: String(appointment._id),
            reason: "No billing code selection found.",
          });
          continue;
        }

        await ctx.runMutation(api.claims.createDraftChargeFromSession, {
          actorClerkUserId: args.actorClerkUserId,
          sessionId: session._id,
        });
        created += 1;
      } catch (error) {
        skipped += 1;
        errors.push({
          appointmentId: String(appointment._id),
          reason: error instanceof Error ? error.message : "Unknown error.",
        });
      }
    }

    return {
      scanned: completedAppointments.length,
      created,
      skipped,
      errors,
    };
  },
});

export const listClaimsForStaff = query({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    status: v.optional(
      v.union(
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
    ),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];
    const effectiveRole = effectiveStaffRole(
      actor.role as AppRole,
      args.devRole,
    );
    if (!isStaff(effectiveRole)) throw new ConvexError("Not authorized.");

    const status = args.status ?? null;
    const rows = status
      ? await ctx.db
          .query("claims")
          .withIndex("by_status", (q) =>
            q.eq("status", status).gte("updatedAt", 0),
          )
          .order("desc")
          .take(100)
      : await ctx.db
          .query("claims")
          .withIndex("by_created_at", (q) => q.gte("createdAt", 0))
          .order("desc")
          .take(100);

    return await Promise.all(
      rows.map(async (claim) => {
        const charges = (
          await Promise.all(
            claim.chargeIds.map(async (chargeId) => await ctx.db.get(chargeId)),
          )
        ).filter(
          (charge): charge is NonNullable<typeof charge> => charge !== null,
        );
        const firstCharge = charges[0] ?? null;
        const [appointment, patient, therapist] = firstCharge
          ? await Promise.all([
              ctx.db.get(firstCharge.appointmentId),
              ctx.db.get(firstCharge.patientId),
              ctx.db.get(firstCharge.therapistId),
            ])
          : [null, null, null];
        const postingsNested = await Promise.all(
          charges.map(
            async (charge) =>
              await ctx.db
                .query("chargePaymentPostings")
                .withIndex("by_charge", (q) => q.eq("chargeId", charge._id))
                .collect(),
          ),
        );
        const expectedCents = charges.reduce(
          (sum, charge) => sum + (charge.expectedReimbursementCents ?? 0),
          0,
        );
        const paidCents = postingsNested
          .flat()
          .reduce((sum, posting) => sum + (posting.paidCents ?? 0), 0);
        const earliestDosUtcMs = charges.length
          ? Math.min(...charges.map((charge) => charge.dateOfServiceUtcMs))
          : (claim.earliestDosUtcMs ?? null);
        const latestDosUtcMs = charges.length
          ? Math.max(...charges.map((charge) => charge.dateOfServiceUtcMs))
          : null;

        return {
          ...claim,
          patientId: patient?._id ?? firstCharge?.patientId ?? null,
          patientDisplayName: patient?.displayName ?? "Unknown patient",
          therapistId: therapist?._id ?? firstCharge?.therapistId ?? null,
          therapistDisplayName: therapist?.displayName ?? "Unknown provider",
          visitType: appointment?.visitType ?? null,
          modality: appointment?.modality ?? null,
          earliestDosUtcMs,
          latestDosUtcMs,
          cpts: Array.from(new Set(charges.map((charge) => charge.cpt))),
          modifiers: Array.from(
            new Set(charges.flatMap((charge) => charge.modifiers ?? [])),
          ),
          placeOfService: firstCharge?.placeOfService ?? null,
          icd10: Array.from(
            new Set(charges.flatMap((charge) => charge.icd10 ?? [])),
          ),
          expectedCents,
          paidCents,
          outstandingCents: Math.max(0, expectedCents - paidCents),
          chargeStatuses: Array.from(
            new Set(charges.map((charge) => charge.status)),
          ),
        };
      }),
    );
  },
});

export const getClaimDetailForStaff = query({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    claimId: v.id("claims"),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return null;
    const effectiveRole = effectiveStaffRole(
      actor.role as AppRole,
      args.devRole,
    );
    if (!isStaff(effectiveRole)) throw new ConvexError("Not authorized.");

    const claim = await ctx.db.get(args.claimId);
    if (!claim) return null;

    const charges = await Promise.all(
      claim.chargeIds.map(async (chargeId) => {
        const charge = await ctx.db.get(chargeId);
        if (!charge) return null;
        const [appointment, patient, therapist] = await Promise.all([
          ctx.db.get(charge.appointmentId),
          ctx.db.get(charge.patientId),
          ctx.db.get(charge.therapistId),
        ]);
        return {
          ...charge,
          patientDisplayName: patient?.displayName ?? "Unknown patient",
          therapistDisplayName: therapist?.displayName ?? "Unknown therapist",
          visitType: appointment?.visitType ?? null,
          modality: appointment?.modality ?? null,
          startsAt: appointment?.startsAt ?? charge.dateOfServiceUtcMs,
          endsAt: appointment?.endsAt ?? null,
        };
      }),
    );

    const events = await ctx.db
      .query("claimEvents")
      .withIndex("by_claim", (q) => q.eq("claimId", claim._id))
      .order("desc")
      .take(100);
    const appeal = await ctx.db
      .query("appeals")
      .withIndex("by_claim", (q) => q.eq("claimId", claim._id))
      .unique();
    const paymentPostings = (
      await Promise.all(
        claim.chargeIds.map(async (chargeId) => {
          const [charge, postings] = await Promise.all([
            ctx.db.get(chargeId),
            ctx.db
              .query("chargePaymentPostings")
              .withIndex("by_charge", (q) => q.eq("chargeId", chargeId))
              .order("desc")
              .take(50),
          ]);
          return postings.map((posting) => ({
            ...posting,
            cpt: charge?.cpt ?? null,
            chargeStatus: charge?.status ?? null,
            dateOfServiceUtcMs: charge?.dateOfServiceUtcMs ?? null,
          }));
        }),
      )
    )
      .flat()
      .sort((a, b) => b.postedAt - a.postedAt)
      .slice(0, 100);
    const firstCharge = charges.find(
      (charge): charge is NonNullable<typeof charge> => charge !== null,
    );
    const [patient, therapist, appointment, session] = firstCharge
      ? await Promise.all([
          ctx.db.get(firstCharge.patientId),
          ctx.db.get(firstCharge.therapistId),
          ctx.db.get(firstCharge.appointmentId),
          ctx.db.get(firstCharge.sessionId),
        ])
      : [null, null, null, null];
    const [insuranceRows, eligibilityRows, authorization] = firstCharge
      ? await Promise.all([
          ctx.db
            .query("patientInsurance")
            .withIndex("by_patient", (q) =>
              q.eq("patientId", firstCharge.patientId),
            )
            .collect(),
          ctx.db
            .query("eligibilityChecks")
            .withIndex("by_patient", (q) =>
              q.eq("patientId", firstCharge.patientId),
            )
            .order("desc")
            .take(5),
          firstCharge.authorizationId
            ? ctx.db.get(firstCharge.authorizationId)
            : Promise.resolve(null),
        ])
      : [[], [], null];
    insuranceRows.sort((a, b) => {
      const orderA = a.coverageOrder === "primary" ? 0 : 1;
      const orderB = b.coverageOrder === "primary" ? 0 : 1;
      return orderA - orderB || b.updatedAt - a.updatedAt;
    });

    return {
      claim,
      charges: charges.filter((charge) => charge !== null),
      events,
      appeal: appeal ?? null,
      paymentPostings,
      context: {
        patient: patient
          ? {
              _id: patient._id,
              displayName: patient.displayName,
              status: patient.status,
              dateOfBirth: patient.dateOfBirth ?? null,
              email: patient.email ?? null,
              phone: patient.phone ?? null,
              encryptedDateOfBirth: patient.encryptedDateOfBirth ?? null,
              encryptedEmail: patient.encryptedEmail ?? null,
              encryptedPhone: patient.encryptedPhone ?? null,
              encryptedAddressLine1: patient.encryptedAddressLine1 ?? null,
              encryptedAddressLine2: patient.encryptedAddressLine2 ?? null,
              encryptedCity: patient.encryptedCity ?? null,
              encryptedStateOfResidence:
                patient.encryptedStateOfResidence ?? null,
              encryptedPostalCode: patient.encryptedPostalCode ?? null,
              isMinor: patient.isMinor ?? null,
              financialDecisionAuthority:
                patient.financialDecisionAuthority ?? null,
              registrationCompletedAt: patient.registrationCompletedAt ?? null,
            }
          : null,
        therapist: therapist
          ? {
              _id: therapist._id,
              displayName: therapist.displayName,
              credentials: therapist.credentials ?? null,
              licenseType: therapist.licenseType ?? null,
              licenseNumber: therapist.licenseNumber ?? null,
              npiNumber: therapist.npiNumber ?? null,
              taxonomyCode: therapist.taxonomyCode ?? null,
            }
          : null,
        appointment: appointment
          ? {
              _id: appointment._id,
              status: appointment.status,
              startsAt: appointment.startsAt,
              endsAt: appointment.endsAt,
              durationMinutes: appointment.durationMinutes ?? null,
              modality: appointment.modality ?? null,
              visitType: appointment.visitType,
              eligibilityCheckId: appointment.eligibilityCheckId ?? null,
              authorizationNumber: appointment.authorizationNumber ?? null,
              copayCents: appointment.copayCents ?? null,
              selfPayMode: appointment.selfPayMode ?? null,
              selfPayStandardFeeCents:
                appointment.selfPayStandardFeeCents ?? null,
              slidingScaleDiscountCents:
                appointment.slidingScaleDiscountCents ?? null,
            }
          : null,
        session: session
          ? {
              _id: session._id,
              status: session.status,
              startedAt: session.startedAt ?? null,
              endedAt: session.endedAt ?? null,
              callMode: session.callMode ?? null,
              patientJoinedAt: session.patientJoinedAt ?? null,
              therapistJoinedAt: session.therapistJoinedAt ?? null,
              patientConsentedAt: session.patientConsentedAt ?? null,
              therapistConsentedAt: session.therapistConsentedAt ?? null,
              transcriptionEnabled: session.transcriptionEnabled ?? null,
              recordingActive: session.recordingActive ?? null,
            }
          : null,
        insurance: insuranceRows.map((row) => ({
          _id: row._id,
          coverageStatus: row.coverageStatus,
          coverageOrder: row.coverageOrder,
          eligibilityMockScenario: row.eligibilityMockScenario ?? null,
          confirmedAt: row.confirmedAt ?? null,
          updatedAt: row.updatedAt,
          hasMemberId: Boolean(row.encryptedMemberId),
          hasGroupNumber: Boolean(row.encryptedGroupNumber),
          hasPlanName: Boolean(row.encryptedPlanName),
          hasPayer: Boolean(row.encryptedPayer),
          ocrTextPreview: row.ocrTextPreview ?? null,
        })),
        eligibilityChecks: eligibilityRows.map((row) => ({
          _id: row._id,
          status: row.status,
          reasonCode: row.reasonCode ?? null,
          reasonText: row.reasonText ?? null,
          copayCents: row.copayCents ?? null,
          coverageEndDateIso: row.coverageEndDateIso ?? null,
          medicaidRedeterminationDateIso:
            row.medicaidRedeterminationDateIso ?? null,
          expiresAt: row.expiresAt,
          checkedAt: row.checkedAt,
          clearinghouse: row.clearinghouse,
        })),
        authorization: authorization
          ? {
              _id: authorization._id,
              payerName: authorization.payerName,
              status: authorization.status,
              serviceTypes: authorization.serviceTypes,
              authorizedUnits:
                authorization.status === "partial_approved" &&
                typeof authorization.partialApprovedUnits === "number"
                  ? authorization.partialApprovedUnits
                  : authorization.authorizedUnits,
              startDateIso: authorization.startDateIso,
              endDateIso: authorization.endDateIso,
              authorizationNumber: authorization.authorizationNumber ?? null,
              denialReason: authorization.denialReason ?? null,
            }
          : null,
      },
    };
  },
});

export const setClaimPayerResponse = mutation({
  args: {
    actorClerkUserId: v.string(),
    claimId: v.id("claims"),
    status: v.union(
      v.literal("accepted_by_payer"),
      v.literal("rejected_by_payer"),
      v.literal("paid"),
      v.literal("denied"),
    ),
    reasonText: v.optional(v.string()),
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
    denialCodesJson: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const claim = await ctx.db.get(args.claimId);
    if (!claim) throw new ConvexError("Claim not found.");
    if (claim.status === "voided")
      throw new ConvexError("Voided claims cannot receive payer responses.");

    const now = Date.now();
    const patch: Partial<{
      status: typeof args.status;
      acceptedAt: number;
      rejectedAt: number;
      denialCategory: typeof args.denialCategory;
      denialCodesJson: string;
      denialReasonText: string;
      denialReceivedAt: number;
      escalationId: Id<"agentEscalations">;
      rejectionReason: string;
      updatedAt: number;
    }> = {
      status: args.status,
      updatedAt: now,
    };

    if (args.status === "accepted_by_payer") patch.acceptedAt = now;
    if (args.status === "rejected_by_payer") {
      patch.rejectedAt = now;
      patch.rejectionReason = args.reasonText?.trim().slice(0, 500);
    }
    if (args.status === "denied") {
      patch.denialReceivedAt = now;
      patch.denialCategory = args.denialCategory ?? "other";
      patch.denialReasonText =
        args.reasonText?.trim().slice(0, 1000) || "Denied by payer.";
      patch.denialCodesJson = args.denialCodesJson?.trim().slice(0, 5000);
    }

    if (args.status === "denied" && !claim.escalationId) {
      patch.escalationId = await createAgentEscalation(ctx, {
        workerSlug: "dina",
        workflowKey: "denial.human_narrative",
        entityType: "claim",
        entityId: String(claim._id),
        riskClass: "billing",
        urgency: "routine",
        summary: "Denied claim needs human appeal narrative review",
        evidenceJson: JSON.stringify({
          claimId: String(claim._id),
          chargeIds: claim.chargeIds.map(String),
          payerName: claim.payerName ?? null,
          denialCategory: args.denialCategory ?? "other",
          denialReasonText:
            args.reasonText?.trim().slice(0, 1000) || "Denied by payer.",
          denialCodesJson: args.denialCodesJson?.trim().slice(0, 5000) ?? null,
        }),
        recommendedAction:
          "Review the denial reason and draft/approve the appeal narrative before resubmission.",
        assignedRole: "admin",
        dueAt: now + 7 * 24 * 60 * 60 * 1000,
        sourceAlertRef: `claims:${String(claim._id)}`,
        createdAt: now,
      });
    }

    await ctx.db.patch(claim._id, patch);
    for (const chargeId of claim.chargeIds) {
      const charge = await ctx.db.get(chargeId);
      if (!charge) continue;
      await ctx.db.patch(chargeId, {
        status:
          args.status === "paid"
            ? "paid"
            : args.status === "denied"
              ? "denied"
              : args.status === "rejected_by_payer"
                ? "rejected"
                : charge.status,
        acceptedAt:
          args.status === "accepted_by_payer" ? now : charge.acceptedAt,
        paidAt: args.status === "paid" ? now : charge.paidAt,
        deniedAt: args.status === "denied" ? now : charge.deniedAt,
        rejectedAt:
          args.status === "rejected_by_payer" ? now : charge.rejectedAt,
        updatedAt: now,
      });
    }

    await event(ctx, claim._id, args.actorClerkUserId, "payer_response", {
      status: args.status,
      reasonText: args.reasonText ?? null,
    });
    await audit(
      ctx,
      args.actorClerkUserId,
      "claim.payer_response",
      "claim",
      String(claim._id),
      { status: args.status },
    );

    return { claimId: claim._id, status: args.status };
  },
});

export const postManualPayment = mutation({
  args: {
    actorClerkUserId: v.string(),
    batchId: v.optional(v.id("paymentPostingBatches")),
    claimId: v.id("claims"),
    chargeId: v.id("charges"),
    paidCents: v.number(),
    contractualAdjustmentCents: v.optional(v.number()),
    patientResponsibilityCents: v.optional(v.number()),
    writeOffCents: v.optional(v.number()),
    denialCodesJson: v.optional(v.string()),
    denialReasonText: v.optional(v.string()),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const claim = await ctx.db.get(args.claimId);
    if (!claim) throw new ConvexError("Claim not found.");
    if (claim.status === "voided")
      throw new ConvexError("Cannot post payment to a voided claim.");
    if (!claim.chargeIds.some((id) => id === args.chargeId))
      throw new ConvexError("Charge does not belong to this claim.");

    const charge = await ctx.db.get(args.chargeId);
    if (!charge) throw new ConvexError("Charge not found.");
    const batch = args.batchId ? await ctx.db.get(args.batchId) : null;
    if (args.batchId && !batch) throw new ConvexError("Batch not found.");
    if (batch && batch.status !== "open")
      throw new ConvexError("Only open batches can receive postings.");

    const paidCents = Math.max(0, Math.round(args.paidCents));
    const contractualAdjustmentCents =
      args.contractualAdjustmentCents === undefined
        ? undefined
        : Math.max(0, Math.round(args.contractualAdjustmentCents));
    const patientResponsibilityCents =
      args.patientResponsibilityCents === undefined
        ? undefined
        : Math.max(0, Math.round(args.patientResponsibilityCents));
    const writeOffCents =
      args.writeOffCents === undefined
        ? undefined
        : Math.max(0, Math.round(args.writeOffCents));
    const denialCodesJson = args.denialCodesJson?.trim().slice(0, 5000);
    const denialReasonText = args.denialReasonText?.trim().slice(0, 1000);
    const note = args.note?.trim().slice(0, 1000);
    const isDenied =
      Boolean(denialCodesJson || denialReasonText) && paidCents === 0;
    const now = Date.now();

    const postingId = await ctx.db.insert("chargePaymentPostings", {
      batchId: batch?._id,
      chargeId: charge._id,
      eraServiceLineId: undefined,
      postedByClerkUserId: args.actorClerkUserId,
      source: "manual",
      paidCents,
      adjustmentCents: contractualAdjustmentCents,
      patientResponsibilityCents,
      writeOffCents,
      denialCodesJson,
      note,
      postedAt: now,
    });
    if (batch) {
      const postedTotalCents = batch.postedTotalCents + paidCents;
      const differenceCents = batch.totalReceivedCents - postedTotalCents;
      await ctx.db.patch(batch._id, {
        postedTotalCents,
        differenceCents,
        status: differenceCents === 0 ? "balanced" : "open",
        updatedAt: now,
      });
    }

    await ctx.db.patch(charge._id, {
      status: isDenied ? "denied" : paidCents > 0 ? "paid" : charge.status,
      paidAt: paidCents > 0 ? now : charge.paidAt,
      deniedAt: isDenied ? now : charge.deniedAt,
      patientOwesCents:
        patientResponsibilityCents !== undefined
          ? patientResponsibilityCents
          : charge.patientOwesCents,
      patientWriteOffCents:
        writeOffCents !== undefined
          ? writeOffCents
          : charge.patientWriteOffCents,
      writtenOffAt:
        writeOffCents && writeOffCents > 0 ? now : charge.writtenOffAt,
      updatedAt: now,
    });

    const claimPatch: Partial<{
      status: "denied" | "paid" | "accepted_by_payer";
      denialCodesJson: string;
      denialReasonText: string;
      denialReceivedAt: number;
      escalationId: Id<"agentEscalations">;
      updatedAt: number;
    }> = {
      status: isDenied
        ? "denied"
        : paidCents > 0
          ? "paid"
          : "accepted_by_payer",
      denialCodesJson: denialCodesJson ?? claim.denialCodesJson,
      denialReasonText: isDenied
        ? (denialReasonText ?? "Denied during manual payment posting.")
        : claim.denialReasonText,
      denialReceivedAt: isDenied ? now : claim.denialReceivedAt,
      updatedAt: now,
    };

    if (isDenied && !claim.escalationId) {
      claimPatch.escalationId = await createAgentEscalation(ctx, {
        workerSlug: "dina",
        workflowKey: "denial.human_narrative",
        entityType: "claim",
        entityId: String(claim._id),
        riskClass: "billing",
        urgency: "routine",
        summary: "Denied claim needs human appeal narrative review",
        evidenceJson: JSON.stringify({
          claimId: String(claim._id),
          chargeId: String(charge._id),
          payerName: claim.payerName ?? null,
          denialReasonText:
            denialReasonText ?? "Denied during manual payment posting.",
          denialCodesJson: denialCodesJson ?? null,
        }),
        recommendedAction:
          "Review the denial reason and draft/approve the appeal narrative before resubmission.",
        assignedRole: "admin",
        dueAt: now + 7 * 24 * 60 * 60 * 1000,
        sourceAlertRef: `claims:${String(claim._id)}`,
        createdAt: now,
      });
    }

    await ctx.db.patch(claim._id, claimPatch);

    await event(
      ctx,
      claim._id,
      args.actorClerkUserId,
      "manual_payment_posted",
      {
        chargeId: String(charge._id),
        postingId: String(postingId),
        batchId: batch?._id ? String(batch._id) : null,
        paidCents,
        contractualAdjustmentCents: contractualAdjustmentCents ?? null,
        patientResponsibilityCents: patientResponsibilityCents ?? null,
        writeOffCents: writeOffCents ?? null,
        denied: isDenied,
      },
    );
    await audit(
      ctx,
      args.actorClerkUserId,
      "payment.manually_posted",
      "claim",
      String(claim._id),
      { chargeId: String(charge._id), postingId: String(postingId) },
    );

    return { claimId: claim._id, chargeId: charge._id, postingId };
  },
});

export const createPostingBatch = mutation({
  args: {
    actorClerkUserId: v.string(),
    postedDateIso: v.optional(v.string()),
    totalReceivedCents: v.number(),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const totalReceivedCents = Math.max(0, Math.round(args.totalReceivedCents));
    if (totalReceivedCents <= 0)
      throw new ConvexError("Batch total must be greater than zero.");
    const now = Date.now();
    const postedDateIso = args.postedDateIso?.trim() || todayIso();
    const batchNumber = `BATCH-${postedDateIso.replaceAll("-", "")}-${String(now).slice(-6)}`;
    const batchId = await ctx.db.insert("paymentPostingBatches", {
      batchNumber,
      postedDateIso,
      status: "open",
      totalReceivedCents,
      postedTotalCents: 0,
      differenceCents: totalReceivedCents,
      note: args.note?.trim().slice(0, 1000),
      createdByClerkUserId: args.actorClerkUserId,
      closedByClerkUserId: undefined,
      closedAt: undefined,
      createdAt: now,
      updatedAt: now,
    });
    await audit(
      ctx,
      args.actorClerkUserId,
      "posting_batch.created",
      "paymentPostingBatch",
      String(batchId),
      { totalReceivedCents, postedDateIso },
    );
    return { batchId, batchNumber };
  },
});

export const listPostingBatchesForStaff = query({
  args: {
    actorClerkUserId: v.string(),
    status: v.optional(
      v.union(v.literal("open"), v.literal("balanced"), v.literal("closed")),
    ),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const limit = Math.max(1, Math.min(100, Math.floor(args.limit ?? 50)));
    const rows = args.status
      ? await ctx.db
          .query("paymentPostingBatches")
          .withIndex("by_status", (q) =>
            q.eq("status", args.status!).gte("updatedAt", 0),
          )
          .order("desc")
          .take(limit)
      : await ctx.db
          .query("paymentPostingBatches")
          .withIndex("by_posted_date", (q) => q.gte("postedDateIso", ""))
          .order("desc")
          .take(limit);
    return rows;
  },
});

export const getPatientLedgerForStaff = query({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    patientId: v.id("patients"),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return null;
    const effectiveRole = effectiveStaffRole(
      actor.role as AppRole,
      args.devRole,
    );
    if (!isStaff(effectiveRole)) throw new ConvexError("Not authorized.");

    const patient = await ctx.db.get(args.patientId);
    if (!patient) return null;

    const charges = await ctx.db
      .query("charges")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .collect();
    charges.sort((a, b) => b.dateOfServiceUtcMs - a.dateOfServiceUtcMs);

    const postingsNested = await Promise.all(
      charges.map(async (charge) => {
        const postings = await ctx.db
          .query("chargePaymentPostings")
          .withIndex("by_charge", (q) => q.eq("chargeId", charge._id))
          .collect();
        return postings.map((posting) => ({
          ...posting,
          charge,
        }));
      }),
    );
    const postings = postingsNested
      .flat()
      .sort((a, b) => b.postedAt - a.postedAt);

    const statements = await ctx.db
      .query("patientStatements")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .collect();
    statements.sort((a, b) => b.createdAt - a.createdAt);

    const payments = await ctx.db
      .query("patientPayments")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .collect();
    payments.sort((a, b) => b.createdAt - a.createdAt);

    const paymentPlans = await ctx.db
      .query("paymentPlans")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .collect();
    paymentPlans.sort((a, b) => b.createdAt - a.createdAt);

    const now = Date.now();
    const aging = {
      currentCents: 0,
      d31to60Cents: 0,
      d61to90Cents: 0,
      over90Cents: 0,
    };
    let totalChargeBalanceCents = 0;

    for (const charge of charges) {
      const patientBalance = Math.max(
        0,
        (charge.patientOwesCents ?? 0) -
          (charge.patientPaidCents ?? 0) -
          (charge.patientWriteOffCents ?? 0),
      );
      totalChargeBalanceCents += patientBalance;
      const ageDays = Math.max(
        0,
        Math.floor((now - charge.dateOfServiceUtcMs) / (24 * 60 * 60 * 1000)),
      );
      if (ageDays <= 30) aging.currentCents += patientBalance;
      else if (ageDays <= 60) aging.d31to60Cents += patientBalance;
      else if (ageDays <= 90) aging.d61to90Cents += patientBalance;
      else aging.over90Cents += patientBalance;
    }

    const patientPaymentsTotalCents = payments
      .filter((payment) => payment.status === "succeeded")
      .reduce((sum, payment) => sum + payment.amountCents, 0);
    const openStatementTotalCents = statements
      .filter((statement) => statement.status === "open")
      .reduce((sum, statement) => sum + statement.totalDueCents, 0);

    const timeline = [
      ...charges.map((charge) => ({
        id: String(charge._id),
        kind: "charge" as const,
        at: charge.dateOfServiceUtcMs,
        label: `${charge.cpt} charge`,
        amountCents:
          charge.patientOwesCents ?? charge.expectedReimbursementCents ?? 0,
        status: charge.status,
        chargeId: charge._id,
      })),
      ...postings.map((posting) => ({
        id: String(posting._id),
        kind: "posting" as const,
        at: posting.postedAt,
        label: posting.adjustmentReason
          ? `${posting.adjustmentReason.replaceAll("_", " ")} adjustment`
          : "Payment posting",
        amountCents: -(
          posting.paidCents +
          (posting.adjustmentCents ?? 0) +
          (posting.writeOffCents ?? 0)
        ),
        status: posting.source ?? "posting",
        chargeId: posting.chargeId,
      })),
      ...statements.map((statement) => ({
        id: String(statement._id),
        kind: "statement" as const,
        at: statement.createdAt,
        label: "Patient statement",
        amountCents: statement.totalDueCents,
        status: statement.status,
        statementId: statement._id,
      })),
      ...payments.map((payment) => ({
        id: String(payment._id),
        kind: "patient_payment" as const,
        at: payment.succeededAt ?? payment.createdAt,
        label: `${payment.kind.replaceAll("_", " ")} payment`,
        amountCents: payment.status === "succeeded" ? -payment.amountCents : 0,
        status: payment.status,
        paymentId: payment._id,
      })),
    ].sort((a, b) => b.at - a.at);

    return {
      patient: {
        _id: patient._id,
        displayName: patient.displayName,
        clerkUserId: patient.clerkUserId,
      },
      summary: {
        totalChargeBalanceCents,
        patientPaymentsTotalCents,
        openStatementTotalCents,
        aging,
      },
      charges,
      postings,
      statements,
      payments,
      paymentPlans,
      timeline,
    };
  },
});

export const getPatientBillingSetupForStaff = query({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    patientId: v.id("patients"),
    appointmentId: v.optional(v.id("appointments")),
  },
  handler: async (ctx, args) => {
    await requireStaffActor(ctx, args.actorClerkUserId, args.devRole);

    const patient = await ctx.db.get(args.patientId);
    if (!patient) return null;

    const appointment = args.appointmentId
      ? await ctx.db.get(args.appointmentId)
      : null;
    if (appointment && appointment.patientId !== args.patientId) {
      throw new ConvexError("Appointment does not match patient.");
    }

    const charge = appointment
      ? await ctx.db
          .query("charges")
          .withIndex("by_appointment", (q) =>
            q.eq("appointmentId", appointment._id),
          )
          .unique()
      : null;

    const insuranceRows = await ctx.db
      .query("patientInsurance")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .collect();
    insuranceRows.sort((a, b) => {
      const order = a.coverageOrder.localeCompare(b.coverageOrder);
      return order || b.updatedAt - a.updatedAt;
    });

    return {
      patient: {
        patientId: patient._id,
        displayName: patient.displayName,
      },
      appointment: appointment
        ? {
            appointmentId: appointment._id,
            startsAt: appointment.startsAt,
            endsAt: appointment.endsAt,
            status: appointment.status,
            visitType: appointment.visitType,
            modality: appointment.modality ?? "telehealth",
            canCreateCharge:
              appointment.status === "completed" ||
              (appointment.endsAt <= Date.now() &&
                appointment.status !== "cancelled" &&
                appointment.status !== "no_show"),
          }
        : null,
      charge: charge
        ? {
            chargeId: charge._id,
            status: charge.status,
            cpt: charge.cpt,
            modifiers: charge.modifiers ?? [],
            placeOfService: charge.placeOfService ?? "",
            icd10: charge.icd10 ?? [],
            expectedReimbursementCents:
              charge.expectedReimbursementCents ?? null,
            patientOwesCents: charge.patientOwesCents ?? null,
            revenueCategory: charge.revenueCategory ?? null,
          }
        : null,
      insurance: insuranceRows.map((row) => ({
        insuranceId: row._id,
        coverageStatus: row.coverageStatus,
        coverageOrder: row.coverageOrder,
        eligibilityMockScenario: row.eligibilityMockScenario ?? "auto",
        payer: row.encryptedPayer ?? "",
        planName: row.encryptedPlanName ?? "",
        memberId: row.encryptedMemberId ?? "",
        groupNumber: row.encryptedGroupNumber ?? "",
        confirmedAt: row.confirmedAt ?? null,
        updatedAt: row.updatedAt,
      })),
    };
  },
});

export const savePatientInsuranceForStaff = mutation({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    patientId: v.id("patients"),
    coverageStatus,
    coverageOrder,
    payer: v.optional(v.string()),
    planName: v.optional(v.string()),
    memberId: v.optional(v.string()),
    groupNumber: v.optional(v.string()),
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
  },
  handler: async (ctx, args) => {
    await requireStaffActor(ctx, args.actorClerkUserId, args.devRole);

    const patient = await ctx.db.get(args.patientId);
    if (!patient) throw new ConvexError("Patient not found.");

    const now = Date.now();
    const existingRows = await ctx.db
      .query("patientInsurance")
      .withIndex("by_patient", (q) => q.eq("patientId", args.patientId))
      .filter((q) => q.eq(q.field("coverageOrder"), args.coverageOrder))
      .collect();
    existingRows.sort(
      (a, b) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt,
    );
    const existing = existingRows[0] ?? null;

    const patch = {
      clerkUserId: patient.clerkUserId ?? args.actorClerkUserId,
      patientId: args.patientId,
      coverageStatus: args.coverageStatus,
      coverageOrder: args.coverageOrder,
      eligibilityMockScenario: args.eligibilityMockScenario ?? "auto",
      encryptedPayer: args.payer?.trim().slice(0, 120) || undefined,
      encryptedPlanName: args.planName?.trim().slice(0, 120) || undefined,
      encryptedMemberId: args.memberId?.trim().slice(0, 120) || undefined,
      encryptedGroupNumber: args.groupNumber?.trim().slice(0, 120) || undefined,
      retentionPolicy:
        "Insurance card images and billing metadata are retained while needed for eligibility, claims, audit, legal, and payer requirements, then deleted or de-identified under the retention policy.",
      confirmedAt: now,
      updatedAt: now,
    };

    if (existing) {
      await ctx.db.patch(existing._id, patch);
    } else {
      await ctx.db.insert("patientInsurance", {
        ...patch,
        createdAt: now,
      });
    }

    await audit(
      ctx,
      args.actorClerkUserId,
      "patient_insurance.staff_saved",
      "patientInsurance",
      String(args.patientId),
      {
        coverageStatus: args.coverageStatus,
        coverageOrder: args.coverageOrder,
        hasPayer: Boolean(args.payer?.trim()),
        hasMemberId: Boolean(args.memberId?.trim()),
      },
    );
  },
});

export const listRecentPatientStatementsForStaff = query({
  args: {
    actorClerkUserId: v.string(),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const limit = Math.max(1, Math.min(100, Math.floor(args.limit ?? 25)));
    const rows = await ctx.db
      .query("patientStatements")
      .withIndex("by_status", (q) => q.eq("status", "open").gte("updatedAt", 0))
      .order("desc")
      .take(limit);

    return await Promise.all(
      rows.map(async (statement) => {
        const patient = await ctx.db.get(statement.patientId);
        return {
          ...statement,
          patientDisplayName: patient?.displayName ?? "Unknown patient",
        };
      }),
    );
  },
});

export const generatePatientStatements = mutation({
  args: {
    actorClerkUserId: v.string(),
    patientId: v.optional(v.id("patients")),
    minBalanceCents: v.optional(v.number()),
    dueDays: v.optional(v.number()),
    limitPatients: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (actor.role !== "supervisor" && actor.role !== "admin")
      throw new ConvexError("Not authorized.");

    const now = Date.now();
    const cutoff = now - 30 * 24 * 60 * 60 * 1000;
    const minBalanceCents = Math.max(1, Math.round(args.minBalanceCents ?? 1));
    const dueDateIso = addDaysIso(
      Math.max(1, Math.min(90, args.dueDays ?? 21)),
    );
    const limitPatients = Math.max(
      1,
      Math.min(500, Math.floor(args.limitPatients ?? 100)),
    );

    const candidateCharges = args.patientId
      ? await ctx.db
          .query("charges")
          .withIndex("by_patient", (q) => q.eq("patientId", args.patientId!))
          .collect()
      : (
          await Promise.all(
            (
              [
                "paid",
                "denied",
                "accepted",
                "submitted",
                "written_off",
              ] as const
            ).map(async (status) =>
              ctx.db
                .query("charges")
                .withIndex("by_status", (q) =>
                  q.eq("status", status).gte("updatedAt", 0),
                )
                .order("desc")
                .take(500),
            ),
          )
        )
          .flat()
          .filter(
            (charge, index, all) =>
              all.findIndex((candidate) => candidate._id === charge._id) ===
              index,
          );

    const byPatient = new Map<
      Id<"patients">,
      Array<{
        charge: (typeof candidateCharges)[number];
        balanceCents: number;
      }>
    >();
    for (const charge of candidateCharges) {
      const balanceCents = Math.max(
        0,
        (charge.patientOwesCents ?? 0) -
          (charge.patientPaidCents ?? 0) -
          (charge.patientWriteOffCents ?? 0),
      );
      if (balanceCents < minBalanceCents) continue;
      const rows = byPatient.get(charge.patientId) ?? [];
      rows.push({ charge, balanceCents });
      byPatient.set(charge.patientId, rows);
    }

    const created: Array<{
      patientId: string;
      statementId: string;
      totalDueCents: number;
      itemCount: number;
    }> = [];
    const skipped: Array<{ patientId: string; reason: string }> = [];

    for (const [patientId, rows] of Array.from(byPatient.entries()).slice(
      0,
      limitPatients,
    )) {
      const patient = await ctx.db.get(patientId);
      if (!patient) {
        skipped.push({
          patientId: String(patientId),
          reason: "Patient not found.",
        });
        continue;
      }
      const recentStatements = await ctx.db
        .query("patientStatements")
        .withIndex("by_patient", (q) => q.eq("patientId", patientId))
        .collect();
      const recentlyStatemented = recentStatements.some(
        (statement) =>
          statement.status !== "void" && statement.createdAt >= cutoff,
      );
      if (recentlyStatemented) {
        skipped.push({
          patientId: String(patientId),
          reason: "Statement generated in the last 30 days.",
        });
        continue;
      }

      const totalDueCents = rows.reduce(
        (sum, row) => sum + row.balanceCents,
        0,
      );
      if (totalDueCents < minBalanceCents) {
        skipped.push({
          patientId: String(patientId),
          reason: "Balance below minimum.",
        });
        continue;
      }

      const statementId = await ctx.db.insert("patientStatements", {
        patientId,
        clerkUserId: patient.clerkUserId ?? patient.claimedByClerkUserId ?? "",
        status: "open",
        totalDueCents,
        dueDateIso,
        payToken: statementPayToken(),
        lastSentAt: undefined,
        createdAt: now,
        updatedAt: now,
      });

      for (const row of rows) {
        await ctx.db.insert("patientStatementItems", {
          statementId,
          chargeId: row.charge._id,
          description: `${row.charge.cpt} - DOS ${new Date(row.charge.dateOfServiceUtcMs).toISOString().slice(0, 10)}`,
          amountCents: row.balanceCents,
          createdAt: now,
        });
      }

      await audit(
        ctx,
        args.actorClerkUserId,
        "patient_statement.generated",
        "patientStatement",
        String(statementId),
        { patientId: String(patientId), totalDueCents, itemCount: rows.length },
      );
      created.push({
        patientId: String(patientId),
        statementId: String(statementId),
        totalDueCents,
        itemCount: rows.length,
      });
    }

    return {
      scannedPatients: byPatient.size,
      created,
      skipped,
    };
  },
});

export const closePostingBatch = mutation({
  args: {
    actorClerkUserId: v.string(),
    batchId: v.id("paymentPostingBatches"),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const batch = await ctx.db.get(args.batchId);
    if (!batch) throw new ConvexError("Batch not found.");
    if (batch.differenceCents !== 0) {
      throw new ConvexError("Batch must balance before closing.");
    }
    const now = Date.now();
    await ctx.db.patch(batch._id, {
      status: "closed",
      closedByClerkUserId: args.actorClerkUserId,
      closedAt: now,
      updatedAt: now,
    });
    await audit(
      ctx,
      args.actorClerkUserId,
      "posting_batch.closed",
      "paymentPostingBatch",
      String(batch._id),
      { postedTotalCents: batch.postedTotalCents },
    );
    return { batchId: batch._id };
  },
});

export const adjustCharge = mutation({
  args: {
    actorClerkUserId: v.string(),
    chargeId: v.id("charges"),
    adjustmentCents: v.number(),
    reason: v.union(
      v.literal("contractual"),
      v.literal("bad_debt"),
      v.literal("small_balance"),
      v.literal("provider_error"),
      v.literal("payer_error"),
      v.literal("timely_filing_lost"),
    ),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const charge = await ctx.db.get(args.chargeId);
    if (!charge) throw new ConvexError("Charge not found.");

    const adjustmentCents = Math.max(0, Math.round(args.adjustmentCents));
    if (adjustmentCents <= 0)
      throw new ConvexError("Adjustment amount must be greater than zero.");

    const now = Date.now();
    const writeOffTotal = (charge.patientWriteOffCents ?? 0) + adjustmentCents;
    const postingId = await ctx.db.insert("chargePaymentPostings", {
      chargeId: charge._id,
      eraServiceLineId: undefined,
      postedByClerkUserId: args.actorClerkUserId,
      source: "manual",
      paidCents: 0,
      adjustmentCents,
      adjustmentReason: args.reason,
      patientResponsibilityCents: undefined,
      writeOffCents: adjustmentCents,
      denialCodesJson: undefined,
      note: args.note?.trim().slice(0, 1000),
      postedAt: now,
    });

    await ctx.db.patch(charge._id, {
      patientWriteOffCents: writeOffTotal,
      writtenOffAt: now,
      status:
        args.reason === "bad_debt" ||
        args.reason === "small_balance" ||
        args.reason === "timely_filing_lost"
          ? "written_off"
          : charge.status,
      updatedAt: now,
    });

    await audit(
      ctx,
      args.actorClerkUserId,
      "charge.adjusted",
      "charge",
      String(charge._id),
      {
        postingId: String(postingId),
        adjustmentCents,
        reason: args.reason,
      },
    );

    return {
      chargeId: charge._id,
      postingId,
      patientWriteOffCents: writeOffTotal,
    };
  },
});

export const resubmitClaim = mutation({
  args: {
    actorClerkUserId: v.string(),
    claimId: v.id("claims"),
    reason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

    const original = await ctx.db.get(args.claimId);
    if (!original) throw new ConvexError("Claim not found.");
    if (original.status === "voided")
      throw new ConvexError("Claim is already voided.");

    const charges = await Promise.all(
      original.chargeIds.map(async (chargeId) => await ctx.db.get(chargeId)),
    );
    const existingCharges = charges.filter(
      (charge): charge is NonNullable<typeof charge> => charge !== null,
    );
    if (existingCharges.length === 0)
      throw new ConvexError("No charges found for claim.");

    const now = Date.now();
    const controlNumber = Math.floor(Math.random() * 900000000) + 100000000;
    const originalControl = original.externalClaimId ?? String(original._id);
    const ediBuild = build837PTestPayload({
      claimControlNumber: controlNumber,
      claimFrequencyCode: "7",
      originalClaimControlNumber: originalControl,
      serviceLines: existingCharges.map((c) => ({
        chargeId: String(c._id),
        serviceDateUtcMs: c.dateOfServiceUtcMs,
        cpt: c.cpt,
        icd10: c.icd10 ?? [],
        modifiers: c.modifiers ?? [],
        placeOfService: c.placeOfService ?? null,
        authNumber: c.authorizationNumber ?? null,
        chargeAmountCents: c.expectedReimbursementCents ?? 0,
      })),
    });
    const ediValidation = validate837PLocal(ediBuild.payload);
    const edi = ediBuild.payload;

    await ctx.db.patch(original._id, {
      status: "voided",
      updatedAt: now,
    });

    const newClaimId = await ctx.db.insert("claims", {
      chargeIds: existingCharges.map((c) => c._id),
      status: "submitted",
      previousClaimId: original._id,
      payerSequence: original.payerSequence ?? "primary",
      clearinghouse: original.clearinghouse,
      payerName: original.payerName,
      payerCategory: original.payerCategory,
      edi837p: edi,
      edi277ca: undefined,
      submittedAt: now,
      acceptedAt: undefined,
      rejectedAt: undefined,
      externalClaimId: `mock-repl-${controlNumber}`,
      rejectionReason: undefined,
      earliestDosUtcMs: original.earliestDosUtcMs,
      daysFromDosToSubmission: Math.max(
        0,
        Math.floor((now - original.earliestDosUtcMs) / (24 * 60 * 60 * 1000)),
      ),
      createdByClerkUserId: args.actorClerkUserId,
      createdAt: now,
      updatedAt: now,
    });

    for (const charge of existingCharges) {
      await ctx.db.patch(charge._id, {
        status: "submitted",
        submittedAt: now,
        updatedAt: now,
      });
    }

    await event(ctx, original._id, args.actorClerkUserId, "voided", {
      replacementClaimId: String(newClaimId),
      reason: args.reason ?? null,
    });
    await event(ctx, newClaimId, args.actorClerkUserId, "resubmitted", {
      previousClaimId: String(original._id),
      frequencyCode: "7",
      originalControl,
    });
    await audit(
      ctx,
      args.actorClerkUserId,
      "claim.resubmitted",
      "claim",
      String(newClaimId),
      {
        previousClaimId: String(original._id),
        originalControl,
        payloadHash: ediBuild.payloadHash,
        localValidationOk: ediValidation.ok,
        localValidationWarnings: [
          ...ediBuild.warnings,
          ...ediValidation.warnings,
        ],
      },
    );

    return { originalClaimId: original._id, newClaimId };
  },
});

export const submitApprovedChargesMock = mutation({
  args: {
    actorClerkUserId: v.string(),
    devRole: v.optional(appRole),
    chargeIds: v.array(v.id("charges")),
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
    mode: v.optional(v.union(v.literal("batch"), v.literal("single"))),
    mockResult: v.optional(v.union(v.literal("accept"), v.literal("reject"))),
    overrideScrubBlockers: v.optional(v.boolean()),
    overrideReason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    const effectiveRole = effectiveStaffRole(
      actor.role as AppRole,
      args.devRole,
    );
    if (!isStaff(effectiveRole)) throw new ConvexError("Not authorized.");

    const charges = await Promise.all(
      args.chargeIds.map(async (id) => ({ id, row: await ctx.db.get(id) })),
    );
    const approved = charges
      .filter((c) => c.row && c.row.status === "approved")
      .map((c) => c.row!);
    if (approved.length === 0)
      throw new ConvexError("No approved charges selected.");

    // Billing Bot: scrub before submission. Block unless explicitly overridden.
    const scrub = await ctx.runMutation(api.billingBot.runScrub, {
      actorClerkUserId: args.actorClerkUserId,
      devRole: args.devRole,
      chargeIds: approved.map((c) => c._id),
      payerName: args.payerName,
      payerCategory: args.payerCategory ?? "unknown",
      allowAi: true,
      overridden: Boolean(args.overrideScrubBlockers),
      overrideReason: args.overrideReason,
    });
    if (scrub.blockerCount > 0 && !args.overrideScrubBlockers) {
      throw new ConvexError(
        `Billing Bot found ${scrub.blockerCount} blockers. Fix before submitting (scrubRun=${scrub.runId}).`,
      );
    }

    const controlNumber = Math.floor(Math.random() * 900000000) + 100000000;
    const ediBuild = build837PTestPayload({
      claimControlNumber: controlNumber,
      claimFrequencyCode: "1",
      serviceLines: approved.map((c) => ({
        chargeId: String(c._id),
        serviceDateUtcMs: c.dateOfServiceUtcMs,
        cpt: c.cpt,
        icd10: c.icd10 ?? [],
        modifiers: c.modifiers ?? [],
        placeOfService: c.placeOfService ?? null,
        authNumber: c.authorizationNumber ?? null,
        chargeAmountCents: c.expectedReimbursementCents ?? 0,
      })),
    });
    const ediValidation = validate837PLocal(ediBuild.payload);
    const edi = ediBuild.payload;

    const now = Date.now();
    const earliestDos = Math.min(...approved.map((c) => c.dateOfServiceUtcMs));
    const daysFromDosToSubmission = Math.max(
      0,
      Math.floor((now - earliestDos) / (24 * 60 * 60 * 1000)),
    );

    const claimId = await ctx.db.insert("claims", {
      chargeIds: approved.map((c) => c._id),
      status: "submitted",
      payerSequence: "primary",
      clearinghouse: "office_ally_mock",
      payerName: args.payerName?.trim().slice(0, 80) || undefined,
      payerCategory: args.payerCategory ?? "unknown",
      edi837p: edi,
      edi277ca: undefined,
      submittedAt: now,
      acceptedAt: undefined,
      rejectedAt: undefined,
      externalClaimId: `mock-${controlNumber}`,
      rejectionReason: undefined,
      earliestDosUtcMs: earliestDos,
      daysFromDosToSubmission,
      createdByClerkUserId: args.actorClerkUserId,
      createdAt: now,
      updatedAt: now,
    });

    await event(ctx, claimId, args.actorClerkUserId, "submitted", {
      chargeCount: approved.length,
      controlNumber,
      payloadHash: ediBuild.payloadHash,
      localValidationOk: ediValidation.ok,
      localValidationWarnings: [
        ...ediBuild.warnings,
        ...ediValidation.warnings,
      ],
    });
    await audit(
      ctx,
      args.actorClerkUserId,
      "claim.submitted",
      "claim",
      String(claimId),
      {
        controlNumber,
        payloadHash: ediBuild.payloadHash,
        localValidationOk: ediValidation.ok,
      },
    );

    for (const c of approved) {
      await ctx.db.patch(c._id, {
        status: "submitted",
        submittedAt: now,
        updatedAt: now,
      });
    }

    const accepted = (args.mockResult ?? "accept") === "accept";
    const ack = mock277caFor837({
      accepted,
      controlNumber,
      reason: accepted ? undefined : "Invalid subscriber information (mock)",
    });

    let finalClaimStatus:
      | "accepted_by_clearinghouse"
      | "rejected_by_clearinghouse";
    if (accepted) {
      finalClaimStatus = "accepted_by_clearinghouse";
      await ctx.db.patch(claimId, {
        status: finalClaimStatus,
        edi277ca: ack,
        acceptedAt: Date.now(),
        updatedAt: Date.now(),
      });
      await event(ctx, claimId, args.actorClerkUserId, "277ca_received", {
        status: finalClaimStatus,
      });
    } else {
      finalClaimStatus = "rejected_by_clearinghouse";
      await ctx.db.patch(claimId, {
        status: finalClaimStatus,
        edi277ca: ack,
        rejectedAt: Date.now(),
        rejectionReason: "Rejected by clearinghouse (mock)",
        updatedAt: Date.now(),
      });
      await event(ctx, claimId, args.actorClerkUserId, "277ca_received", {
        status: "rejected_by_clearinghouse",
      });
      for (const c of approved) {
        await ctx.db.patch(c._id, {
          status: "rejected",
          rejectedAt: Date.now(),
          updatedAt: Date.now(),
        });
      }
    }

    return {
      claimId,
      status: finalClaimStatus,
      clearinghouse: "office_ally_mock",
      destinationLabel: "Internal mock clearinghouse",
      payerName: args.payerName?.trim().slice(0, 80) || null,
      externalClaimId: `mock-${controlNumber}`,
      controlNumber,
      chargeCount: approved.length,
      totalChargeCents: approved.reduce(
        (sum, charge) => sum + (charge.expectedReimbursementCents ?? 0),
        0,
      ),
      payloadHash: ediBuild.payloadHash,
      localValidationOk: ediValidation.ok,
      mock277caStatus: accepted ? "accepted" : "rejected",
      productionSubmission: false,
      submittedAt: now,
    };
  },
});
