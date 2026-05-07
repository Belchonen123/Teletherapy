import { ConvexError, v } from "convex/values";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Id } from "./_generated/dataModel";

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

export const ensureBillingAccount = mutation({
  args: {
    clerkUserId: v.string(),
    patientId: v.id("patients"),
    email: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.clerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Unauthorized.");

    const existing = await ctx.db
      .query("billingAccounts")
      .withIndex("by_clerk_user_id", (q) =>
        q.eq("clerkUserId", args.clerkUserId),
      )
      .unique();

    if (existing?.stripeCustomerId) return existing;

    // Customer creation happens in Next.js API route (Stripe secret is not in Convex). We store placeholder until webhook.
    const now = Date.now();
    if (existing) {
      await ctx.db.patch(existing._id, { updatedAt: now });
      return await ctx.db.get(existing._id);
    }
    const id = await ctx.db.insert("billingAccounts", {
      clerkUserId: args.clerkUserId,
      stripeCustomerId: undefined,
      createdAt: now,
      updatedAt: now,
    });
    return await ctx.db.get(id);
  },
});

export const setStripeCustomerId = mutation({
  args: { clerkUserId: v.string(), stripeCustomerId: v.string() },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("billingAccounts")
      .withIndex("by_clerk_user_id", (q) =>
        q.eq("clerkUserId", args.clerkUserId),
      )
      .unique();
    const now = Date.now();
    if (existing) {
      await ctx.db.patch(existing._id, {
        stripeCustomerId: args.stripeCustomerId,
        updatedAt: now,
      });
      return;
    }
    await ctx.db.insert("billingAccounts", {
      clerkUserId: args.clerkUserId,
      stripeCustomerId: args.stripeCustomerId,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const createPendingPayment = mutation({
  args: {
    clerkUserId: v.string(),
    patientId: v.id("patients"),
    statementId: v.optional(v.id("patientStatements")),
    appointmentId: v.optional(v.id("appointments")),
    kind: v.union(
      v.literal("copay"),
      v.literal("statement"),
      v.literal("payment_plan"),
    ),
    amountCents: v.number(),
    stripeCheckoutSessionId: v.string(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const id = await ctx.db.insert("patientPayments", {
      patientId: args.patientId,
      clerkUserId: args.clerkUserId,
      statementId: args.statementId,
      appointmentId: args.appointmentId,
      kind: args.kind,
      amountCents: Math.max(0, Math.floor(args.amountCents)),
      status: "pending",
      stripeCheckoutSessionId: args.stripeCheckoutSessionId,
      stripePaymentIntentId: undefined,
      failureReason: undefined,
      createdAt: now,
      updatedAt: now,
      succeededAt: undefined,
    });
    await audit(
      ctx,
      args.clerkUserId,
      "billing.payment_pending",
      "patientPayment",
      String(id),
      { kind: args.kind },
    );
    return { paymentId: id };
  },
});

export const markPaymentSucceededByStripeSession = mutation({
  args: {
    clerkUserId: v.string(),
    patientId: v.id("patients"),
    stripeCheckoutSessionId: v.string(),
    stripePaymentIntentId: v.optional(v.string()),
    appointmentId: v.optional(v.id("appointments")),
  },
  handler: async (ctx, args) => {
    const payment = await ctx.db
      .query("patientPayments")
      .withIndex("by_stripe_session", (q) =>
        q.eq("stripeCheckoutSessionId", args.stripeCheckoutSessionId),
      )
      .unique();
    if (!payment) return;
    if (payment.status === "succeeded") return;

    const now = Date.now();
    await ctx.db.patch(payment._id, {
      status: "succeeded",
      stripePaymentIntentId: args.stripePaymentIntentId,
      updatedAt: now,
      succeededAt: now,
    });

    // Apply to charges/appointment.
    if (payment.kind === "copay" && payment.appointmentId) {
      const appt = await ctx.db.get(payment.appointmentId);
      if (appt) {
        await ctx.db.patch(appt._id, { updatedAt: now });
      }
      // Create a patient-paid marker on any charge linked to this appointment (if created later, staff can reconcile).
      const charge = payment.appointmentId
        ? await ctx.db
            .query("charges")
            .withIndex("by_appointment", (q) =>
              q.eq("appointmentId", payment.appointmentId!),
            )
            .unique()
        : null;
      if (charge) {
        await ctx.db.patch(charge._id, {
          patientPaidCents:
            (charge.patientPaidCents ?? 0) + payment.amountCents,
          updatedAt: now,
        });
      }
    }

    await audit(
      ctx,
      args.clerkUserId,
      "billing.payment_succeeded",
      "patientPayment",
      String(payment._id),
      {
        kind: payment.kind,
        amountCents: payment.amountCents,
      },
    );
  },
});

export const getBalanceForActor = query({
  args: {
    actorClerkUserId: v.string(),
    targetPatientId: v.optional(v.id("patients")),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return null;
    const role = actor.role as string;

    // Patient can view their own; staff can view selected patient.
    let patientId: Id<"patients"> | null = null;
    if (role === "patient") {
      const p = await ctx.db
        .query("patients")
        .withIndex("by_clerk_user_id", (q) =>
          q.eq("clerkUserId", args.actorClerkUserId),
        )
        .unique();
      patientId = p?._id ?? null;
    } else {
      patientId = args.targetPatientId ?? null;
    }
    if (!patientId) return null;

    const charges = await ctx.db
      .query("charges")
      .withIndex("by_patient", (q) =>
        q.eq("patientId", patientId).gte("dateOfServiceUtcMs", 0),
      )
      .collect();

    const owed = charges.reduce((s, c) => s + (c.patientOwesCents ?? 0), 0);
    const paid = charges.reduce((s, c) => s + (c.patientPaidCents ?? 0), 0);
    const writtenOff = charges.reduce(
      (s, c) => s + (c.patientWriteOffCents ?? 0),
      0,
    );
    const balance = Math.max(0, owed - paid - writtenOff);

    return {
      patientId,
      owedCents: owed,
      paidCents: paid,
      writtenOffCents: writtenOff,
      balanceCents: balance,
    };
  },
});
