"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { requireRole } from "@/lib/auth/server";

type GoalStatus = "in_progress" | "achieved" | "modified" | "discontinued";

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

export async function createDraftTreatmentPlan(formData: FormData) {
  const { userId } = await auth();
  if (!userId) throw new Error("You must be signed in.");
  await requireRole(["therapist", "supervisor", "admin"]);

  const patientId = toStringValue(formData.get("patientId"));
  if (!patientId) throw new Error("Missing patient id.");

  await getConvexServerClient().mutation(api.treatmentPlans.createDraftPlan, {
    actorClerkUserId: userId,
    patientId: patientId as Id<"patients">,
    title: toStringValue(formData.get("title")),
  });

  revalidatePath(`/staff/patients/${patientId}/treatment-plan`);
}

export async function updateTreatmentPlan(formData: FormData) {
  const { userId } = await auth();
  if (!userId) throw new Error("You must be signed in.");
  await requireRole(["therapist", "supervisor", "admin"]);

  const patientId = toStringValue(formData.get("patientId"));
  const planId = toStringValue(formData.get("planId"));
  if (!patientId || !planId) throw new Error("Missing identifiers.");

  const nextReviewDays = toNumberValue(formData.get("reviewDays"));
  const nextReviewDueAt =
    typeof nextReviewDays === "number"
      ? Date.now() + nextReviewDays * 24 * 60 * 60 * 1000
      : undefined;

  const diagnosesRaw = toStringValue(formData.get("diagnoses"));
  const diagnoses = diagnosesRaw
    ? diagnosesRaw
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean)
        .slice(0, 12)
    : undefined;

  await getConvexServerClient().mutation(api.treatmentPlans.updatePlan, {
    actorClerkUserId: userId,
    planId: planId as Id<"treatmentPlans">,
    title: toStringValue(formData.get("title")),
    summary: toStringValue(formData.get("summary")),
    diagnoses,
    nextReviewDueAt,
    requiresPatientAcknowledgment:
      typeof formData.get("requiresPatientAck") === "string"
        ? formData.get("requiresPatientAck") === "on"
        : undefined,
  });

  revalidatePath(`/staff/patients/${patientId}/treatment-plan`);
}

export async function addTreatmentGoal(formData: FormData) {
  const { userId } = await auth();
  if (!userId) throw new Error("You must be signed in.");
  await requireRole(["therapist", "supervisor", "admin"]);

  const patientId = toStringValue(formData.get("patientId"));
  const planId = toStringValue(formData.get("planId"));
  const title = toStringValue(formData.get("title"));
  if (!patientId || !planId || !title) throw new Error("Missing goal details.");

  const targetDateRaw = toStringValue(formData.get("targetDate"));
  const targetDate = targetDateRaw ? Date.parse(targetDateRaw) : undefined;

  const modalitiesRaw = toStringValue(formData.get("modalities"));
  const modalities = modalitiesRaw
    ? modalitiesRaw
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean)
        .slice(0, 8)
    : [];

  await getConvexServerClient().mutation(api.treatmentPlans.addGoal, {
    actorClerkUserId: userId,
    planId: planId as Id<"treatmentPlans">,
    title,
    measure: toStringValue(formData.get("measure")),
    baseline: toStringValue(formData.get("baseline")),
    target: toStringValue(formData.get("target")),
    targetDate: Number.isFinite(targetDate as number)
      ? (targetDate as number)
      : undefined,
    modalities,
    frequency: toStringValue(formData.get("frequency")),
  });

  revalidatePath(`/staff/patients/${patientId}/treatment-plan`);
}

export async function updateTreatmentGoal(formData: FormData) {
  const { userId } = await auth();
  if (!userId) throw new Error("You must be signed in.");
  await requireRole(["therapist", "supervisor", "admin"]);

  const patientId = toStringValue(formData.get("patientId"));
  const goalId = toStringValue(formData.get("goalId"));
  if (!patientId || !goalId) throw new Error("Missing goal identifiers.");

  const status = toStringValue(formData.get("status"));
  const allowed = new Set<GoalStatus>([
    "in_progress",
    "achieved",
    "modified",
    "discontinued",
  ]);
  const statusValue: GoalStatus | undefined =
    status && allowed.has(status as GoalStatus)
      ? (status as GoalStatus)
      : undefined;

  await getConvexServerClient().mutation(api.treatmentPlans.updateGoal, {
    actorClerkUserId: userId,
    goalId: goalId as Id<"treatmentPlanGoals">,
    title: toStringValue(formData.get("title")),
    measure: toStringValue(formData.get("measure")),
    baseline: toStringValue(formData.get("baseline")),
    target: toStringValue(formData.get("target")),
    frequency: toStringValue(formData.get("frequency")),
    status: statusValue,
    statusReason: toStringValue(formData.get("statusReason")),
  });

  revalidatePath(`/staff/patients/${patientId}/treatment-plan`);
}

export async function publishTreatmentPlan(formData: FormData) {
  const { userId } = await auth();
  if (!userId) throw new Error("You must be signed in.");
  await requireRole(["therapist", "supervisor", "admin"]);

  const patientId = toStringValue(formData.get("patientId"));
  const planId = toStringValue(formData.get("planId"));
  if (!patientId || !planId) throw new Error("Missing identifiers.");

  await getConvexServerClient().mutation(api.treatmentPlans.publishPlan, {
    actorClerkUserId: userId,
    planId: planId as Id<"treatmentPlans">,
  });

  revalidatePath(`/staff/patients/${patientId}/treatment-plan`);
}
