import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { encryptField, decryptField } from "@/lib/field-encryption";
import { getActivePatientIdFromCookies } from "@/lib/patient-context-server";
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

function draftWithSlidingScale(
  patient: Record<string, unknown> | null,
  slidingScaleProfile:
    | { householdSize?: number; annualIncomeCents?: number }
    | null
    | undefined,
) {
  return {
    ...draftFromPatient(patient),
    householdSize: slidingScaleProfile?.householdSize,
    annualIncomeDollars:
      typeof slidingScaleProfile?.annualIncomeCents === "number"
        ? Math.round(slidingScaleProfile.annualIncomeCents / 100)
        : undefined,
  };
}

export async function GET() {
  const { userId } = await auth();

  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const activePatientId = await getActivePatientIdFromCookies();

  const contextPatient = activePatientId
    ? await getConvexServerClient().query(api.patients.getPatientByContext, {
        actorClerkUserId: userId,
        activePatientId,
      })
    : null;
  const fallbackPatient =
    contextPatient?.patient ??
    (await getConvexServerClient().query(
      api.patients.getRegistrationByClerkId,
      {
        clerkUserId: userId,
      },
    ));

  const slidingScaleProfile = await getConvexServerClient().query(
    api.slidingScale.getMyProfile,
    {
      actorClerkUserId: userId,
      targetPatientId: activePatientId ?? undefined,
    },
  );

  return NextResponse.json({
    data: draftWithSlidingScale(fallbackPatient, slidingScaleProfile),
    registrationStep: fallbackPatient?.registrationStep ?? 0,
    completed: Boolean(fallbackPatient?.registrationCompletedAt),
  });
}

export async function PATCH(request: Request) {
  const { userId } = await auth();

  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const parsed = patientRegistrationSaveSchema.safeParse(payload);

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

  const activePatientId = await getActivePatientIdFromCookies();
  const patient = await getConvexServerClient().mutation(
    api.patients.saveRegistration,
    {
      actorClerkUserId: userId,
      targetPatientId: activePatientId,
      encryptedFields: encryptedFieldsFromDraft(data.data),
      registrationStep: parsed.data.registrationStep,
      completed: parsed.data.completed,
      savedForLater: parsed.data.savedForLater,
      stateOfResidence: data.data.stateOfResidence,
      dateOfBirth: data.data.dateOfBirth,
      firstName: data.data.firstName,
      lastName: data.data.lastName,
      preferredName: data.data.preferredName,
      guardianConsentState: data.data.guardianConsentState,
    },
  );

  const shouldSaveSlidingScale =
    typeof data.data.householdSize === "number" ||
    typeof data.data.annualIncomeDollars === "number" ||
    parsed.data.incomeDocStorageIds.length > 0;

  const slidingScaleProfile = shouldSaveSlidingScale
    ? await getConvexServerClient().mutation(api.slidingScale.upsertMyProfile, {
        clerkUserId: userId,
        targetPatientId: activePatientId,
        householdSize:
          typeof data.data.householdSize === "number"
            ? data.data.householdSize
            : 1,
        annualIncomeCents:
          typeof data.data.annualIncomeDollars === "number"
            ? data.data.annualIncomeDollars * 100
            : 0,
        incomeDocStorageIds: parsed.data.incomeDocStorageIds.filter(
          (storageId): storageId is Id<"_storage"> => storageId.length > 0,
        ),
      })
    : null;

  return NextResponse.json({
    data: draftWithSlidingScale(patient, slidingScaleProfile),
    registrationStep: patient?.registrationStep ?? parsed.data.registrationStep,
    completed: Boolean(patient?.registrationCompletedAt),
  });
}
