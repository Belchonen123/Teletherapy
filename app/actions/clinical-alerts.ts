"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";

import { api } from "@/convex/_generated/api";
import { type Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { requireRole } from "@/lib/auth/server";

export async function recordClinicalContact(formData: FormData) {
  await requireRole(["therapist", "supervisor", "admin"]);

  const { userId } = await auth();
  const alertId = formData.get("alertId");
  const contactMethod = formData.get("contactMethod");
  const notes = formData.get("notes");

  if (!userId || typeof alertId !== "string") {
    throw new Error("Missing alert.");
  }

  const allowedMethods = ["phone", "sms", "video", "in_person", "other"];

  if (
    typeof contactMethod !== "string" ||
    !allowedMethods.includes(contactMethod)
  ) {
    throw new Error("Choose a contact method.");
  }

  await getConvexServerClient().mutation(api.screenings.recordClinicalContact, {
    alertId: alertId as Id<"clinicalAlerts">,
    recordedByClerkUserId: userId,
    contactMethod: contactMethod as
      | "phone"
      | "sms"
      | "video"
      | "in_person"
      | "other",
    contactedAt: Date.now(),
    notes: typeof notes === "string" && notes.trim() ? notes.trim() : undefined,
  });

  revalidatePath("/dashboard");
}
