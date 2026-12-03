import { ConvexError, v } from "convex/values";
import {
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";
type PayerCategory = "medicaid" | "commercial" | "self_pay";

const payerCategory = v.union(
  v.literal("medicaid"),
  v.literal("commercial"),
  v.literal("self_pay"),
);

const defaultRates: Array<{
  payerCategory: PayerCategory;
  payerName?: string;
  state?: string;
  cpt: string;
  modifiers: string[];
  rateCents: number;
}> = [
  {
    payerCategory: "medicaid",
    payerName: "NY Medicaid",
    state: "NY",
    cpt: "90791",
    modifiers: [],
    rateCents: 15_000,
  },
  {
    payerCategory: "medicaid",
    payerName: "NY Medicaid",
    state: "NY",
    cpt: "90832",
    modifiers: [],
    rateCents: 6_750,
  },
  {
    payerCategory: "medicaid",
    payerName: "NY Medicaid",
    state: "NY",
    cpt: "90834",
    modifiers: [],
    rateCents: 9_250,
  },
  {
    payerCategory: "medicaid",
    payerName: "NY Medicaid",
    state: "NY",
    cpt: "90837",
    modifiers: [],
    rateCents: 12_500,
  },
  {
    payerCategory: "medicaid",
    payerName: "NY Medicaid",
    state: "NY",
    cpt: "90846",
    modifiers: [],
    rateCents: 9_000,
  },
  {
    payerCategory: "medicaid",
    payerName: "NY Medicaid",
    state: "NY",
    cpt: "90847",
    modifiers: [],
    rateCents: 10_000,
  },
  {
    payerCategory: "medicaid",
    payerName: "NY Medicaid",
    state: "NY",
    cpt: "90853",
    modifiers: [],
    rateCents: 3_750,
  },
  {
    payerCategory: "commercial",
    payerName: "Generic Commercial",
    cpt: "90791",
    modifiers: [],
    rateCents: 20_000,
  },
  {
    payerCategory: "commercial",
    payerName: "Generic Commercial",
    cpt: "90832",
    modifiers: [],
    rateCents: 9_000,
  },
  {
    payerCategory: "commercial",
    payerName: "Generic Commercial",
    cpt: "90834",
    modifiers: [],
    rateCents: 12_500,
  },
  {
    payerCategory: "commercial",
    payerName: "Generic Commercial",
    cpt: "90837",
    modifiers: [],
    rateCents: 16_500,
  },
  {
    payerCategory: "commercial",
    payerName: "Generic Commercial",
    cpt: "90846",
    modifiers: [],
    rateCents: 12_000,
  },
  {
    payerCategory: "commercial",
    payerName: "Generic Commercial",
    cpt: "90847",
    modifiers: [],
    rateCents: 14_000,
  },
  {
    payerCategory: "commercial",
    payerName: "Generic Commercial",
    cpt: "90853",
    modifiers: [],
    rateCents: 5_000,
  },
];

function isStaff(role: AppRole) {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

async function getAppUser(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

async function requireStaff(ctx: QueryCtx | MutationCtx, clerkUserId: string) {
  const actor = await getAppUser(ctx, clerkUserId);
  if (!actor || actor.deletedAt || !isStaff(actor.role as AppRole)) {
    throw new ConvexError("Not authorized.");
  }
  return actor;
}

function normalizeModifiers(modifiers: string[]) {
  return modifiers
    .map((modifier) => modifier.trim().toUpperCase().slice(0, 8))
    .filter(Boolean)
    .sort();
}

function sameModifiers(a: string[], b: string[]) {
  const left = normalizeModifiers(a);
  const right = normalizeModifiers(b);
  return (
    left.length === right.length &&
    left.every((modifier, idx) => modifier === right[idx])
  );
}

function rateScore(args: {
  rate: {
    payerName?: string;
    state?: string;
    modifiers: string[];
  };
  payerName?: string;
  state?: string;
  modifiers: string[];
}) {
  if (!sameModifiers(args.rate.modifiers, args.modifiers)) return -1;

  let score = 1;
  if (args.payerName && args.rate.payerName === args.payerName) score += 8;
  if (!args.payerName && !args.rate.payerName) score += 2;
  if (args.state && args.rate.state === args.state) score += 4;
  if (!args.state && !args.rate.state) score += 1;
  return score;
}

export const findRateForCharge = query({
  args: {
    payerCategory,
    cpt: v.string(),
    modifiers: v.optional(v.array(v.string())),
    payerName: v.optional(v.string()),
    state: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const cpt = args.cpt.trim().slice(0, 20);
    if (!cpt) return null;

    const rows = await ctx.db
      .query("feeScheduleRates")
      .withIndex("by_lookup", (q) =>
        q
          .eq("payerCategory", args.payerCategory)
          .eq("cpt", cpt)
          .eq("status", "active"),
      )
      .collect();
    const modifiers = normalizeModifiers(args.modifiers ?? []);
    const payerName = args.payerName?.trim().slice(0, 80);
    const state = args.state?.trim().toUpperCase().slice(0, 8);

    const ranked = rows
      .map((rate) => ({
        rate,
        score: rateScore({
          rate,
          payerName,
          state,
          modifiers,
        }),
      }))
      .filter((entry) => entry.score >= 0)
      .sort((a, b) => b.score - a.score || b.rate.updatedAt - a.rate.updatedAt);

    return ranked[0]?.rate ?? null;
  },
});

export const seedDefaultFeeScheduleRates = mutation({
  args: { actorClerkUserId: v.string() },
  handler: async (ctx, args) => {
    await requireStaff(ctx, args.actorClerkUserId);

    const now = Date.now();
    let inserted = 0;
    let updated = 0;

    for (const rate of defaultRates) {
      const existing = (
        await ctx.db
          .query("feeScheduleRates")
          .withIndex("by_lookup", (q) =>
            q
              .eq("payerCategory", rate.payerCategory)
              .eq("cpt", rate.cpt)
              .eq("status", "active"),
          )
          .collect()
      ).find(
        (row) =>
          row.payerName === rate.payerName &&
          row.state === rate.state &&
          sameModifiers(row.modifiers, rate.modifiers),
      );

      if (existing) {
        await ctx.db.patch(existing._id, {
          rateCents: rate.rateCents,
          updatedAt: now,
        });
        updated += 1;
      } else {
        await ctx.db.insert("feeScheduleRates", {
          ...rate,
          modifiers: normalizeModifiers(rate.modifiers),
          status: "active",
          createdAt: now,
          updatedAt: now,
        });
        inserted += 1;
      }
    }

    return { inserted, updated };
  },
});
