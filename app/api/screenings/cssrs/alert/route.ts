import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { Resend } from "resend";

import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import {
  cssrsSubmitSchema,
  getCssrsOutcome,
  toScreeningResponses,
} from "@/lib/cssrs";

export const runtime = "nodejs";

type ChannelStatus = "pending" | "sent" | "skipped" | "failed";

async function sendEmailAlert(args: {
  riskLevel: string;
  label: string;
  reasons: string[];
}) {
  const resendApiKey = process.env.RESEND_API_KEY;
  const notifyEmail =
    process.env.CSSRS_ON_CALL_EMAIL ?? process.env.CLINICAL_ALERT_NOTIFY_EMAIL;
  const fromEmail =
    process.env.CSSRS_ALERT_FROM_EMAIL ??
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
    subject: `C-SSRS ${args.riskLevel} alert needs immediate review`,
    html: `
      <h2>C-SSRS safety alert</h2>
      <p>A patient triggered a C-SSRS ${args.label} pathway.</p>
      <p><strong>Risk level:</strong> ${args.riskLevel}</p>
      <p><strong>Positive high-risk items:</strong> ${args.reasons.join(", ") || "not provided"}</p>
      <p>Please open the clinical dashboard and document contact response time.</p>
    `,
  });

  return "sent" as const;
}

async function sendSmsAlert(args: { riskLevel: string; label: string }) {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_PHONE_NUMBER;
  const to = process.env.CSSRS_ON_CALL_SMS_TO;

  if (!accountSid || !authToken || !from || !to) {
    return "skipped" as const;
  }

  const body = new URLSearchParams({
    To: to,
    From: from,
    Body: `C-SSRS ${args.riskLevel} alert: ${args.label}. Open the Teletherapy clinical dashboard and document contact response time.`,
  });
  const response = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`,
    {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
    },
  );

  if (!response.ok) {
    throw new Error(`Twilio SMS failed with ${response.status}`);
  }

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

  const parsed = cssrsSubmitSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Unable to read the C-SSRS response." },
      { status: 400 },
    );
  }

  const outcome = getCssrsOutcome(parsed.data.responses);

  if (!outcome.highRisk) {
    return NextResponse.json({
      ok: true,
      alertTriggered: false,
      riskLevel: outcome.riskLevel,
    });
  }

  const convex = getConvexServerClient();
  const alert = await convex.mutation(api.screenings.triggerCssrsAlert, {
    clerkUserId: userId,
    responses: toScreeningResponses(parsed.data.responses),
    riskLevel: outcome.riskLevel,
    totalScore: outcome.score,
    message: outcome.interpretation,
  });

  let emailStatus: ChannelStatus = "pending";
  let smsStatus: ChannelStatus = "pending";
  const errors: string[] = [];

  try {
    emailStatus = await sendEmailAlert({
      riskLevel: outcome.riskLevel,
      label: outcome.label,
      reasons: outcome.highRiskReasons,
    });
  } catch (error) {
    emailStatus = "failed";
    errors.push(error instanceof Error ? error.message : "Email alert failed.");
  }

  try {
    smsStatus = await sendSmsAlert({
      riskLevel: outcome.riskLevel,
      label: outcome.label,
    });
  } catch (error) {
    smsStatus = "failed";
    errors.push(error instanceof Error ? error.message : "SMS alert failed.");
  }

  await convex.mutation(api.screenings.updateCssrsAlertNotifications, {
    alertId: alert.alertId,
    emailStatus,
    smsStatus,
    primaryTherapistStatus: "not_assigned",
    channelErrors: errors.length ? errors.join("; ") : undefined,
  });

  return NextResponse.json({
    ok: true,
    alertTriggered: true,
    ...alert,
    riskLevel: outcome.riskLevel,
    label: outcome.label,
    interpretation: outcome.interpretation,
    emailStatus,
    smsStatus,
    primaryTherapistStatus: "not_assigned",
  });
}
