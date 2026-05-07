"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { requireRole } from "@/lib/auth/server";

function toStringValue(raw: FormDataEntryValue | null) {
  return typeof raw === "string" && raw.trim().length > 0
    ? raw.trim()
    : undefined;
}

export async function initiateMandatoryReport(formData: FormData) {
  const { userId } = await auth();
  if (!userId) throw new Error("You must be signed in.");
  await requireRole(["therapist", "supervisor", "admin"]);

  const patientId = toStringValue(formData.get("patientId"));
  const reportType = toStringValue(formData.get("reportType"));
  const sessionId = toStringValue(formData.get("sessionId"));
  if (!patientId || !reportType) throw new Error("Missing required fields.");

  const convex = getConvexServerClient();
  const created = await convex.mutation(api.mandatoryReports.initiate, {
    actorClerkUserId: userId,
    patientId: patientId as Id<"patients">,
    reportType: reportType as "child_abuse" | "elder_abuse" | "duty_to_warn",
    sessionId: sessionId ? (sessionId as Id<"sessions">) : undefined,
  });

  revalidatePath(`/staff/patients/${patientId}`);
  redirect(`/staff/reports/mandatory/${String(created.reportId)}`);
}
