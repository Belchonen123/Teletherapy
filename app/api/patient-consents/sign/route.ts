import { auth, currentUser } from "@clerk/nextjs/server";
import { Resend } from "resend";
import { z } from "zod";

import { api } from "@/convex/_generated/api";
import { type Id } from "@/convex/_generated/dataModel";
import { buildConsentPdf } from "@/lib/consent-pdf";
import { decryptField } from "@/lib/field-encryption";
import { getActivePatientIdFromCookies } from "@/lib/patient-context-server";
import {
  consentFormTypes,
  findConsentForm,
  type ConsentFormType,
} from "@/lib/consent-forms";
import { getConvexServerClient } from "@/lib/convex-server";

export const runtime = "nodejs";

const signSchema = z.object({
  formType: z.enum(consentFormTypes),
  signedName: z.string().trim().min(2).max(160),
  signatureDataUrl: z.string().startsWith("data:image/png;base64,"),
});

function clientIp(request: Request) {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    request.headers.get("x-real-ip") ??
    "local"
  );
}

function patientState(patient: Record<string, unknown> | null) {
  return (
    decryptField(patient?.encryptedStateOfResidence as string | undefined) ??
    "your state"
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

  if (!upload.ok) {
    throw new Error("Signed PDF upload failed.");
  }

  const body = (await upload.json()) as { storageId: string };

  return body.storageId as Id<"_storage">;
}

async function sendPatientCopy(args: {
  to?: string;
  title: string;
  pdfBytes: Uint8Array;
}) {
  const resendApiKey = process.env.RESEND_API_KEY;
  const fromEmail =
    process.env.CONSENT_COPY_FROM_EMAIL ??
    process.env.DEMO_REQUEST_FROM_EMAIL ??
    "Teletherapy <onboarding@resend.dev>";

  if (!resendApiKey || !args.to) {
    return { status: "skipped" as const };
  }

  const resend = new Resend(resendApiKey);

  await resend.emails.send({
    from: fromEmail,
    to: args.to,
    subject: `Signed copy: ${args.title}`,
    html: `
      <p>Your signed ${args.title} is attached.</p>
      <p>Please keep this copy for your records. Do not reply with clinical information by email.</p>
    `,
    attachments: [
      {
        filename: `${args.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.pdf`,
        content: Buffer.from(args.pdfBytes),
      },
    ],
  });

  return { status: "sent" as const };
}

export async function POST(request: Request) {
  const { userId } = await auth();

  if (!userId) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = signSchema.safeParse(await request.json());

  if (!parsed.success) {
    return Response.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid signature." },
      { status: 400 },
    );
  }

  const client = getConvexServerClient();
  const user = await currentUser();
  const targetPatientId = await getActivePatientIdFromCookies();
  const context = await client.query(api.patients.getPatientByContext, {
    actorClerkUserId: userId,
    activePatientId: targetPatientId,
  });
  const form = findConsentForm(
    parsed.data.formType as ConsentFormType,
    patientState(context?.patient as Record<string, unknown> | null),
  );

  if (!form) {
    return Response.json({ error: "Consent form not found." }, { status: 404 });
  }

  const signedAt = new Date();
  const ipAddress = clientIp(request);
  const pdfBytes = await buildConsentPdf({
    title: form.title,
    version: form.version,
    body: form.body,
    signedName: parsed.data.signedName,
    signedAt,
    ipAddress,
    signatureDataUrl: parsed.data.signatureDataUrl,
  });
  const storageId = await uploadPdf(pdfBytes);
  let emailDeliveryStatus: "sent" | "skipped" | "failed" = "skipped";
  let emailDeliveryError: string | undefined;

  try {
    const result = await sendPatientCopy({
      to: user?.primaryEmailAddress?.emailAddress,
      title: form.title,
      pdfBytes,
    });
    emailDeliveryStatus = result.status;
  } catch (error) {
    emailDeliveryStatus = "failed";
    emailDeliveryError =
      error instanceof Error ? error.message : "Consent email failed.";
  }

  await client.mutation(api.consents.recordSigned, {
    actorClerkUserId: userId,
    targetPatientId,
    formType: form.type as ConsentFormType,
    formVersion: form.version,
    title: form.title,
    pdfStorageId: storageId,
    signedName: parsed.data.signedName,
    signedAt: signedAt.getTime(),
    ipAddress,
    emailDeliveryStatus,
    emailDeliveryError,
  });

  return Response.json({
    ok: true,
    emailDeliveryStatus,
    formType: form.type as ConsentFormType,
  });
}
