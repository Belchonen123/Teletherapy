import { auth } from "@clerk/nextjs/server";
import { z } from "zod";

import { api } from "@/convex/_generated/api";
import { decryptField } from "@/lib/field-encryption";
import { getActivePatientIdFromCookies } from "@/lib/patient-context-server";
import {
  consentFormTypes,
  findConsentForm,
  type ConsentFormType,
} from "@/lib/consent-forms";
import { getConvexServerClient } from "@/lib/convex-server";

const skipSchema = z.object({
  formType: z.enum(consentFormTypes),
});

function patientState(patient: Record<string, unknown> | null) {
  return (
    decryptField(patient?.encryptedStateOfResidence as string | undefined) ??
    "your state"
  );
}

export async function POST(request: Request) {
  const { userId } = await auth();

  if (!userId) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = skipSchema.safeParse(await request.json());

  if (!parsed.success) {
    return Response.json({ error: "Invalid consent form." }, { status: 400 });
  }

  const client = getConvexServerClient();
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

  await client.mutation(api.consents.recordSkipped, {
    actorClerkUserId: userId,
    targetPatientId,
    formType: form.type as ConsentFormType,
    formVersion: form.version,
    title: form.title,
  });

  return Response.json({
    ok: true,
    chartFlag: "signature_needed",
    formType: form.type as ConsentFormType,
  });
}
