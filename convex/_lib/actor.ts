import { ConvexError, v } from "convex/values";

import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

export type AppRole = "patient" | "therapist" | "supervisor" | "admin";

export const appRole = v.union(
  v.literal("patient"),
  v.literal("therapist"),
  v.literal("supervisor"),
  v.literal("admin"),
);

export const actorArgs = {
  actorClerkUserId: v.string(),
  devRole: v.optional(appRole),
};

export function isStaffRole(role: AppRole) {
  return role === "therapist" || role === "supervisor" || role === "admin";
}

export function isPrivilegedStaffRole(role: AppRole) {
  return role === "supervisor" || role === "admin";
}

export async function getAppUser(
  ctx: QueryCtx | MutationCtx,
  clerkUserId: string,
) {
  return await ctx.db
    .query("appUsers")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
}

async function getTherapistIdForUser(
  ctx: QueryCtx | MutationCtx,
  clerkUserId: string,
  email?: string,
): Promise<Id<"therapists"> | null> {
  const byClerk = await ctx.db
    .query("therapists")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
  if (byClerk) return byClerk._id;

  if (!email) return null;
  const byEmail = await ctx.db
    .query("therapists")
    .withIndex("by_email", (q) => q.eq("email", email))
    .unique();
  return byEmail?._id ?? null;
}

async function getPatientIdForUser(
  ctx: QueryCtx | MutationCtx,
  clerkUserId: string,
  email?: string,
): Promise<Id<"patients"> | null> {
  const byClerk = await ctx.db
    .query("patients")
    .withIndex("by_clerk_user_id", (q) => q.eq("clerkUserId", clerkUserId))
    .unique();
  if (byClerk) return byClerk._id;

  if (!email) return null;
  const byEmail = (
    await ctx.db
      .query("patients")
      .filter((q) => q.eq(q.field("email"), email))
      .take(1)
  )[0];
  return byEmail?._id ?? null;
}

export async function resolveActor(
  ctx: QueryCtx | MutationCtx,
  args: { actorClerkUserId: string; devRole?: AppRole },
) {
  const appUser = await getAppUser(ctx, args.actorClerkUserId);
  if (!appUser || appUser.deletedAt) {
    return null;
  }

  const role = (args.devRole ?? appUser.role) as AppRole;
  const therapistId = isStaffRole(role)
    ? await getTherapistIdForUser(ctx, appUser.clerkUserId, appUser.email)
    : null;
  const patientId = await getPatientIdForUser(
    ctx,
    appUser.clerkUserId,
    appUser.email,
  );

  return {
    appUser,
    clerkUserId: appUser.clerkUserId,
    email: appUser.email,
    role,
    isStaff: isStaffRole(role),
    isPrivilegedStaff: isPrivilegedStaffRole(role),
    therapistId,
    patientId,
  };
}

export async function requireActor(
  ctx: QueryCtx | MutationCtx,
  args: { actorClerkUserId: string; devRole?: AppRole },
) {
  const actor = await resolveActor(ctx, args);
  if (!actor) throw new ConvexError("Not authorized.");
  return actor;
}
