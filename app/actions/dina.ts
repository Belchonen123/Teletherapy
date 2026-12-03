"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { requireRole } from "@/lib/auth/server";
import { getConvexServerClient } from "@/lib/convex-server";

function requiredString(value: FormDataEntryValue | null) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error("Missing required id.");
  }
  return value.trim();
}

export async function reviewDinaDeniedClaim(formData: FormData) {
  await requireRole(["therapist", "supervisor", "admin"], "/account");
  const { userId } = await auth();
  if (!userId) throw new Error("Missing user.");

  await getConvexServerClient().mutation(api.dina.reviewDeniedClaim, {
    actorClerkUserId: userId,
    claimId: requiredString(formData.get("claimId")) as Id<"claims">,
    createAppeal: formData.get("createAppeal") !== "false",
  });

  revalidatePath("/staff/dina");
  revalidatePath("/staff/billing/denials");
  revalidatePath("/staff/billing/appeals");
  revalidatePath("/staff/agent-inbox");
}

export async function reviewDinaAgingAr(formData: FormData) {
  await requireRole(["therapist", "supervisor", "admin"], "/account");
  const { userId } = await auth();
  if (!userId) throw new Error("Missing user.");

  const minDaysRaw = Number(formData.get("minDaysInAr"));
  const limitRaw = Number(formData.get("limit"));
  await getConvexServerClient().mutation(api.dina.reviewAgingAr, {
    actorClerkUserId: userId,
    minDaysInAr: Number.isFinite(minDaysRaw) ? minDaysRaw : 60,
    limit: Number.isFinite(limitRaw) ? limitRaw : 25,
  });

  revalidatePath("/staff/dina");
  revalidatePath("/staff/billing/ar");
  revalidatePath("/staff/agent-inbox");
}
