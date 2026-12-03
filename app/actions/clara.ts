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

export async function prepareClaraClaimFromNote(formData: FormData) {
  await requireRole(["therapist", "supervisor", "admin"], "/account");
  const { userId } = await auth();
  if (!userId) throw new Error("Missing user.");

  await getConvexServerClient().mutation(
    api.clara.prepareCleanClaimFromSignedNote,
    {
      actorClerkUserId: userId,
      noteId: requiredString(formData.get("noteId")) as Id<"notes">,
      payerName: stringOrUndefined(formData.get("payerName")),
    },
  );

  revalidatePath("/staff/clara");
  revalidatePath("/staff/billing");
  revalidatePath("/staff/agent-inbox");
}

export async function groupClaraBatchReadyCharges(formData: FormData) {
  await requireRole(["therapist", "supervisor", "admin"], "/account");
  const { userId } = await auth();
  if (!userId) throw new Error("Missing user.");

  const limitRaw = stringOrUndefined(formData.get("limit"));
  const limit = limitRaw ? Number(limitRaw) : undefined;
  await getConvexServerClient().mutation(api.clara.groupBatchReadyCharges, {
    actorClerkUserId: userId,
    payerName: stringOrUndefined(formData.get("payerName")),
    limit: typeof limit === "number" && Number.isFinite(limit) ? limit : 25,
  });

  revalidatePath("/staff/clara");
  revalidatePath("/staff/billing/scrub");
  revalidatePath("/staff/agent-inbox");
}

export async function calculateClaraPatientResponsibility(formData: FormData) {
  await requireRole(["therapist", "supervisor", "admin"], "/account");
  const { userId } = await auth();
  if (!userId) throw new Error("Missing user.");

  await getConvexServerClient().mutation(
    api.clara.calculateChargePatientResponsibility,
    {
      actorClerkUserId: userId,
      chargeId: requiredString(formData.get("chargeId")) as Id<"charges">,
    },
  );

  revalidatePath("/staff/clara");
}

function stringOrUndefined(value: FormDataEntryValue | null) {
  return typeof value === "string" && value.trim()
    ? value.trim()
    : undefined;
}
