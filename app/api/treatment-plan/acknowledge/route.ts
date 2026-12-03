import { auth, currentUser } from "@clerk/nextjs/server";
import { z } from "zod";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { buildTreatmentPlanPdf } from "@/lib/treatment-plan-pdf";
import { getActivePatientIdFromCookies } from "@/lib/patient-context-server";
import { getConvexServerClient } from "@/lib/convex-server";

export const runtime = "nodejs";

const acknowledgeSchema = z.object({
  planId: z.string().min(1),
  signedName: z.string().trim().min(2).max(160),
  signatureDataUrl: z.string().startsWith("data:image/png;base64,"),
});

type PortalTreatmentGoal = {
  title: string;
  measure?: string;
  baseline?: string;
  target?: string;
  targetDate?: number;
  modalities?: string[];
  frequency?: string;
};

function clientIp(request: Request) {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    request.headers.get("x-real-ip") ??
    "local"
  );
}

async function uploadPdf(bytes: Uint8Array): Promise<Id<"_storage">> {
  const client = getConvexServerClient();
  const uploadUrl = await client.mutation(api.files.generateUploadUrl, {});
  const upload = await fetch(uploadUrl, {
    method: "POST",
    headers: { "Content-Type": "application/pdf" },
    body: Buffer.from(bytes),
  });

  if (!upload.ok) throw new Error("Treatment plan PDF upload failed.");
  const body = (await upload.json()) as { storageId: string };
  return body.storageId as Id<"_storage">;
}

export async function POST(request: Request) {
  const { userId } = await auth();
  if (!userId) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = acknowledgeSchema.safeParse(await request.json());
  if (!parsed.success) {
    return Response.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid signature." },
      { status: 400 },
    );
  }

  const client = getConvexServerClient();
  const patientId = await getActivePatientIdFromCookies();
  if (!patientId)
    return Response.json({ error: "Missing patient context" }, { status: 400 });
  const user = await currentUser();
  const planId = parsed.data.planId as Id<"treatmentPlans">;

  const portal = await client.query(
    api.treatmentPlans.getActivePlanForPatientPortal,
    {
      actorClerkUserId: userId,
      patientId,
    },
  );

  if (!portal?.plan || portal.plan._id !== planId) {
    return Response.json(
      { error: "Treatment plan not found." },
      { status: 404 },
    );
  }

  const signedAt = new Date();
  const ipAddress = clientIp(request);
  const patientLabel = user?.fullName ?? "Patient";
  const therapistLabel = "Therapist";

  const pdfBytes = await buildTreatmentPlanPdf({
    title: portal.plan.title,
    versionLabel: `v${portal.plan.version}`,
    patientLabel,
    therapistLabel,
    effectiveAtIso: new Date(
      portal.plan.effectiveAt ?? portal.plan.createdAt,
    ).toISOString(),
    nextReviewDueIso: portal.plan.nextReviewDueAt
      ? new Date(portal.plan.nextReviewDueAt).toISOString()
      : undefined,
    summary: portal.plan.summary ?? "",
    diagnoses: portal.plan.diagnoses ?? [],
    goals: (portal.goals as PortalTreatmentGoal[]).map((g) => ({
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
    signedName: parsed.data.signedName,
    signedAtIso: signedAt.toISOString(),
    ipAddress,
    signatureDataUrl: parsed.data.signatureDataUrl,
  });

  const storageId = await uploadPdf(pdfBytes);

  const fileAssetId = (await client.mutation(api.files.attachStoredFile, {
    storageId,
    ownerType: "patient",
    ownerId: patientId,
    fileKind: "treatment_plan",
    displayName: `${portal.plan.title} v${portal.plan.version} (acknowledged)`,
    contentType: "application/pdf",
  })) as Id<"fileAssets">;

  await client.mutation(api.treatmentPlans.recordPatientAcknowledgment, {
    actorClerkUserId: userId,
    patientId,
    planId,
    signedName: parsed.data.signedName,
    ipAddress,
    pdfStorageId: storageId,
    fileAssetId,
    signedAt: signedAt.getTime(),
  });

  return Response.json({ ok: true });
}
