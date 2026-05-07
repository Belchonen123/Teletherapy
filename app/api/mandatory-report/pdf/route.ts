import { auth, currentUser } from "@clerk/nextjs/server";
import { z } from "zod";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { buildMandatoryReportPdf } from "@/lib/mandatory-report-pdf";
import {
  patientStateFromEncrypted,
  type MandatoryReportForm,
} from "@/lib/mandatory-reporting";
import { getConvexServerClient } from "@/lib/convex-server";

export const runtime = "nodejs";

const schema = z.object({
  reportId: z.string().min(1),
});

async function uploadPdf(bytes: Uint8Array): Promise<Id<"_storage">> {
  const client = getConvexServerClient();
  const uploadUrl = await client.mutation(api.files.generateUploadUrl, {});
  const upload = await fetch(uploadUrl, {
    method: "POST",
    headers: { "Content-Type": "application/pdf" },
    body: Buffer.from(bytes),
  });
  if (!upload.ok) throw new Error("PDF upload failed.");
  const body = (await upload.json()) as { storageId: string };
  return body.storageId as Id<"_storage">;
}

export async function GET(request: Request) {
  const { userId } = await auth();
  if (!userId) return new Response("Unauthorized", { status: 401 });

  const url = new URL(request.url);
  const parsed = schema.safeParse({
    reportId: url.searchParams.get("reportId"),
  });
  if (!parsed.success) return new Response("Bad request", { status: 400 });

  const client = getConvexServerClient();
  const report = await client.query(api.mandatoryReports.getForActor, {
    actorClerkUserId: userId,
    reportId: parsed.data.reportId as Id<"mandatoryReports">,
  });
  if (!report) return new Response("Not found", { status: 404 });

  const patient = await client
    .query(api.patients.getByIdForStaff, {
      actorClerkUserId: userId,
      patientId: report.patientId as Id<"patients">,
    })
    .catch(() => null);

  const state = patientStateFromEncrypted(
    patient?.patient?.encryptedStateOfResidence,
  );
  const user = await currentUser();

  const ctx = (() => {
    try {
      return JSON.parse(report.contextJson ?? "{}") as {
        transcriptSnippets?: string[];
        priorNoteRefs?: string[];
      };
    } catch {
      return {};
    }
  })();

  const form = (() => {
    try {
      return JSON.parse(report.formJson ?? "{}") as MandatoryReportForm;
    } catch {
      return { basis: "" } satisfies MandatoryReportForm;
    }
  })();

  const pdfBytes = await buildMandatoryReportPdf({
    state,
    reportType: report.reportType as
      | "child_abuse"
      | "elder_abuse"
      | "duty_to_warn",
    patientLabel:
      (patient?.patient?.displayName as string) ?? String(report.patientId),
    therapistLabel: user?.fullName ?? "Clinician",
    initiatedAtIso: new Date(report.createdAt).toISOString(),
    form,
    transcriptSnippets: ctx.transcriptSnippets ?? [],
    priorNoteRefs: ctx.priorNoteRefs ?? [],
  });

  const storageId = await uploadPdf(pdfBytes);
  const fileAssetId = (await client.mutation(api.files.attachStoredFile, {
    storageId,
    ownerType: "patient",
    ownerId: String(report.patientId),
    fileKind: "mandatory_report",
    displayName: `Mandatory report ${report.reportType} ${new Date(report.createdAt).toISOString()}`,
    contentType: "application/pdf",
  })) as Id<"fileAssets">;

  await client.mutation(api.mandatoryReports.attachPdf, {
    actorClerkUserId: userId,
    reportId: report._id as Id<"mandatoryReports">,
    pdfStorageId: storageId,
    fileAssetId,
  });

  return new Response(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'inline; filename="mandatory-report.pdf"',
    },
  });
}
