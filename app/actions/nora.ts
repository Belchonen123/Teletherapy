"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { requireRole } from "@/lib/auth/server";

function requiredString(value: FormDataEntryValue | null) {
  if (typeof value !== "string" || !value) {
    throw new Error("Missing required id.");
  }
  return value;
}

function patientId(value: FormDataEntryValue | null) {
  return requiredString(value) as Id<"patients">;
}

function therapistId(value: FormDataEntryValue | null) {
  return requiredString(value) as Id<"therapists">;
}

export async function rankNoraMatches(formData: FormData) {
  await requireRole(["therapist", "supervisor", "admin"], "/account");
  const { userId } = await auth();
  if (!userId) throw new Error("Missing user.");

  await getConvexServerClient().mutation(api.nora.rankTherapistsForPatient, {
    actorClerkUserId: userId,
    patientId: patientId(formData.get("patientId")),
    specialty: stringOrUndefined(formData.get("specialty")),
    language: stringOrUndefined(formData.get("language")),
    insurance: stringOrUndefined(formData.get("insurance")),
    limit: 8,
  });

  revalidatePath("/staff/nora");
  revalidatePath("/staff/matching");
  revalidatePath("/staff/agent-inbox");
}

export async function bookNoraSandboxVisit(formData: FormData) {
  await requireRole(["therapist", "supervisor", "admin"], "/account");
  const { userId } = await auth();
  if (!userId) throw new Error("Missing user.");

  const startRaw = stringOrUndefined(formData.get("startUtcMs"));
  const startUtcMs = startRaw ? Number(startRaw) : undefined;
  const visitType = formData.get("visitType");
  const modality = formData.get("modality");

  await getConvexServerClient().mutation(api.nora.bookSandboxVisit, {
    actorClerkUserId: userId,
    patientId: patientId(formData.get("patientId")),
    therapistId: therapistId(formData.get("therapistId")),
    visitType:
      visitType === "initial" ||
      visitType === "family" ||
      visitType === "group"
        ? visitType
        : "individual",
    modality: modality === "in_person" ? "in_person" : "telehealth",
    startUtcMs:
      typeof startUtcMs === "number" && Number.isFinite(startUtcMs)
        ? startUtcMs
        : undefined,
    durationMinutes: 50,
  });

  revalidatePath("/staff/nora");
  revalidatePath("/staff/schedule");
  revalidatePath("/staff/agent-inbox");
}

function stringOrUndefined(value: FormDataEntryValue | null) {
  return typeof value === "string" && value.trim()
    ? value.trim()
    : undefined;
}
