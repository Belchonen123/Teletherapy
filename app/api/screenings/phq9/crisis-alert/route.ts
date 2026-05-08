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
  phq9AlertSchema,
  scorePhq9,
} from "@/lib/phq9";

export const runtime = "nodejs";

async function sendImmediateAlertEmail(q9Score: number, totalScore: number) {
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
    subject: "Immediate PHQ-9 item 9 alert",
    html: `
      <h2>Immediate PHQ-9 item 9 alert</h2>
      <p>A patient selected a response above zero for PHQ-9 item 9.</p>
      <p><strong>Item 9 score:</strong> ${q9Score}</p>
      <p><strong>Current partial score:</strong> ${totalScore}</p>
      <p>Please review the clinical alerts queue immediately.</p>
    `,
  });

  return "sent" as const;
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

  const parsed = phq9AlertSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Unable to read the screening response." },
      { status: 400 },
    );
  }

  const q9Score = getQuestionNineScore(parsed.data.responses);

  if (q9Score <= 0) {
    return NextResponse.json({
      ok: true,
      alertTriggered: false,
      alertEmailStatus: "skipped",
    });
  }

  const totalScore = scorePhq9(parsed.data.responses);
  const interpretation = getPhq9Interpretation(totalScore);
  const result =
    parsed.data.responses.length === 9
      ? await getConvexServerClient().mutation(api.screenings.recordPhq9, {
          clerkUserId: userId,
          targetPatientId: await getActivePatientIdFromCookies(),
          responses: parsed.data.responses,
          totalScore,
          severity: interpretation.severity,
          interpretation: interpretation.text,
          q9Score,
          highRisk: true,
          assignmentId: parsed.data.assignmentId
            ? (parsed.data.assignmentId as Id<"screeningAssignments">)
            : undefined,
        })
      : await getConvexServerClient().mutation(
          api.screenings.triggerPhq9SafetyAlert,
          {
            clerkUserId: userId,
            targetPatientId: await getActivePatientIdFromCookies(),
            responses: parsed.data.responses,
            totalScore,
            q9Score,
          },
        );

  let alertEmailStatus: "sent" | "skipped" | "failed" = "skipped";

  try {
    alertEmailStatus = await sendImmediateAlertEmail(q9Score, totalScore);
  } catch {
    alertEmailStatus = "failed";
  }

  return NextResponse.json({
    ok: true,
    alertTriggered: true,
    ...result,
    score: totalScore,
    severity: interpretation.severity,
    interpretation: interpretation.text,
    label: interpretation.label,
    alertEmailStatus,
  });
}
