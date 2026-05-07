"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { getActivePatientIdFromCookies } from "@/lib/patient-context-server";
import { requireRole } from "@/lib/auth/server";

export async function cancelSeriesAction(formData: FormData) {
  const { userId } = await auth();
  if (!userId) throw new Error("You must be signed in.");
  await requireRole(["patient", "therapist", "supervisor", "admin"]);

  const seriesId = formData.get("seriesId");
  if (typeof seriesId !== "string" || seriesId.length === 0) {
    throw new Error("Series is missing.");
  }

  await getConvexServerClient().mutation(api.recurring.cancelSeries, {
    actorClerkUserId: userId,
    seriesId,
    scope: "all",
  });

  revalidatePath("/patient/appointments");
}

export async function cancelOccurrenceAction(formData: FormData) {
  const { userId } = await auth();
  if (!userId) throw new Error("You must be signed in.");
  await requireRole(["patient", "therapist", "supervisor", "admin"]);

  const appointmentId = formData.get("appointmentId");
  const seriesId = formData.get("seriesId");

  if (typeof appointmentId !== "string" || appointmentId.length === 0) {
    throw new Error("Appointment is missing.");
  }

  if (typeof seriesId === "string" && seriesId.length > 0) {
    await getConvexServerClient().mutation(api.recurring.cancelSeries, {
      actorClerkUserId: userId,
      seriesId,
      scope: "one",
      appointmentId: appointmentId as Id<"appointments">,
    });
  } else {
    await getConvexServerClient().mutation(api.bookings.cancelAppointment, {
      actorClerkUserId: userId,
      targetPatientId: await getActivePatientIdFromCookies(),
      appointmentId: appointmentId as Id<"appointments">,
    });
  }

  revalidatePath("/patient/appointments");
}

