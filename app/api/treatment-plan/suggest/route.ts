import { auth } from "@clerk/nextjs/server";
import { z } from "zod";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";

export const runtime = "nodejs";

const schema = z.object({
  patientId: z.string().min(1),
});

type Screening = { screeningType: string; totalScore: number };

function latestScore(screenings: Screening[], type: string) {
  const s = screenings.find((x) => x.screeningType === type);
  return typeof s?.totalScore === "number" ? s.totalScore : null;
}

export async function POST(request: Request) {
  const { userId } = await auth();
  if (!userId) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) {
    return Response.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid request." },
      { status: 400 },
    );
  }

  const client = getConvexServerClient();
  const ctx = await client.query(
    api.treatmentPlans.getSuggestionContextForStaff,
    {
      actorClerkUserId: userId,
      patientId: parsed.data.patientId as Id<"patients">,
    },
  );

  const screenings = (ctx?.screenings ?? []) as Screening[];
  const symptoms = (ctx?.intake?.symptoms ?? []) as string[];
  const phq9 = latestScore(screenings, "phq9");
  const gad7 = latestScore(screenings, "gad7");

  // Deterministic baseline suggestions. If/when we wire Anthropic, we can replace this with an LLM call.
  const suggestions: Array<{
    title: string;
    measure?: string;
    baseline?: string;
    target?: string;
    targetDateDays?: number;
    modalities?: string[];
    frequency?: string;
    rationale: string;
  }> = [];

  if (typeof phq9 === "number" && phq9 >= 10) {
    suggestions.push({
      title: "Reduce depressive symptoms",
      measure: "PHQ-9 total score",
      baseline: `${phq9}`,
      target: phq9 >= 15 ? "Under 10" : "Under 8",
      targetDateDays: 84,
      modalities: ["CBT"],
      frequency: "Weekly sessions",
      rationale:
        "Elevated PHQ-9 score suggests clinically meaningful depressive symptoms; measurable reduction over ~12 weeks is a common planning window.",
    });
  }

  if (typeof gad7 === "number" && gad7 >= 8) {
    suggestions.push({
      title: "Reduce anxiety symptoms",
      measure: "GAD-7 total score",
      baseline: `${gad7}`,
      target: gad7 >= 15 ? "Under 10" : "Under 8",
      targetDateDays: 84,
      modalities: ["CBT", "DBT skills"],
      frequency: "Weekly sessions",
      rationale:
        "GAD-7 indicates moderate/severe anxiety; structured skills practice + weekly cadence supports measurable improvement.",
    });
  }

  if (symptoms.includes("sleep")) {
    suggestions.push({
      title: "Improve sleep quality and consistency",
      measure: "Nights/week with restful sleep",
      baseline: "Baseline to be established",
      target: "5+ nights/week",
      targetDateDays: 56,
      modalities: ["CBT-I"],
      frequency: "Weekly skills practice",
      rationale:
        "Sleep disruption is a common driver of mood/anxiety symptoms; sleep goals are measurable and patient-centered.",
    });
  }

  if (symptoms.includes("panic")) {
    suggestions.push({
      title: "Reduce panic frequency and intensity",
      measure: "Panic attacks/week",
      baseline: "Baseline to be established",
      target: "50% reduction",
      targetDateDays: 84,
      modalities: ["CBT", "Exposure"],
      frequency: "Weekly sessions",
      rationale:
        "Panic-related goals should focus on measurable frequency/intensity reduction with skills + exposure when appropriate.",
    });
  }

  if (symptoms.includes("relationships")) {
    suggestions.push({
      title: "Strengthen relationship and communication skills",
      measure: "Weekly relationship conflicts (self-report)",
      baseline: "Baseline to be established",
      target: "Meaningful reduction",
      targetDateDays: 84,
      modalities: ["CBT", "Interpersonal therapy"],
      frequency: "Weekly sessions",
      rationale:
        "Relationship goals can be measured via self-report frequency and skill use consistency.",
    });
  }

  return Response.json({ ok: true, suggestions });
}
