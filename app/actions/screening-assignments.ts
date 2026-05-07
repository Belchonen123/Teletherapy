"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";

import { api } from "@/convex/_generated/api";
import { type Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { requireRole } from "@/lib/auth/server";

export async function assignGad7ToPatient(formData: FormData) {
  await requireRole("admin");

  const { userId } = await auth();
  const patientId = formData.get("patientId");
  const reason = formData.get("reason");

  if (!userId || typeof patientId !== "string") {
    throw new Error("Missing assignment details.");
  }

  await getConvexServerClient().mutation(api.screenings.assignScreening, {
    patientId: patientId as Id<"patients">,
    screeningType: "gad7",
    assignedByClerkUserId: userId,
    reason:
      typeof reason === "string" && reason.trim() ? reason.trim() : undefined,
  });

  revalidatePath(`/admin/patients/${patientId}`);
  revalidatePath("/admin/patients");
}
