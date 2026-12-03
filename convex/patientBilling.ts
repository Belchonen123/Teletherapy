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

function isStaff(role: string) {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

async function allocatePatientPaymentToCharges(
  ctx: MutationCtx,
  patientId: Id<"patients">,
  amountCents: number,
) {
  let remaining = Math.max(0, Math.round(amountCents));
  const charges = await ctx.db
    .query("charges")
    .withIndex("by_patient", (q) => q.eq("patientId", patientId))
    .collect();
  charges.sort((a, b) => a.dateOfServiceUtcMs - b.dateOfServiceUtcMs);

  for (const charge of charges) {
    if (remaining <= 0) break;
    const balance = Math.max(
      0,
      (charge.patientOwesCents ?? 0) -
        (charge.patientPaidCents ?? 0) -
        (charge.patientWriteOffCents ?? 0),
    );
    if (balance <= 0) continue;
    const applied = Math.min(balance, remaining);
    remaining -= applied;
    await ctx.db.patch(charge._id, {
      patientPaidCents: (charge.patientPaidCents ?? 0) + applied,
      updatedAt: Date.now(),
    });
  }

  return { appliedCents: amountCents - remaining, unappliedCents: remaining };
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
    paymentPlanId: v.optional(v.id("paymentPlans")),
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
      paymentPlanId: args.paymentPlanId,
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
    if (payment.kind === "statement" && payment.statementId) {
      const statement = await ctx.db.get(payment.statementId);
      if (statement) {
        await ctx.db.patch(statement._id, {
          status: "paid",
          updatedAt: now,
        });
        const items = await ctx.db
          .query("patientStatementItems")
          .withIndex("by_statement", (q) =>
            q.eq("statementId", statement._id),
          )
          .collect();
        const totalItemCents = items.reduce((sum, item) => sum + item.amountCents, 0);
        let allocated = 0;
        for (let i = 0; i < items.length; i += 1) {
          const item = items[i]!;
          if (!item.chargeId) continue;
          const charge = await ctx.db.get(item.chargeId);
          if (!charge) continue;
          const amount =
            i === items.length - 1
              ? payment.amountCents - allocated
              : totalItemCents > 0
                ? Math.round((payment.amountCents * item.amountCents) / totalItemCents)
                : 0;
          allocated += amount;
          await ctx.db.patch(charge._id, {
            patientPaidCents: (charge.patientPaidCents ?? 0) + Math.max(0, amount),
            updatedAt: now,
          });
        }
      }
    }
    if (payment.kind === "payment_plan") {
      const plan =
        payment.paymentPlanId
          ? await ctx.db.get(payment.paymentPlanId)
          : (
              await ctx.db
                .query("paymentPlans")
                .withIndex("by_patient", (q) => q.eq("patientId", payment.patientId))
                .collect()
            )
              .filter((row) => row.status === "active")
              .sort((a, b) => b.createdAt - a.createdAt)[0];
      await allocatePatientPaymentToCharges(ctx, payment.patientId, payment.amountCents);
      if (plan) {
        const payments = await ctx.db
          .query("patientPayments")
          .withIndex("by_patient", (q) => q.eq("patientId", payment.patientId))
          .collect();
        const planPaidCents = payments
          .filter(
            (row) =>
              row.status === "succeeded" &&
              row.kind === "payment_plan" &&
              (row.paymentPlanId === plan._id || !row.paymentPlanId),
          )
          .reduce((sum, row) => sum + row.amountCents, 0);
        const completed = planPaidCents >= plan.totalCents;
        await ctx.db.patch(plan._id, {
          status: completed ? "completed" : plan.status,
          nextChargeAt: completed
            ? undefined
            : now + plan.intervalDays * 24 * 60 * 60 * 1000,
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

export const getPortalBillingForActor = query({
  args: {
    actorClerkUserId: v.string(),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return null;

    const patient = await ctx.db
      .query("patients")
      .withIndex("by_clerk_user_id", (q) =>
        q.eq("clerkUserId", args.actorClerkUserId),
      )
      .unique();
    if (!patient) return null;

    const [charges, statements, payments, paymentPlans] = await Promise.all([
      ctx.db
        .query("charges")
        .withIndex("by_patient", (q) => q.eq("patientId", patient._id))
        .collect(),
      ctx.db
        .query("patientStatements")
        .withIndex("by_patient", (q) => q.eq("patientId", patient._id))
        .collect(),
      ctx.db
        .query("patientPayments")
        .withIndex("by_patient", (q) => q.eq("patientId", patient._id))
        .collect(),
      ctx.db
        .query("paymentPlans")
        .withIndex("by_patient", (q) => q.eq("patientId", patient._id))
        .collect(),
    ]);

    const statementsWithItems = await Promise.all(
      statements
        .sort((a, b) => b.createdAt - a.createdAt)
        .map(async (statement) => {
          const items = await ctx.db
            .query("patientStatementItems")
            .withIndex("by_statement", (q) =>
              q.eq("statementId", statement._id),
            )
            .collect();
          return { ...statement, items };
        }),
    );

    const owedCents = charges.reduce((sum, charge) => sum + (charge.patientOwesCents ?? 0), 0);
    const paidCents = charges.reduce((sum, charge) => sum + (charge.patientPaidCents ?? 0), 0);
    const writtenOffCents = charges.reduce(
      (sum, charge) => sum + (charge.patientWriteOffCents ?? 0),
      0,
    );
    const balanceCents = Math.max(0, owedCents - paidCents - writtenOffCents);
    const now = Date.now();
    const aging = {
      currentCents: 0,
      d31to60Cents: 0,
      d61to90Cents: 0,
      over90Cents: 0,
    };
    for (const charge of charges) {
      const balance = Math.max(
        0,
        (charge.patientOwesCents ?? 0) -
          (charge.patientPaidCents ?? 0) -
          (charge.patientWriteOffCents ?? 0),
      );
      const ageDays = Math.max(
        0,
        Math.floor((now - charge.dateOfServiceUtcMs) / (24 * 60 * 60 * 1000)),
      );
      if (ageDays <= 30) aging.currentCents += balance;
      else if (ageDays <= 60) aging.d31to60Cents += balance;
      else if (ageDays <= 90) aging.d61to90Cents += balance;
      else aging.over90Cents += balance;
    }

    return {
      patient: {
        _id: patient._id,
        displayName: patient.displayName,
        email: patient.email,
      },
      summary: {
        owedCents,
        paidCents,
        writtenOffCents,
        balanceCents,
        aging,
      },
      statements: statementsWithItems,
      payments: payments.sort((a, b) => b.createdAt - a.createdAt),
      paymentPlans: paymentPlans.sort((a, b) => b.createdAt - a.createdAt),
      charges: charges.sort((a, b) => b.dateOfServiceUtcMs - a.dateOfServiceUtcMs),
    };
  },
});

export const getStatementCheckoutForActor = query({
  args: {
    actorClerkUserId: v.string(),
    statementId: v.id("patientStatements"),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return null;
    const statement = await ctx.db.get(args.statementId);
    if (!statement || statement.status !== "open") return null;
    const patient = await ctx.db.get(statement.patientId);
    if (!patient || patient.clerkUserId !== args.actorClerkUserId) return null;
    return {
      statement,
      patient: {
        _id: patient._id,
        displayName: patient.displayName,
        email: patient.email,
      },
    };
  },
});

export const listPatientsForPaymentPlans = query({
  args: {
    actorClerkUserId: v.string(),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];
    if (!isStaff(actor.role as string)) throw new ConvexError("Not authorized.");

    const limit = Math.max(1, Math.min(200, Math.floor(args.limit ?? 100)));
    const patients = await ctx.db
      .query("patients")
      .withIndex("by_status", (q) => q.eq("status", "active"))
      .take(limit);
    return patients.map((patient) => ({
      _id: patient._id,
      displayName: patient.displayName,
      clerkUserId: patient.clerkUserId,
    }));
  },
});

export const listPaymentPlansForStaff = query({
  args: {
    actorClerkUserId: v.string(),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) return [];
    if (!isStaff(actor.role as string)) throw new ConvexError("Not authorized.");

    const limit = Math.max(1, Math.min(200, Math.floor(args.limit ?? 100)));
    const patients = await ctx.db
      .query("patients")
      .withIndex("by_status", (q) => q.eq("status", "active"))
      .take(limit);
    const rows = await Promise.all(
      patients.map(async (patient) => {
        const plans = await ctx.db
          .query("paymentPlans")
          .withIndex("by_patient", (q) => q.eq("patientId", patient._id))
          .collect();
        return plans.map((plan) => ({
          ...plan,
          patientDisplayName: patient.displayName,
        }));
      }),
    );
    return rows.flat().sort((a, b) => b.createdAt - a.createdAt).slice(0, limit);
  },
});

export const createPaymentPlanForStaff = mutation({
  args: {
    actorClerkUserId: v.string(),
    patientId: v.id("patients"),
    totalCents: v.number(),
    installmentCents: v.number(),
    intervalDays: v.number(),
    nextChargeAt: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as string)) throw new ConvexError("Not authorized.");

    const patient = await ctx.db.get(args.patientId);
    if (!patient) throw new ConvexError("Patient not found.");
    const totalCents = Math.max(1, Math.round(args.totalCents));
    const installmentCents = Math.max(1, Math.round(args.installmentCents));
    const intervalDays = Math.max(1, Math.min(365, Math.round(args.intervalDays)));
    const now = Date.now();
    const planId = await ctx.db.insert("paymentPlans", {
      patientId: patient._id,
      clerkUserId: patient.clerkUserId ?? patient.claimedByClerkUserId ?? "",
      status: "active",
      totalCents,
      installmentCents,
      intervalDays,
      stripeCustomerId: undefined,
      stripePaymentMethodId: undefined,
      nextChargeAt: args.nextChargeAt ?? now,
      createdByClerkUserId: args.actorClerkUserId,
      createdAt: now,
      updatedAt: now,
    });
    await audit(
      ctx,
      args.actorClerkUserId,
      "payment_plan.created",
      "paymentPlan",
      String(planId),
      { patientId: String(patient._id), totalCents, installmentCents },
    );
    return { planId };
  },
});

export const updatePaymentPlanForStaff = mutation({
  args: {
    actorClerkUserId: v.string(),
    paymentPlanId: v.id("paymentPlans"),
    status: v.optional(
      v.union(
        v.literal("active"),
        v.literal("paused"),
        v.literal("completed"),
        v.literal("cancelled"),
      ),
    ),
    installmentCents: v.optional(v.number()),
    intervalDays: v.optional(v.number()),
    nextChargeAt: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as string)) throw new ConvexError("Not authorized.");
    const plan = await ctx.db.get(args.paymentPlanId);
    if (!plan) throw new ConvexError("Payment plan not found.");

    const patch: Partial<{
      status: "active" | "paused" | "completed" | "cancelled";
      installmentCents: number;
      intervalDays: number;
      nextChargeAt: number | undefined;
      updatedAt: number;
    }> = { updatedAt: Date.now() };
    if (args.status !== undefined) patch.status = args.status;
    if (args.installmentCents !== undefined)
      patch.installmentCents = Math.max(1, Math.round(args.installmentCents));
    if (args.intervalDays !== undefined)
      patch.intervalDays = Math.max(1, Math.min(365, Math.round(args.intervalDays)));
    if (args.nextChargeAt !== undefined) patch.nextChargeAt = args.nextChargeAt;
    await ctx.db.patch(plan._id, patch);
    await audit(
      ctx,
      args.actorClerkUserId,
      "payment_plan.updated",
      "paymentPlan",
      String(plan._id),
      { fields: Object.keys(patch).filter((key) => key !== "updatedAt") },
    );
    return { planId: plan._id };
  },
});

export const cancelPaymentPlanForStaff = mutation({
  args: {
    actorClerkUserId: v.string(),
    paymentPlanId: v.id("paymentPlans"),
  },
  handler: async (ctx, args) => {
    const actor = await getAppUser(ctx, args.actorClerkUserId);
    if (!actor || actor.deletedAt) throw new ConvexError("Not authorized.");
    if (!isStaff(actor.role as string)) throw new ConvexError("Not authorized.");
    const plan = await ctx.db.get(args.paymentPlanId);
    if (!plan) throw new ConvexError("Payment plan not found.");
    await ctx.db.patch(plan._id, {
      status: "cancelled",
      updatedAt: Date.now(),
    });
    await audit(
      ctx,
      args.actorClerkUserId,
      "payment_plan.cancelled",
      "paymentPlan",
      String(plan._id),
      { patientId: String(plan.patientId) },
    );
    return { planId: plan._id };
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
