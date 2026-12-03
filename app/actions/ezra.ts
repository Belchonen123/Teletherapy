"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { requireRole } from "@/lib/auth/server";

const scenarios = [
  "auto",
  "covered",
  "denied_member_not_found",
  "denied_plan_terminated",
  "prior_auth_required",
  "secondary_only",
  "error",
] as const;

export async function runEzraEligibilityReview(formData: FormData) {
  await requireRole(["therapist", "supervisor", "admin"], "/account");

  const { userId } = await auth();
  if (!userId) throw new Error("Missing user.");

  const patientId = formData.get("patientId");
  if (typeof patientId !== "string" || !patientId) {
    throw new Error("Missing patientId.");
  }

  const scenarioValue = formData.get("scenario");
  const scenario =
    typeof scenarioValue === "string" &&
    scenarios.includes(scenarioValue as (typeof scenarios)[number])
      ? (scenarioValue as (typeof scenarios)[number])
      : undefined;

  await getConvexServerClient().mutation(api.eligibility.runEzraSandboxReview, {
    actorClerkUserId: userId,
    patientId: patientId as Id<"patients">,
    trigger: "manual",
    scenario,
  });

  revalidatePath("/staff/ezra");
  revalidatePath("/staff/billing/eligibility");
  revalidatePath("/staff/agent-inbox");
}

export async function runEzraAuthorizationReview(formData: FormData) {
  await requireRole(["therapist", "supervisor", "admin"], "/account");

  const { userId } = await auth();
  if (!userId) throw new Error("Missing user.");

  const patientId = formData.get("patientId");
  if (typeof patientId !== "string" || !patientId) {
    throw new Error("Missing patientId.");
  }

  const serviceTypeValue = formData.get("serviceType");
  const serviceType =
    serviceTypeValue === "initial" ||
    serviceTypeValue === "individual" ||
    serviceTypeValue === "family" ||
    serviceTypeValue === "group"
      ? serviceTypeValue
      : undefined;

  await getConvexServerClient().mutation(
    api.authorizations.createEzraAuthorizationReview,
    {
      actorClerkUserId: userId,
      patientId: patientId as Id<"patients">,
      serviceType,
    },
  );

  revalidatePath("/staff/ezra");
  revalidatePath("/staff/billing/authorizations");
  revalidatePath("/staff/agent-inbox");
}
