"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";

import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { requireRole } from "@/lib/auth/server";
import type { Id } from "@/convex/_generated/dataModel";

export async function respondToSeriesProposal(formData: FormData) {
  const { userId } = await auth();
  if (!userId) throw new Error("You must be signed in.");
  await requireRole(["patient", "therapist", "supervisor", "admin"]);

  const proposalId = formData.get("proposalId");
  const action = formData.get("action");
  if (
    typeof proposalId !== "string" ||
    (action !== "accept" && action !== "decline")
  ) {
    throw new Error("Invalid proposal action.");
  }

  await getConvexServerClient().mutation(api.recurring.respondToProposal, {
    actorClerkUserId: userId,
    proposalId,
    action,
  });

  revalidatePath("/patient/series-proposals");
  revalidatePath("/patient/appointments");
}

export async function createSeriesProposalForMyPatient(formData: FormData) {
  const { userId } = await auth();
  if (!userId) throw new Error("You must be signed in.");
  await requireRole(["therapist", "supervisor", "admin"]);

  const patientId = formData.get("patientId");
  if (typeof patientId !== "string" || patientId.length === 0) {
    throw new Error("Patient id is required.");
  }

  const weekday = Number(formData.get("weekday"));
  const timeLocal = String(formData.get("timeLocal") ?? "15:00");
  const weeks = Number(formData.get("weeks"));
  const durationMinutes = Number(formData.get("durationMinutes"));
  const visitType = String(formData.get("visitType") ?? "individual");
  const modality = String(formData.get("modality") ?? "telehealth");
  const holidayPolicy = String(formData.get("holidayPolicy") ?? "skip");
  const message = formData.get("message");

  const convex = getConvexServerClient();
  const availability = await convex.query(api.availability.listForTherapist, {
    actorClerkUserId: userId,
  });
  if (!availability) {
    throw new Error("No therapist profile is linked to this account.");
  }

  await convex.mutation(api.recurring.createProposalByTherapist, {
    actorClerkUserId: userId,
    patientId: patientId as Id<"patients">,
    therapistId: availability.therapistId,
    timezone: availability.timezone,
    weekday,
    timeLocal,
    weeks,
    durationMinutes,
    visitType: visitType as "initial" | "individual" | "family" | "group",
    modality: modality as "telehealth" | "in_person",
    holidayPolicy: holidayPolicy as "skip" | "offer_alternative",
    message: typeof message === "string" ? message : undefined,
  });

  revalidatePath("/staff/series-proposals");
}
