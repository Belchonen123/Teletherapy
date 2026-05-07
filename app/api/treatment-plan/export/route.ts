import { auth, currentUser } from "@clerk/nextjs/server";
import { z } from "zod";

import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { buildTreatmentPlanPdf } from "@/lib/treatment-plan-pdf";
import { getConvexServerClient } from "@/lib/convex-server";

export const runtime = "nodejs";

const schema = z.object({
  planId: z.string().min(1),
  patientId: z.string().min(1),
});

export async function GET(request: Request) {
  const { userId } = await auth();
  if (!userId) return new Response("Unauthorized", { status: 401 });

  const url = new URL(request.url);
  const parsed = schema.safeParse({
    planId: url.searchParams.get("planId"),
    patientId: url.searchParams.get("patientId"),
  });
  if (!parsed.success) return new Response("Bad request", { status: 400 });

  const user = await currentUser();
  const client = getConvexServerClient();

  const data = await client.query(api.treatmentPlans.getActivePlanForPatient, {
    actorClerkUserId: userId,
    patientId: parsed.data.patientId as Id<"patients">,
  });

  const plan = data?.plan;
  if (!plan || String(plan._id) !== parsed.data.planId) {
    return new Response("Not found", { status: 404 });
  }

  const pdfBytes = await buildTreatmentPlanPdf({
    title: plan.title,
    versionLabel: `v${plan.version}`,
    patientLabel: parsed.data.patientId,
    therapistLabel: user?.fullName ?? "Therapist",
    effectiveAtIso: new Date(plan.effectiveAt ?? plan.createdAt).toISOString(),
    nextReviewDueIso: plan.nextReviewDueAt
      ? new Date(plan.nextReviewDueAt).toISOString()
      : undefined,
    summary: plan.summary ?? "",
    diagnoses: plan.diagnoses ?? [],
    goals: (data?.goals ?? []).map((g: Doc<"treatmentPlanGoals">) => ({
      title: g.title,
      measure: g.measure ?? undefined,
      baseline: g.baseline ?? undefined,
      target: g.target ?? undefined,
      targetDateIso: g.targetDate
        ? new Date(g.targetDate).toISOString()
        : undefined,
      modalities: g.modalities ?? undefined,
      frequency: g.frequency ?? undefined,
    })),
    signedName: "Unsigned",
    signedAtIso: new Date().toISOString(),
    ipAddress: "n/a",
  });

  return new Response(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename=\"treatment-plan-v${plan.version}.pdf\"`,
    },
  });
}
