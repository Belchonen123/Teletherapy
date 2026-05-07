"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { requireRole } from "@/lib/auth/server";
import { getActivePatientIdFromCookies } from "@/lib/patient-context-server";

export async function recordTherapistBookingSelection(formData: FormData) {
  const { userId } = await auth();
  if (!userId) {
    throw new Error("You must be signed in.");
  }

  await requireRole(["patient", "therapist", "supervisor", "admin"]);

  const therapistId = formData.get("therapistId");
  if (typeof therapistId !== "string" || therapistId.length === 0) {
    throw new Error("Therapist is missing.");
  }

  const source = formData.get("source");

  await getConvexServerClient().mutation(api.matching.recordSelection, {
    actorClerkUserId: userId,
    targetPatientId: await getActivePatientIdFromCookies(),
    therapistId: therapistId as Id<"therapists">,
    source: typeof source === "string" ? source : undefined,
  });

  revalidatePath("/patient/matches");
}

