import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";

function isStaff(role: AppRole) {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

async function requireStaff(ctx: QueryCtx | MutationCtx, actorClerkUserId: string) {
  const actor = await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", actorClerkUserId))
    .unique();
  if (!actor || actor.deletedAt || !isStaff(actor.role as AppRole)) {
    throw new ConvexError("Not authorized.");
  }
}

const mode = v.union(
  v.literal("mock"),
  v.literal("optum_sandbox"),
  v.literal("stedi_test"),
  v.literal("availity_demo"),
  v.literal("production"),
);

const transactionType = v.union(
  v.literal("837p"),
  v.literal("999"),
  v.literal("277ca"),
  v.literal("835"),
  v.literal("validation"),
  v.literal("status"),
);

export const record = mutation({
  args: {
    actorClerkUserId: v.string(),
    vendor: v.string(),
    mode,
    transactionType,
    direction: v.union(v.literal("outbound"), v.literal("inbound")),
    relatedClaimId: v.optional(v.id("claims")),
    relatedBatchId: v.optional(v.string()),
    payloadHash: v.string(),
    payloadPreview: v.optional(v.string()),
    responseStatus: v.optional(v.string()),
    responsePreview: v.optional(v.string()),
    externalTransactionId: v.optional(v.string()),
    idempotencyKey: v.string(),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const now = Date.now();
    const id = await ctx.db.insert("clearinghouseTransactions", {
      vendor: args.vendor,
      mode: args.mode,
      transactionType: args.transactionType,
      direction: args.direction,
      relatedClaimId: args.relatedClaimId,
      relatedBatchId: args.relatedBatchId,
      payloadHash: args.payloadHash,
      payloadPreview: args.payloadPreview?.slice(0, 4000),
      responseStatus: args.responseStatus?.slice(0, 120),
      responsePreview: args.responsePreview?.slice(0, 4000),
      externalTransactionId: args.externalTransactionId?.slice(0, 240),
      idempotencyKey: args.idempotencyKey.slice(0, 240),
      createdByClerkUserId: args.actorClerkUserId,
      createdAt: now,
    });
    await ctx.db.insert("auditEvents", {
      actorId: args.actorClerkUserId,
      action: "clearinghouse.transaction.recorded",
      resourceType: "clearinghouseTransaction",
      resourceId: String(id),
      metadata: JSON.stringify({
        vendor: args.vendor,
        mode: args.mode,
        transactionType: args.transactionType,
        relatedClaimId: args.relatedClaimId ? String(args.relatedClaimId) : null,
        responseStatus: args.responseStatus ?? null,
      }).slice(0, 5000),
      createdAt: now,
    });
    return id;
  },
});

export const listForClaim = query({
  args: {
    actorClerkUserId: v.string(),
    claimId: v.id("claims"),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);
    const limit = Math.max(1, Math.min(50, Math.floor(args.limit ?? 20)));
    return await ctx.db
      .query("clearinghouseTransactions")
      .withIndex("by_claim", (q) => q.eq("relatedClaimId", args.claimId))
      .order("desc")
      .take(limit);
  },
});
