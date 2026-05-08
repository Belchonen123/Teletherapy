import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { Resend } from "resend";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { getActivePatientIdFromCookies } from "@/lib/patient-context-server";
import {
  getPhq9Interpretation,
  getQuestionNineScore,
  phq9SubmitSchema,
  scorePhq9,
} from "@/lib/phq9";

export const runtime = "nodejs";

async function sendClinicalAlertEmail(args: {
  score: number;
  q9Score: number;
  severity: string;
}) {
  const resendApiKey = process.env.RESEND_API_KEY;
  const notifyEmail = process.env.CLINICAL_ALERT_NOTIFY_EMAIL;
  const fromEmail =
    process.env.CLINICAL_ALERT_FROM_EMAIL ??
    process.env.DEMO_REQUEST_FROM_EMAIL ??
    "Teletherapy <onboarding@resend.dev>";

  if (!resendApiKey || !notifyEmail) {
    return "skipped" as const;
  }

  const resend = new Resend(resendApiKey);

  await resend.emails.send({
    from: fromEmail,
    to: notifyEmail,
    subject: "PHQ-9 safety alert needs clinical review",
    html: `
      <h2>PHQ-9 safety alert</h2>
      <p>A patient answered PHQ-9 item 9 above zero.</p>
      <p><strong>Item 9 score:</strong> ${args.q9Score}</p>
      <p><strong>Total score:</strong> ${args.score}</p>
      <p><strong>Severity:</strong> ${args.severity}</p>
      <p>Please review the clinical alerts queue immediately.</p>
    `,
  });

  return "sent" as const;
}

export async function GET() {
  const { userId } = await auth();

  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const latest = await getConvexServerClient().query(
    api.screenings.latestPhq9,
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

  const parsed = phq9SubmitSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Please answer each question before finishing.",
        issues: parsed.error.flatten(),
      },
      { status: 400 },
    );
  }

  const score = scorePhq9(parsed.data.responses);
  const interpretation = getPhq9Interpretation(score);
  const q9Score = getQuestionNineScore(parsed.data.responses);
  const highRisk = q9Score > 0;

  const result = await getConvexServerClient().mutation(
    api.screenings.recordPhq9,
    {
      clerkUserId: userId,
      targetPatientId: await getActivePatientIdFromCookies(),
      responses: parsed.data.responses,
      totalScore: score,
      severity: interpretation.severity,
      interpretation: interpretation.text,
      q9Score,
      highRisk,
      assignmentId: parsed.data.assignmentId
        ? (parsed.data.assignmentId as Id<"screeningAssignments">)
        : undefined,
    },
  );

  let alertEmailStatus: "sent" | "skipped" | "failed" = "skipped";

  if (highRisk) {
    try {
      alertEmailStatus = await sendClinicalAlertEmail({
        score,
        q9Score,
        severity: interpretation.label,
      });
    } catch {
      alertEmailStatus = "failed";
    }
  }

  return NextResponse.json({
    ok: true,
    ...result,
    score,
    severity: interpretation.severity,
    interpretation: interpretation.text,
    label: interpretation.label,
    q9Score,
    highRisk,
    alertEmailStatus,
  });
}
