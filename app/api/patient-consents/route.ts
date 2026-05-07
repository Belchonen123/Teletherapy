import { auth, currentUser } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

import { api } from "@/convex/_generated/api";
import { decryptField } from "@/lib/field-encryption";
import { getConsentForms } from "@/lib/consent-forms";
import { getConvexServerClient } from "@/lib/convex-server";

function patientState(patient: Record<string, unknown> | null) {
  return (
    decryptField(patient?.encryptedStateOfResidence as string | undefined) ??
    "your state"
  );
}

export async function GET() {
  const { userId } = await auth();

  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = await currentUser();
  const client = getConvexServerClient();
  const patient = await client.query(api.patients.getRegistrationByClerkId, {
    clerkUserId: userId,
  });
  const consents = await client.query(api.consents.listMine, {
    clerkUserId: userId,
  });

  return NextResponse.json({
    forms: getConsentForms(
      patientState(patient as Record<string, unknown> | null),
    ),
    signedName:
      [user?.firstName, user?.lastName].filter(Boolean).join(" ") || "",
    email: user?.primaryEmailAddress?.emailAddress ?? "",
    consents,
  });
}
