import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { getActivePatientIdFromCookies } from "@/lib/patient-context-server";
import { gad7SubmitSchema, getGad7Interpretation, scoreGad7 } from "@/lib/gad7";

export const runtime = "nodejs";

export async function GET() {
  const { userId } = await auth();

  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const latest = await getConvexServerClient().query(
    api.screenings.latestGad7,
    {
      clerkUserId: userId,
      targetPatientId: await getActivePatientIdFromCookies(),
    },
  );

  return NextResponse.json({ latest });
}

export async function POST(request: Request) {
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

  const parsed = gad7SubmitSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Please answer each question before finishing.",
        issues: parsed.error.flatten(),
      },
      { status: 400 },
    );
  }

  const score = scoreGad7(parsed.data.responses);
  const interpretation = getGad7Interpretation(score);
  const result = await getConvexServerClient().mutation(
    api.screenings.recordGad7,
    {
      clerkUserId: userId,
      targetPatientId: await getActivePatientIdFromCookies(),
      responses: parsed.data.responses,
      totalScore: score,
      severity: interpretation.severity,
      interpretation: interpretation.text,
      durationMs: parsed.data.durationMs,
      assignmentId: parsed.data.assignmentId
        ? (parsed.data.assignmentId as Id<"screeningAssignments">)
        : undefined,
    },
  );

  return NextResponse.json({
    ok: true,
    ...result,
    score,
    severity: interpretation.severity,
    interpretation: interpretation.text,
    label: interpretation.label,
  });
}
