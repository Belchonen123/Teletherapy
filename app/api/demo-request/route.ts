import { ConvexError } from "convex/values";
import { Resend } from "resend";
import { z } from "zod";

import { api } from "@/convex/_generated/api";
import { type Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { demoRequestSchema } from "@/lib/demo-request-schema";

export const runtime = "nodejs";

function getClientIp(request: Request) {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    request.headers.get("x-real-ip") ??
    "local"
  );
}

async function hashRateLimitKey(value: string) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);

  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function getNotificationHtml(values: z.infer<typeof demoRequestSchema>) {
  return `
    <h2>New Teletherapy demo request</h2>
    <p><strong>Clinic:</strong> ${values.clinicName}</p>
    <p><strong>Contact:</strong> ${values.contactName}</p>
    <p><strong>Email:</strong> ${values.email}</p>
    <p><strong>Phone:</strong> ${values.phone}</p>
    <p><strong>Therapists:</strong> ${values.numberOfTherapists}</p>
    <p><strong>Current EHR:</strong> ${values.currentEhr}</p>
    <p><strong>Biggest pain point:</strong></p>
    <p>${values.biggestPainPoint.replace(/\n/g, "<br />")}</p>
  `;
}

async function sendNotification(values: z.infer<typeof demoRequestSchema>) {
  const resendApiKey = process.env.RESEND_API_KEY;
  const notifyEmail = process.env.DEMO_REQUEST_NOTIFY_EMAIL;
  const fromEmail =
    process.env.DEMO_REQUEST_FROM_EMAIL ??
    "Teletherapy <onboarding@resend.dev>";

  if (!resendApiKey || !notifyEmail) {
    return { status: "skipped" as const };
  }

  const resend = new Resend(resendApiKey);

  await resend.emails.send({
    from: fromEmail,
    to: notifyEmail,
    subject: `New demo request: ${values.clinicName}`,
    html: getNotificationHtml(values),
    replyTo: values.email,
  });

  return { status: "sent" as const };
}

export async function POST(request: Request) {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const parsed = demoRequestSchema.safeParse(body);

  if (!parsed.success) {
    return Response.json(
      {
        error: "Please fix the highlighted fields.",
        issues: parsed.error.flatten(),
      },
      { status: 400 },
    );
  }

  if (parsed.data.website) {
    return Response.json({ ok: true, spam: true });
  }

  const { website, ...demoRequest } = parsed.data;
  void website;
  const rateLimitKey = await hashRateLimitKey(
    `${getClientIp(request)}:${demoRequest.email.toLowerCase()}`,
  );
  const convex = getConvexServerClient();
  let requestId: Id<"demoRequests">;

  try {
    requestId = await convex.mutation(api.demoRequests.create, {
      ...demoRequest,
      userAgent: request.headers.get("user-agent") ?? undefined,
      source: "landing_page",
      rateLimitKey,
    });
  } catch (error) {
    const rawMessage =
      error instanceof ConvexError || error instanceof Error
        ? error.message
        : "";
    const message = rawMessage.includes("Too many demo requests")
      ? "Too many demo requests. Please try again later."
      : "Unable to save request.";
    const status = message.includes("Too many demo requests") ? 429 : 500;

    return Response.json({ error: message }, { status });
  }

  let notificationStatus: "sent" | "skipped" | "failed" = "skipped";
  let notificationError: string | undefined;

  try {
    const result = await sendNotification(demoRequest);
    notificationStatus = result.status;
  } catch (error) {
    notificationStatus = "failed";
    notificationError =
      error instanceof Error ? error.message : "Email notification failed.";
  }

  await convex.mutation(api.demoRequests.markNotification, {
    id: requestId,
    status: notificationStatus,
    error: notificationError,
  });

  return Response.json({
    ok: true,
    id: requestId,
    emailSent: notificationStatus === "sent",
    emailSkipped: notificationStatus === "skipped",
  });
}
