import { auth, currentUser } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { z } from "zod";

import { api } from "@/convex/_generated/api";
import { encryptField } from "@/lib/field-encryption";
import { getConvexServerClient } from "@/lib/convex-server";

const guardianRole = z.union([
  z.literal("primary"),
  z.literal("secondary"),
  z.literal("financial_authority"),
  z.literal("shared"),
]);

const financialDecisionAuthoritySchema = z.union([
  z.literal("guardian"),
  z.literal("shared"),
  z.literal("patient"),
]);

const guardianPayload = z.object({
  guardianName: z.string().trim().min(1, "Guardian name is required."),
  guardianEmail: z
    .string()
    .email()
    .optional()
    .or(z.literal(""))
    .transform((value) => value || undefined),
  guardianPhone: z
    .string()
    .trim()
    .min(1, "Guardian phone is required.")
    .optional()
    .transform((value) => value || undefined),
  guardianRelationship: z.string().trim().max(80).optional().or(z.literal("")),
  guardianRole: guardianRole,
  canMakeMedicalDecisions: z.boolean(),
  canMakeFinancialDecisions: z.boolean(),
  canReceiveClinicalCopy: z.boolean(),
  sharedCustody: z.boolean().optional(),
  guardianClerkUserId: z.string().optional(),
});

const createPayload = z.object({
  firstName: z.string().trim().min(1, "First name is required."),
  lastName: z.string().trim().min(1, "Last name is required."),
  preferredName: z.string().trim().max(80).optional().or(z.literal("")),
  dateOfBirth: z.string().min(1, "Date of birth is required."),
  stateOfResidence: z.string().trim().min(2, "Choose a state."),
  financialDecisionAuthority: financialDecisionAuthoritySchema,
  clinicianConfidentialityNotes: z
    .string()
    .trim()
    .max(500)
    .optional()
    .or(z.literal("")),
  claimsEarlyFromAge: z.number().int().min(12).max(18).optional(),
  guardians: z
    .array(guardianPayload)
    .min(1, "At least one guardian is required."),
});

export async function GET() {
  const { userId } = await auth();

  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const dependents = await getConvexServerClient().query(
    api.patients.listDependentsForGuardian,
    {
      actorClerkUserId: userId,
    },
  );

  return NextResponse.json({ dependents });
}

export async function POST(request: Request) {
  const { userId } = await auth();

  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = createPayload.safeParse(
    await request.json().catch(() => ({})),
  );

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Please check minor registration details." },
      { status: 400 },
    );
  }

  const current = await currentUser();
  const actorName = [current?.firstName, current?.lastName]
    .filter(Boolean)
    .join(" ");

  const guardianData = parsed.data.guardians.map((guardian) => ({
    guardianClerkUserId: guardian.guardianClerkUserId ?? undefined,
    guardianName: guardian.guardianName,
    guardianEmail: guardian.guardianEmail,
    guardianPhone: guardian.guardianPhone,
    guardianRelationship: guardian.guardianRelationship || undefined,
    guardianRole: guardian.guardianRole,
    canMakeMedicalDecisions: guardian.canMakeMedicalDecisions,
    canMakeFinancialDecisions: guardian.canMakeFinancialDecisions,
    canReceiveClinicalCopy: guardian.canReceiveClinicalCopy,
    sharedCustody: guardian.sharedCustody,
  }));

  const hasPrimary = guardianData.some(
    (item) => item.guardianRole === "primary",
  );
  const normalizedGuardians = hasPrimary
    ? guardianData
    : [
        {
          guardianClerkUserId: userId,
          guardianName: actorName || actorName || "Guardian",
          guardianEmail: current?.primaryEmailAddress?.emailAddress,
          guardianPhone: undefined,
          guardianRelationship: undefined,
          guardianRole: "primary" as const,
          canMakeMedicalDecisions: true,
          canMakeFinancialDecisions: true,
          canReceiveClinicalCopy: true,
          sharedCustody: false,
        },
        ...guardianData,
      ];

  const patientId = await getConvexServerClient().mutation(
    api.patients.createGuardianManagedMinor,
    {
      actorClerkUserId: userId,
      encryptedFields: {
        encryptedFirstName: encryptField(parsed.data.firstName),
        encryptedLastName: encryptField(parsed.data.lastName),
        encryptedPreferredName: parsed.data.preferredName?.trim()
          ? encryptField(parsed.data.preferredName)
          : undefined,
        encryptedDateOfBirth: encryptField(parsed.data.dateOfBirth),
      },
      stateOfResidence: parsed.data.stateOfResidence,
      dateOfBirth: parsed.data.dateOfBirth,
      firstName: parsed.data.firstName,
      lastName: parsed.data.lastName,
      preferredName: parsed.data.preferredName,
      guardians: normalizedGuardians,
      financialDecisionAuthority: parsed.data.financialDecisionAuthority,
      claimsEarlyFromAge: parsed.data.claimsEarlyFromAge,
      clinicianConfidentialityNotes:
        parsed.data.clinicianConfidentialityNotes?.trim() || undefined,
    },
  );

  return NextResponse.json({ patientId });
}
