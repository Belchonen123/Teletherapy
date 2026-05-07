import Image from "next/image";
import Link from "next/link";

import { auth } from "@clerk/nextjs/server";
import { MoveRight, ShieldCheck, Sparkles, Users } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { decryptField } from "@/lib/field-encryption";
import { getActivePatientIdFromCookies } from "@/lib/patient-context-server";
import { requireRole } from "@/lib/auth/server";
import {
  hardFilterTherapists,
  heuristicRank,
  normalizeInsurance,
  normalizeState,
  type HardConstraints,
  type MatchResult,
  type PatientMatchInput,
  type TherapistCandidate,
} from "@/lib/matching";

type PatientRecordForMatching = Record<string, unknown> & {
  encryptedStateOfResidence?: string;
  stateOfResidence?: string;
};

type InsuranceRecordForMatching = {
  coverageOrder?: string;
  encryptedPayer?: string;
  payer?: string;
};

type IntakeRecordForMatching = {
  encryptedWhatBringsYouHere?: string;
  encryptedClinicalSummary?: string;
  symptoms?: unknown;
  specialtyInterests?: unknown;
  preferredLanguages?: unknown;
  therapistGenderPreference?: string;
};

type AnthropicTextPart = {
  type?: string;
  text?: string;
};

type AnthropicRankResponse = {
  content?: AnthropicTextPart[];
};

type AnthropicMatchRow = {
  therapistId: string;
  score: number;
  explanation: string;
};

function stringArray(value: unknown) {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

async function listTherapistCandidates(
  convex: ReturnType<typeof getConvexServerClient>,
) {
  const rows = await convex.query(api.therapists.listForDirectory, {
    limit: 120,
  });

  return rows.map((row) => ({
    therapistId: row._id,
    displayName: row.displayName,
    shortBio: row.shortBio,
    bio: row.bio,
    treatmentApproach: row.treatmentApproach,
    credentials: row.credentials,
    specialties: row.specialties ?? [],
    modalities: row.modalities ?? [],
    languages: row.languages ?? [],
    acceptedInsurance: row.acceptedInsurance ?? [],
    licenseStates: row.licenseStates ?? [],
    availabilityMode: row.availabilityMode,
    acceptingNewPatients: Boolean(row.acceptingNewPatients),
  })) as TherapistCandidate[];
}

async function loadPatientMatchInput(
  convex: ReturnType<typeof getConvexServerClient>,
  clerkUserId: string,
) {
  const activePatientId = await getActivePatientIdFromCookies();
  const [patientCtx, intake, insurance] = await Promise.all([
    convex.query(api.patients.getPatientByContext, {
      actorClerkUserId: clerkUserId,
      activePatientId,
    }),
    convex.query(api.intake.getMine, {
      clerkUserId,
      targetPatientId: activePatientId,
    }),
    convex.query(api.insurance.listMine, {
      actorClerkUserId: clerkUserId,
      targetPatientId: activePatientId,
    }),
  ]);

  const patientRecord = patientCtx?.patient as
    | PatientRecordForMatching
    | undefined;
  const stateOfResidence = normalizeState(
    decryptField(patientRecord?.encryptedStateOfResidence) ??
      patientRecord?.stateOfResidence,
  );

  const insuranceRows = insurance as InsuranceRecordForMatching[];
  const primary = insuranceRows.find((row) => row.coverageOrder === "primary");
  const payer = normalizeInsurance(
    decryptField(primary?.encryptedPayer) ?? primary?.payer,
  );

  const intakeRecord = intake as IntakeRecordForMatching | null;
  const whatBringsYouHere =
    decryptField(intakeRecord?.encryptedWhatBringsYouHere) ?? undefined;
  const clinicalSummary =
    decryptField(intakeRecord?.encryptedClinicalSummary) ?? undefined;

  const input: PatientMatchInput = {
    stateOfResidence: stateOfResidence ?? undefined,
    symptoms: stringArray(intakeRecord?.symptoms),
    specialtyInterests: stringArray(intakeRecord?.specialtyInterests),
    preferredLanguages: stringArray(intakeRecord?.preferredLanguages).length
      ? stringArray(intakeRecord?.preferredLanguages)
      : ["English"],
    therapistGenderPreference: intakeRecord?.therapistGenderPreference,
    whatBringsYouHere,
    clinicalSummary,
    insurance: payer ?? undefined,
  };

  return {
    input,
    hard: {
      stateOfResidence: input.stateOfResidence,
      insurance: input.insurance,
      acceptingNewPatientsOnly: true,
    } satisfies HardConstraints,
    activePatientId,
  };
}

async function anthropicRank(args: {
  patient: PatientMatchInput;
  therapists: TherapistCandidate[];
}) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey || apiKey.includes("<")) {
    return null;
  }

  const model = process.env.ANTHROPIC_MATCH_MODEL ?? "claude-3-5-sonnet-latest";

  const payload = {
    model,
    max_tokens: 900,
    temperature: 0.2,
    system:
      "You are a clinical operations assistant matching patients to therapists. Never violate hard constraints provided by the system. Output ONLY valid JSON.",
    messages: [
      {
        role: "user",
        content: [
          {
            type: "text",
            text: JSON.stringify({
              instructions: {
                output: {
                  shape:
                    "Array<{ therapistId: string; score: number (0-100); explanation: string }>",
                  rules: [
                    "Return at most 30 results",
                    "Higher score means better fit",
                    "Explanation is plain language, 1-2 sentences, mention specialties + preferences",
                    "Do not invent credentials or facts",
                    "Do not include any therapists not provided in candidates",
                  ],
                },
              },
              patient: args.patient,
              candidates: args.therapists.map((t) => ({
                therapistId: t.therapistId,
                displayName: t.displayName,
                specialties: t.specialties,
                modalities: t.modalities,
                languages: t.languages,
                acceptedInsurance: t.acceptedInsurance,
                licenseStates: t.licenseStates,
                availabilityMode: t.availabilityMode,
                acceptingNewPatients: t.acceptingNewPatients,
                shortBio: t.shortBio,
                treatmentApproach: t.treatmentApproach,
                credentials: t.credentials,
              })),
            }),
          },
        ],
      },
    ],
  };

  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    return null;
  }

  const body = (await response.json()) as AnthropicRankResponse;
  const text = body.content?.find((part) => part.type === "text")?.text;
  if (!text) return null;

  try {
    const parsed = JSON.parse(text) as AnthropicMatchRow[];
    return { model, parsed };
  } catch {
    return null;
  }
}

