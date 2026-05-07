import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { decryptField, encryptField } from "@/lib/field-encryption";
import { getActivePatientIdFromCookies } from "@/lib/patient-context-server";
import {
  buildFallbackClinicalSummary,
  emptyPresentingConcerns,
  presentingConcernsSaveSchema,
  presentingConcernsSchema,
  type PresentingConcernsDraft,
} from "@/lib/presenting-concerns";

export const runtime = "nodejs";

function encryptedFieldsFromDraft(
  data: Partial<PresentingConcernsDraft>,
  clinicalSummary?: string,
) {
  return {
    encryptedWhatBringsYouHere: encryptField(data.whatBringsYouHere),
    encryptedPriorTherapyDetails: encryptField(data.priorTherapyDetails),
    encryptedCurrentMedications: encryptField(data.currentMedications),
    encryptedEmergencyContactName: encryptField(data.emergencyContactName),
    encryptedEmergencyContactPhone: encryptField(data.emergencyContactPhone),
    encryptedEmergencyContactRelationship: encryptField(
      data.emergencyContactRelationship,
    ),
    encryptedTherapistGenderSelfDescribe: encryptField(
      data.therapistGenderSelfDescribe,
    ),
    encryptedClinicalSummary: encryptField(clinicalSummary),
  };
}

function draftFromRecord(record: Record<string, unknown> | null) {
  if (!record) {
    return emptyPresentingConcerns();
  }

  const encrypted = record as Record<string, string | undefined>;

  return {
    whatBringsYouHere: decryptField(encrypted.encryptedWhatBringsYouHere) ?? "",
    symptoms: Array.isArray(record.symptoms) ? record.symptoms : [],
    priorTherapy:
      record.priorTherapy as PresentingConcernsDraft["priorTherapy"],
    priorTherapyDetails:
      decryptField(encrypted.encryptedPriorTherapyDetails) ?? "",
    currentMedications:
      decryptField(encrypted.encryptedCurrentMedications) ?? "",
    emergencyContactName:
      decryptField(encrypted.encryptedEmergencyContactName) ?? "",
    emergencyContactPhone:
      decryptField(encrypted.encryptedEmergencyContactPhone) ?? "",
    emergencyContactRelationship:
      decryptField(encrypted.encryptedEmergencyContactRelationship) ?? "",
    therapistGenderPreference:
      (record.therapistGenderPreference as PresentingConcernsDraft["therapistGenderPreference"]) ??
      "no_preference",
    therapistGenderSelfDescribe:
      decryptField(encrypted.encryptedTherapistGenderSelfDescribe) ?? "",
    preferredLanguages: Array.isArray(record.preferredLanguages)
      ? record.preferredLanguages
      : ["English"],
    specialtyInterests: Array.isArray(record.specialtyInterests)
      ? record.specialtyInterests
      : [],
  };
}

async function generateClinicalSummary(data: PresentingConcernsDraft) {
  const fallback = buildFallbackClinicalSummary(data);
  const apiKey = process.env.OPENAI_API_KEY;

  if (!apiKey || apiKey.includes("<")) {
    return { summary: fallback, status: "fallback" as const };
  }

  try {
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: process.env.OPENAI_INTAKE_SUMMARY_MODEL ?? "gpt-4o-mini",
        temperature: 0.2,
        messages: [
          {
            role: "system",
            content:
              "You summarize therapy intake responses for licensed clinicians. Keep it concise, neutral, non-diagnostic, and useful for pre-session review. Do not invent facts.",
          },
          {
            role: "user",
            content: JSON.stringify({
              presentingConcern: data.whatBringsYouHere,
              symptoms: data.symptoms,
              priorTherapy: data.priorTherapy,
              priorTherapyDetails: data.priorTherapyDetails,
              currentMedications: data.currentMedications,
              therapistPreferences: {
                gender: data.therapistGenderPreference,
                genderSelfDescribe: data.therapistGenderSelfDescribe,
                languages: data.preferredLanguages,
                specialtyInterests: data.specialtyInterests,
              },
            }),
          },
        ],
      }),
    });

    if (!response.ok) {
      return { summary: fallback, status: "fallback" as const };
    }

    const body = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const summary = body.choices?.[0]?.message?.content?.trim();

    return {
      summary: summary || fallback,
      status: summary ? ("generated" as const) : ("fallback" as const),
    };
  } catch {
    return { summary: fallback, status: "fallback" as const };
  }
}

export async function GET() {
  const { userId } = await auth();

  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const targetPatientId = await getActivePatientIdFromCookies();
  const record = await getConvexServerClient().query(api.intake.getMine, {
    clerkUserId: userId,
    targetPatientId,
  });

  return NextResponse.json({
    data: draftFromRecord(record),
    step: record?.intakeStep ?? 0,
    completed: record?.status === "submitted",
    clinicalSummary: decryptField(record?.encryptedClinicalSummary),
    summaryStatus: record?.summaryStatus,
  });
}

export async function PATCH(request: Request) {
  const { userId } = await auth();

  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const parsed = presentingConcernsSaveSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Please check this step and try again." },
      { status: 400 },
    );
  }

  const data = parsed.data.completed
    ? presentingConcernsSchema.safeParse(parsed.data.data)
    : presentingConcernsSchema.partial().safeParse(parsed.data.data);

  if (!data.success) {
    return NextResponse.json(
      {
        error:
          data.error.issues[0]?.message ??
          "Please check this step and try again.",
        issues: data.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  let clinicalSummary: string | undefined;
  let summaryStatus: "generated" | "fallback" | "failed" | "pending" = parsed
    .data.completed
    ? "pending"
    : "pending";
  const intakeData = data.data as Partial<PresentingConcernsDraft>;

  if (parsed.data.completed) {
    const summary = await generateClinicalSummary(
      data.data as PresentingConcernsDraft,
    );
    clinicalSummary = summary.summary;
    summaryStatus = summary.status;
  }

  const record = await getConvexServerClient().mutation(api.intake.saveMine, {
    clerkUserId: userId,
    targetPatientId: await getActivePatientIdFromCookies(),
    encryptedFields: encryptedFieldsFromDraft(intakeData, clinicalSummary),
    symptoms: intakeData.symptoms ?? [],
    priorTherapy: intakeData.priorTherapy,
    therapistGenderPreference:
      intakeData.therapistGenderPreference ?? "no_preference",
    preferredLanguages: intakeData.preferredLanguages ?? ["English"],
    specialtyInterests: intakeData.specialtyInterests ?? [],
    intakeStep: parsed.data.step,
    completed: parsed.data.completed,
    savedForLater: parsed.data.savedForLater,
    durationMs: parsed.data.durationMs,
    summaryStatus,
  });

  return NextResponse.json({
    ok: true,
    data: draftFromRecord(record),
    step: record?.intakeStep ?? parsed.data.step,
    completed: record?.status === "submitted",
    clinicalSummary: decryptField(record?.encryptedClinicalSummary),
    summaryStatus: record?.summaryStatus,
  });
}
