import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

import { api } from "@/convex/_generated/api";
import { type Id } from "@/convex/_generated/dataModel";
import { decryptField, encryptField } from "@/lib/field-encryption";
import { getConvexServerClient } from "@/lib/convex-server";
import { getActivePatientIdFromCookies } from "@/lib/patient-context-server";
import {
  defaultInsuranceDraft,
  patientInsuranceSaveSchema,
  type InsuranceCardDraft,
} from "@/lib/patient-insurance";

export const runtime = "nodejs";

type StoredInsurance = Record<string, unknown>;

function decryptInsurance(record: StoredInsurance): InsuranceCardDraft {
  return {
    coverageOrder:
      record.coverageOrder === "secondary" ? "secondary" : "primary",
    memberId:
      decryptField(record.encryptedMemberId as string | undefined) ?? "",
    groupNumber:
      decryptField(record.encryptedGroupNumber as string | undefined) ?? "",
    planName:
      decryptField(record.encryptedPlanName as string | undefined) ?? "",
    payer: decryptField(record.encryptedPayer as string | undefined) ?? "",
    frontStorageId: record.frontStorageId as string | undefined,
    backStorageId: record.backStorageId as string | undefined,
    ocrTextPreview: record.ocrTextPreview as string | undefined,
  };
}

function encryptedFields(card: InsuranceCardDraft) {
  return {
    encryptedMemberId: encryptField(card.memberId),
    encryptedGroupNumber: encryptField(card.groupNumber),
    encryptedPlanName: encryptField(card.planName),
    encryptedPayer: encryptField(card.payer),
  };
}

export async function GET() {
  const { userId } = await auth();

  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const targetPatientId = await getActivePatientIdFromCookies();
  const records = await getConvexServerClient().query(api.insurance.listMine, {
    actorClerkUserId: userId,
    targetPatientId,
  });
  const cards = records.map((record) =>
    decryptInsurance(record as StoredInsurance),
  );

  if (cards.length === 0) {
    return NextResponse.json(defaultInsuranceDraft());
  }

  return NextResponse.json({
    coverageStatus:
      (records[0]?.coverageStatus as string | undefined) ?? "insured",
    includeSecondary: cards.some((card) => card.coverageOrder === "secondary"),
    cards,
  });
}

export async function PATCH(request: Request) {
  const { userId } = await auth();

  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = patientInsuranceSaveSchema.safeParse(await request.json());

  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ??
          "Please check the insurance details and try again.",
      },
      { status: 400 },
    );
  }

  const cards =
    parsed.data.coverageStatus === "insured" ? parsed.data.cards : [];
  const client = getConvexServerClient();
  const targetPatientId = await getActivePatientIdFromCookies();

  if (cards.length === 0) {
    await client.mutation(api.insurance.saveMine, {
      clerkUserId: userId,
      targetPatientId,
      coverageStatus: parsed.data.coverageStatus,
      coverageOrder: "primary",
      encryptedFields: {},
      confirmed: parsed.data.confirmed,
    });
  }

  for (const card of cards) {
    await client.mutation(api.insurance.saveMine, {
      clerkUserId: userId,
      targetPatientId,
      coverageStatus: parsed.data.coverageStatus,
      coverageOrder: card.coverageOrder,
      encryptedFields: encryptedFields(card),
      frontStorageId: card.frontStorageId as Id<"_storage"> | undefined,
      backStorageId: card.backStorageId as Id<"_storage"> | undefined,
      ocrTextPreview: card.ocrTextPreview,
      confirmed: parsed.data.confirmed,
    });
  }

  return NextResponse.json({ ok: true });
}
