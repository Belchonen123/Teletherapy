import { auth, currentUser } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

import { api } from "@/convex/_generated/api";
import { decryptField } from "@/lib/field-encryption";
import { getConsentForms } from "@/lib/consent-forms";
import { getConvexServerClient } from "@/lib/convex-server";
import { getActivePatientIdFromCookies } from "@/lib/patient-context-server";

function patientState(patient: Record<string, unknown> | null) {
  return (
    decryptField(patient?.encryptedStateOfResidence as string | undefined) ??
    "your state"
  );
}

function patientConsentContext(patient: Record<string, unknown> | null) {
  const stateOfResidence =
    decryptField(patient?.encryptedStateOfResidence as string | undefined) ??
    "your state";

  return {
    stateOfResidence,
    isMinor: Boolean(patient?.isMinor),
    minorCanClaimFromAge: patient?.minorCanClaimFromAge as number | undefined,
  };
}

export async function GET() {
  const { userId } = await auth();

  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = await currentUser();
  const client = getConvexServerClient();
  const targetPatientId = await getActivePatientIdFromCookies();
  const context = await client.query(api.patients.getPatientByContext, {
    actorClerkUserId: userId,
    activePatientId: targetPatientId,
  });
  const patient = context?.patient;
  const consents = await client.query(api.consents.listMine, {
    actorClerkUserId: userId,
    targetPatientId,
  });

  return NextResponse.json({
    forms: getConsentForms(
      patientState(patient as Record<string, unknown> | null),
      {
        isMinor: patientConsentContext(
          patient as Record<string, unknown> | null,
        ).isMinor,
        stateCode: patientConsentContext(
          patient as Record<string, unknown> | null,
        ).stateOfResidence,
        minorCanClaimFromAge: patientConsentContext(
          patient as Record<string, unknown> | null,
        ).minorCanClaimFromAge,
      },
    ),
    signedName:
      [user?.firstName, user?.lastName].filter(Boolean).join(" ") || "",
    email: user?.primaryEmailAddress?.emailAddress ?? "",
    consents,
  });
}
