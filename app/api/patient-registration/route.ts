import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

import { api } from "@/convex/_generated/api";
import { encryptField, decryptField } from "@/lib/field-encryption";
import { getConvexServerClient } from "@/lib/convex-server";
import {
  emptyPatientRegistration,
  patientRegistrationSaveSchema,
  patientRegistrationSchema,
  type PatientRegistrationDraft,
} from "@/lib/patient-registration";

export const runtime = "nodejs";

function encryptedFieldsFromDraft(data: PatientRegistrationDraft) {
  return {
    encryptedFirstName: encryptField(data.firstName),
    encryptedLastName: encryptField(data.lastName),
    encryptedPreferredName: encryptField(data.preferredName),
    encryptedDateOfBirth: encryptField(data.dateOfBirth),
    encryptedEmail: encryptField(data.email),
    encryptedPhone: encryptField(data.phone),
    encryptedAddressLine1: encryptField(data.addressLine1),
    encryptedAddressLine2: encryptField(data.addressLine2),
    encryptedCity: encryptField(data.city),
    encryptedStateOfResidence: encryptField(data.stateOfResidence),
    encryptedPostalCode: encryptField(data.postalCode),
  };
}

function draftFromPatient(patient: Record<string, unknown> | null) {
  if (!patient || typeof patient !== "object") {
    return emptyPatientRegistration();
  }

  const encrypted = patient as Record<string, string | undefined>;

  return {
    firstName: decryptField(encrypted.encryptedFirstName) ?? "",
    lastName: decryptField(encrypted.encryptedLastName) ?? "",
    preferredName: decryptField(encrypted.encryptedPreferredName) ?? "",
    dateOfBirth: decryptField(encrypted.encryptedDateOfBirth) ?? "",
    email: decryptField(encrypted.encryptedEmail) ?? "",
    phone: decryptField(encrypted.encryptedPhone) ?? "",
    addressLine1: decryptField(encrypted.encryptedAddressLine1) ?? "",
    addressLine2: decryptField(encrypted.encryptedAddressLine2) ?? "",
    city: decryptField(encrypted.encryptedCity) ?? "",
    stateOfResidence: decryptField(encrypted.encryptedStateOfResidence),
    postalCode: decryptField(encrypted.encryptedPostalCode) ?? "",
  };
}

export async function GET() {
  const { userId } = await auth();

  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const patient = await getConvexServerClient().query(
    api.patients.getRegistrationByClerkId,
    { clerkUserId: userId },
  );

  return NextResponse.json({
    data: draftFromPatient(patient),
    registrationStep: patient?.registrationStep ?? 0,
    completed: Boolean(patient?.registrationCompletedAt),
  });
}

export async function PATCH(request: Request) {
  const { userId } = await auth();

  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = patientRegistrationSaveSchema.safeParse(await request.json());

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Please check the intake fields and try again." },
      { status: 400 },
    );
  }

  const data = parsed.data.completed
    ? patientRegistrationSchema.safeParse(parsed.data.data)
    : patientRegistrationSchema.partial().safeParse(parsed.data.data);

  if (!data.success) {
    return NextResponse.json(
      {
        error:
          data.error.issues[0]?.message ??
          "Please check the intake fields and try again.",
        issues: data.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  const patient = await getConvexServerClient().mutation(
    api.patients.saveRegistration,
    {
      clerkUserId: userId,
      encryptedFields: encryptedFieldsFromDraft(data.data),
      registrationStep: parsed.data.registrationStep,
      completed: parsed.data.completed,
      savedForLater: parsed.data.savedForLater,
    },
  );

  return NextResponse.json({
    data: draftFromPatient(patient),
    registrationStep: patient?.registrationStep ?? parsed.data.registrationStep,
    completed: Boolean(patient?.registrationCompletedAt),
  });
}
