"use server";

import { revalidatePath } from "next/cache";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { requireRole } from "@/lib/auth/server";

export async function syncGoogleReviewsNow() {
  await requireRole("admin");
  await getConvexServerClient().action(api.marketingBot.syncNow, {});
  revalidatePath("/admin/marketing/reviews");
}

export async function seedMockReviews() {
  await requireRole("admin");
  await getConvexServerClient().mutation(api.marketingBot.seedMockReviews, {});
  revalidatePath("/admin/marketing/reviews");
}

export async function markReviewSeen(formData: FormData) {
  await requireRole("admin");
  const reviewDocId = formData.get("reviewDocId");
  if (typeof reviewDocId !== "string") throw new Error("Missing review.");
  await getConvexServerClient().mutation(api.marketingBot.markAdminSeen, {
    reviewDocId: reviewDocId as unknown as Id<"googleReviews">,
  });
  revalidatePath("/admin/marketing/reviews");
}

export async function draftResponse(formData: FormData) {
  await requireRole("admin");
  const reviewDocId = formData.get("reviewDocId");
  const tone = formData.get("tone");
  if (typeof reviewDocId !== "string") throw new Error("Missing review.");
  if (
    tone !== "calm_professional" &&
    tone !== "warm_apologetic" &&
    tone !== "brief_neutral"
  ) {
    throw new Error("Invalid tone.");
  }

  await getConvexServerClient().mutation(api.marketingBot.draftResponse, {
    reviewDocId: reviewDocId as unknown as Id<"googleReviews">,
    tone,
  });
  revalidatePath("/admin/marketing/reviews");
}
