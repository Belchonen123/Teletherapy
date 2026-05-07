import { ConvexError, v } from "convex/values";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { api } from "./_generated/api";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";

function isStaff(role: AppRole) {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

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

function build837PPlaceholder(args: {
  controlNumber: number;
  charges: Array<{
    chargeId: string;
    dosUtcMs: number;
    cpt: string;
    icd10: string[];
    modifiers: string[];
    pos: string | null;
    authNumber: string | null;
  }>;
}) {
  // NOTE: This is NOT a full compliant 837P implementation. It's a placeholder EDI generator
  // to prove end-to-end claim submission + 277CA handling.
  const el = "*";
  const seg = "~";
  const sub = ":";
  const cn = pad(args.controlNumber, 9);
  const gsCn = pad(args.controlNumber, 9);
  const stCn = pad(args.controlNumber, 4);

  const date = nowYYMMDD();
  const time = nowHHMM();

  const segments: string[] = [];
  segments.push(
    `ISA${el}00${el}${"".padEnd(10, " ")}${el}00${el}${"".padEnd(10, " ")}${el}ZZ${el}${"TELETHERAPY".padEnd(15, " ")}${el}ZZ${el}${"CLEARINGHOUSE".padEnd(15, " ")}${el}${date}${el}${time}${el}^${el}00501${el}${cn}${el}0${el}T${el}:${seg}`,
  );
  segments.push(
    `GS${el}HC${el}TELETHERAPY${el}CLEARINGHOUSE${el}20${date}${el}${time}${el}${gsCn}${el}X${el}005010X222A1${seg}`,
  );
  segments.push(`ST${el}837${el}${stCn}${el}005010X222A1${seg}`);
  segments.push(
    `BHT${el}0019${el}00${el}${cn}${el}20${date}${el}${time}${el}CH${seg}`,
  );

  // Billing provider (placeholder)
  segments.push(
    `NM1${el}85${el}2${el}TELETHERAPY CLINIC${el}${el}${el}${el}XX${el}1234567893${seg}`,
  );
  segments.push(`N3${el}123 MAIN ST${seg}`);
  segments.push(`N4${el}ANYTOWN${el}NY${el}10001${seg}`);

  // Subscriber/patient loops would go here. For now we only include a minimal service line.
  let lx = 0;
  for (const c of args.charges) {
    lx += 1;
    const dos = new Date(c.dosUtcMs);
    const dosY = dos.getUTCFullYear();
    const dosM = pad(dos.getUTCMonth() + 1, 2);
    const dosD = pad(dos.getUTCDate(), 2);
    const dosIso = `${dosY}${dosM}${dosD}`;

    segments.push(`LX${el}${lx}${seg}`);
    segments.push(
      `SV1${el}HC${sub}${c.cpt}${sub}${c.modifiers.filter(Boolean).join(sub)}${el}0${el}UN${el}1${el}${c.pos ?? ""}${el}${el}${el}${el}${seg}`,
    );
    segments.push(`DTP${el}472${el}D8${el}${dosIso}${seg}`);
    if (c.authNumber) {
      segments.push(`REF${el}G1${el}${c.authNumber}${seg}`);
    }
    // Diagnosis pointers would go here.
  }

  segments.push(`SE${el}${segments.length + 1}${el}${stCn}${seg}`);
  segments.push(`GE${el}1${el}${gsCn}${seg}`);
  segments.push(`IEA${el}1${el}${cn}${seg}`);
  return segments.join("");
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
  args: { actorClerkUserId: v.string(), sessionId: v.id("sessions") },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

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

    const revenueCategory =
      appt.selfPayMode === "sliding_scale"
        ? ("sliding_scale_adjustment" as const)
        : appt.selfPayMode === "self_pay"
          ? ("self_pay" as const)
          : ("insurance" as const);

    const now = Date.now();
    const chargeId = await ctx.db.insert("charges", {
      sessionId: session._id,
      appointmentId: appt._id,
      patientId: appt.patientId,
      therapistId: appt.therapistId,
      status: "draft",
      cpt,
      icd10: [], // Prompt 43 populates; placeholder for now.
      modifiers,
      placeOfService: pos,
      authorizationId: appt.authorizationId,
      authorizationNumber: appt.authorizationNumber,
      expectedReimbursementCents: undefined,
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

export const approveCharge = mutation({
  args: { actorClerkUserId: v.string(), chargeId: v.id("charges") },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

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

export const listClaimsForStaff = query({
  args: {
    actorClerkUserId: v.string(),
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
      ),
    ),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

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

    return rows;
  },
});

export const submitApprovedChargesMock = mutation({
  args: {
    actorClerkUserId: v.string(),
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
    if (!isStaff(actor.role as AppRole))
      throw new ConvexError("Not authorized.");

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
    const edi = build837PPlaceholder({
      controlNumber,
      charges: approved.map((c) => ({
        chargeId: String(c._id),
        dosUtcMs: c.dateOfServiceUtcMs,
        cpt: c.cpt,
        icd10: c.icd10 ?? [],
        modifiers: c.modifiers ?? [],
        pos: c.placeOfService ?? null,
        authNumber: c.authorizationNumber ?? null,
      })),
    });

    const now = Date.now();
    const earliestDos = Math.min(...approved.map((c) => c.dateOfServiceUtcMs));
    const daysFromDosToSubmission = Math.max(
      0,
      Math.floor((now - earliestDos) / (24 * 60 * 60 * 1000)),
    );

    const claimId = await ctx.db.insert("claims", {
      chargeIds: approved.map((c) => c._id),
      status: "submitted",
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
    });
    await audit(
      ctx,
      args.actorClerkUserId,
      "claim.submitted",
      "claim",
      String(claimId),
      { controlNumber },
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

    if (accepted) {
      await ctx.db.patch(claimId, {
        status: "accepted_by_clearinghouse",
        edi277ca: ack,
        acceptedAt: Date.now(),
        updatedAt: Date.now(),
      });
      await event(ctx, claimId, args.actorClerkUserId, "277ca_received", {
        status: "accepted_by_clearinghouse",
      });
    } else {
      await ctx.db.patch(claimId, {
        status: "rejected_by_clearinghouse",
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

    return { claimId };
  },
});
