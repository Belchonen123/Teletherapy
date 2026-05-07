"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { requireRole } from "@/lib/auth/server";

export async function draftAuthPacket(formData: FormData) {
  await requireRole(["therapist", "supervisor", "admin"], "/account");

  const { userId } = await auth();
  if (!userId) throw new Error("Missing user.");

  const authorizationId = formData.get("authorizationId");
  if (typeof authorizationId !== "string" || !authorizationId) {
    throw new Error("Missing authorizationId.");
  }

  const submissionChannel = formData.get("submissionChannel");
  const payerPortalUrl = formData.get("payerPortalUrl");

  await getConvexServerClient().mutation(
    api.authorizationBot.draftPacketForAuthorization,
    {
      actorClerkUserId: userId,
      authorizationId: authorizationId as Id<"authorizations">,
      submissionChannel:
        submissionChannel === "fax" ||
        submissionChannel === "portal" ||
        submissionChannel === "manual"
          ? submissionChannel
          : undefined,
      payerPortalUrl:
        typeof payerPortalUrl === "string" ? payerPortalUrl : undefined,
    },
  );

  revalidatePath("/staff/billing/authorizations/bot");
}