async function computeAndCacheMatches(args: {
  clerkUserId: string;
  targetPatientId?: Id<"patients">;
}) {
  const convex = getConvexServerClient();
  const cached = await convex.query(api.matching.getCachedForActor, {
    actorClerkUserId: args.clerkUserId,
    targetPatientId: args.targetPatientId,
  });

  if (cached) {
    return cached;
  }

  const { input, hard, activePatientId } = await loadPatientMatchInput(
    convex,
    args.clerkUserId,
  );
  const therapists = await listTherapistCandidates(convex);

  const hardFiltered = hardFilterTherapists({ therapists, hard });

  const ai = await anthropicRank({ patient: input, therapists: hardFiltered });

  let matches: MatchResult[];
  let model: string | undefined;

  if (ai) {
    model = ai.model;
    const allowedIds = new Set(hardFiltered.map((t) => String(t.therapistId)));
    matches = ai.parsed
      .filter((row) => allowedIds.has(String(row.therapistId)))
      .map((row) => ({
        therapistId: row.therapistId as Id<"therapists">,
        score: Math.max(0, Math.min(100, Number(row.score) || 0)),
        explanation:
          String(row.explanation || "").slice(0, 260) ||
          "Good match based on your preferences.",
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 30);
  } else {
    matches = heuristicRank({ patient: input, therapists: hardFiltered }).slice(
      0,
      30,
    );
  }

  const expiresAt = Date.now() + 24 * 60 * 60 * 1000;

  await convex.mutation(api.matching.saveCacheForActor, {
    actorClerkUserId: args.clerkUserId,
    targetPatientId: activePatientId,
    hardConstraints: {
      stateOfResidence: hard.stateOfResidence,
      insurance: hard.insurance,
      acceptingNewPatientsOnly: hard.acceptingNewPatientsOnly,
    },
    model,
    matches,
    expiresAt,
  });

  return await convex.query(api.matching.getCachedForActor, {
    actorClerkUserId: args.clerkUserId,
    targetPatientId: activePatientId,
  });
}

export default async function PatientMatchesPage() {
  await requireRole(["patient", "therapist", "supervisor", "admin"]);
  const { userId } = await auth();
  if (!userId) {
    return (
      <main className="min-h-screen bg-background px-4 py-12 text-sm text-muted-foreground sm:px-6">
        Please sign in to view matches.
      </main>
    );
  }

  const activePatientId = await getActivePatientIdFromCookies();
  const convex = getConvexServerClient();
  const [cache, overrides] = await Promise.all([
    computeAndCacheMatches({
      clerkUserId: userId,
      targetPatientId: activePatientId,
    }),
    convex.query(api.matching.listOverridesForActor, {
      actorClerkUserId: userId,
      targetPatientId: activePatientId,
    }),
  ]);

  const matches = (cache?.matches ?? []) as Array<{
    therapistId: Id<"therapists">;
    score: number;
    explanation: string;
  }>;
  const top = matches.slice(0, 3);

  const overrideTherapist =
    overrides.length > 0
      ? await convex.query(api.therapists.getPublicProfile, {
          therapistId: overrides[0].therapistId as Id<"therapists">,
        })
      : null;

  const therapists = await convex.query(api.therapists.listForDirectory, {
    limit: 120,
  });
  const byId = new Map(therapists.map((t) => [String(t._id), t]));

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <Badge
              variant="secondary"
              className="mb-3 inline-flex items-center gap-2"
            >
              <Sparkles className="size-4" aria-hidden="true" />
              AI matching (cached 24h)
            </Badge>
            <h1 className="text-3xl font-semibold tracking-tight">
              Top therapist matches
            </h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">
              We filter strictly by licensure state, insurance, and open intake
              first. Then we rank the remaining profiles and explain the fit in
              plain language.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link href="/patient/find-care">
                <Users className="mr-2 size-4" aria-hidden="true" />
                Browse directory
              </Link>
            </Button>
            <Button asChild>
              <Link href="/patient/find-care">
                Book now{" "}
                <MoveRight className="ml-2 size-4" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </div>

        {overrideTherapist ? (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldCheck className="size-4" aria-hidden="true" />
                Staff suggestion
              </CardTitle>
              <CardDescription>
                A staff member suggested a therapist for your situation.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {overrideTherapist.photoUrl ? (
                <Image
                  src={overrideTherapist.photoUrl}
                  alt={`Profile photo of ${overrideTherapist.displayName}`}
                  width={640}
                  height={420}
                  className="h-40 w-full rounded-md object-cover"
                />
              ) : null}
              <div>
                <p className="text-sm font-medium">
                  {overrideTherapist.displayName}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {overrides[0].reason?.trim() ||
                    "A staff member recommended this therapist based on your needs."}
                </p>
              </div>
              <div className="flex gap-2">
                <Button asChild variant="outline" className="w-full">
                  <Link href={`/patient/find-care/${overrideTherapist._id}`}>
                    View profile
                  </Link>
                </Button>
                <Button asChild className="w-full">
                  <Link
                    href={`/patient/book/${overrideTherapist._id}?source=staff_override`}
                  >
                    Book
                  </Link>
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : null}

        {top.length ? (
          <div className="grid gap-4 lg:grid-cols-3">
            {top.map((row, index) => {
              const therapist = byId.get(String(row.therapistId));
              if (!therapist) return null;
              return (
                <Card key={String(row.therapistId)} className="overflow-hidden">
                  <CardHeader>
                    <CardTitle className="text-lg">
                      {index + 1}. {therapist.displayName}
                    </CardTitle>
                    <CardDescription>
                      Fit score {Math.round(row.score)}/100
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {therapist.photoUrl ? (
                      <Image
                        src={therapist.photoUrl}
                        alt={`Profile photo of ${therapist.displayName}`}
                        width={640}
                        height={420}
                        className="h-40 w-full rounded-md object-cover"
                      />
                    ) : null}
                    <p className="text-sm text-muted-foreground">
                      {row.explanation}
                    </p>
                    <div className="flex gap-2">
                      <Button asChild variant="outline" className="w-full">
                        <Link href={`/patient/find-care/${therapist._id}`}>
                          View profile
                        </Link>
                      </Button>
                      <Button asChild className="w-full">
                        <Link
                          href={`/patient/book/${therapist._id}?source=match_top3`}
                        >
                          Book
                        </Link>
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        ) : (
          <Card>
            <CardHeader>
              <CardTitle>No eligible matches yet</CardTitle>
              <CardDescription>
                This usually means we are missing state, insurance, or
                availability information.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild>
                <Link href="/patient/find-care">Browse directory</Link>
              </Button>
            </CardContent>
          </Card>
        )}

        {matches.length > 3 ? (
          <Card>
            <CardHeader>
              <CardTitle>All matches</CardTitle>
              <CardDescription>Browse beyond the top 3.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {matches.slice(3).map((row) => {
                const therapist = byId.get(String(row.therapistId));
                if (!therapist) return null;
                return (
                  <div
                    key={String(row.therapistId)}
                    className="flex flex-col gap-2 rounded-md border border-border p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium">
                        {therapist.displayName}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground line-clamp-2">
                        {row.explanation}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button asChild size="sm" variant="outline">
                        <Link href={`/patient/find-care/${therapist._id}`}>
                          Profile
                        </Link>
                      </Button>
                      <Button asChild size="sm">
                        <Link
                          href={`/patient/book/${therapist._id}?source=match_all`}
                        >
                          Book
                        </Link>
                      </Button>
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        ) : null}
      </section>
    </main>
  );
}
