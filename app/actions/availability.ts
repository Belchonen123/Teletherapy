"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";

import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { getDevRoleOverride, requireRole } from "@/lib/auth/server";

function toStringValue(raw: FormDataEntryValue | null) {
  return typeof raw === "string" && raw.trim().length > 0
    ? raw.trim()
    : undefined;
}

function toNumberValue(raw: FormDataEntryValue | null) {
  if (typeof raw !== "string") return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

type VisitType = "initial" | "individual" | "family" | "group";
function asVisitTypes(values: string[]) {
  const allowed = new Set<VisitType>([
    "initial",
    "individual",
    "family",
    "group",
  ]);
  return values.filter((v): v is VisitType => allowed.has(v as VisitType));
}

export async function saveWeeklyAvailabilityRule(input: {
  weekday: number;
  startMinuteLocal: number;
  endMinuteLocal: number;
  status: "available" | "blocked" | "in_person_only";
  visitTypes: string[];
}) {
  const { userId } = await auth();
  if (!userId) throw new Error("You must be signed in.");

  await requireRole(["therapist", "supervisor", "admin"]);
  const devRole = await getDevRoleOverride();

  const tz =
    Intl.DateTimeFormat().resolvedOptions().timeZone || "America/New_York";

  await getConvexServerClient().mutation(api.availability.upsertWeeklyRule, {
    actorClerkUserId: userId,
    devRole,
    timezone: tz,
    weekday: input.weekday,
    startMinuteLocal: input.startMinuteLocal,
    endMinuteLocal: input.endMinuteLocal,
    status: input.status,
    visitTypes: asVisitTypes(input.visitTypes),
  });

  revalidatePath("/staff/availability");
}

export async function updateTherapistAvailabilityPreferences(
  formData: FormData,
) {
  const { userId } = await auth();
  if (!userId) throw new Error("You must be signed in.");

  await requireRole(["therapist", "supervisor", "admin"]);
  const devRole = await getDevRoleOverride();

  await getConvexServerClient().mutation(
    api.availability.setTherapistPreferences,
    {
      actorClerkUserId: userId,
      devRole,
      timezone: toStringValue(formData.get("timezone")),
      bufferMinutes: toNumberValue(formData.get("bufferMinutes")),
    },
  );

  revalidatePath("/staff/availability");
}

export async function createAvailabilityOneOffBlock(formData: FormData) {
  const { userId } = await auth();
  if (!userId) throw new Error("You must be signed in.");

  await requireRole(["therapist", "supervisor", "admin"]);
  const devRole = await getDevRoleOverride();

  const timezone =
    toStringValue(formData.get("timezone")) ??
    Intl.DateTimeFormat().resolvedOptions().timeZone ??
    "America/New_York";
  const dateLocal = toStringValue(formData.get("dateLocal"));
  const startTimeLocal = toStringValue(formData.get("startTimeLocal"));
  const endTimeLocal = toStringValue(formData.get("endTimeLocal"));

  if (!dateLocal || !startTimeLocal || !endTimeLocal) {
    throw new Error("Missing block details.");
  }

  await getConvexServerClient().mutation(api.availability.createOneOffBlock, {
    actorClerkUserId: userId,
    devRole,
    timezone,
    dateLocal,
    startTimeLocal,
    endTimeLocal,
    note: toStringValue(formData.get("note")),
  });

  revalidatePath("/staff/availability");
}

export async function createAvailabilityVacationBlock(formData: FormData) {
  const { userId } = await auth();
  if (!userId) throw new Error("You must be signed in.");

  await requireRole(["therapist", "supervisor", "admin"]);
  const devRole = await getDevRoleOverride();

  const timezone =
    toStringValue(formData.get("timezone")) ??
    Intl.DateTimeFormat().resolvedOptions().timeZone ??
    "America/New_York";
  const startDateLocal = toStringValue(formData.get("startDateLocal"));
  const endDateLocal = toStringValue(formData.get("endDateLocal"));

  if (!startDateLocal || !endDateLocal) {
    throw new Error("Missing vacation details.");
  }

  await getConvexServerClient().mutation(api.availability.createVacationBlock, {
    actorClerkUserId: userId,
    devRole,
    timezone,
    startDateLocal,
    endDateLocal,
    note: toStringValue(formData.get("note")),
  });

  revalidatePath("/staff/availability");
}
