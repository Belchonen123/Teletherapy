"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { requireRole } from "@/lib/auth/server";

export async function setTherapistMatchOverride(formData: FormData) {
  const { userId } = await auth();
  if (!userId) {
    throw new Error("You must be signed in.");
  }

  await requireRole(["therapist", "supervisor", "admin"]);

  const patientId = formData.get("patientId");
  const therapistId = formData.get("therapistId");
  const reason = formData.get("reason");

  if (typeof patientId !== "string" || typeof therapistId !== "string") {
    throw new Error("Missing patient or therapist id.");
  }

  await getConvexServerClient().mutation(api.matching.setOverride, {
    actorClerkUserId: userId,
    patientId: patientId as Id<"patients">,
    therapistId: therapistId as Id<"therapists">,
    reason: typeof reason === "string" ? reason : undefined,
    active: true,
  });

  revalidatePath("/staff/matching");
}

