import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { getActivePatientIdFromCookies } from "@/lib/patient-context-server";
import {
  cssrsSubmitSchema,
  getCssrsOutcome,
  toScreeningResponses,
} from "@/lib/cssrs";

export const runtime = "nodejs";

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

  const parsed = cssrsSubmitSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Please answer the safety questions before finishing.",
        issues: parsed.error.flatten(),
      },
      { status: 400 },
    );
  }

  const outcome = getCssrsOutcome(parsed.data.responses);
  const result = await getConvexServerClient().mutation(
    api.screenings.recordCssrs,
    {
      clerkUserId: userId,
      targetPatientId: await getActivePatientIdFromCookies(),
      responses: toScreeningResponses(parsed.data.responses),
      totalScore: outcome.score,
      severity: outcome.riskLevel,
      interpretation: outcome.interpretation,
      highRisk: outcome.highRisk,
      durationMs: parsed.data.durationMs,
    },
  );

  return NextResponse.json({
    ok: true,
    ...result,
    riskLevel: outcome.riskLevel,
    label: outcome.label,
    interpretation: outcome.interpretation,
    highRisk: outcome.highRisk,
  });
}
