import { z } from "zod";

import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";

export const runtime = "nodejs";

const schema = z.object({
  From: z.string().min(1),
  Body: z.string().min(1),
});

export async function POST(request: Request) {
  // Twilio sends form-encoded webhooks.
  const form = await request.formData();
  const parsed = schema.safeParse({
    From: form.get("From"),
    Body: form.get("Body"),
  });

  if (!parsed.success) {
    return new Response("ok", { status: 200 });
  }

  // Do not log PHI. This is best-effort intent detection and routing.
  await getConvexServerClient().mutation(api.reminders.handleInboundSms, {
    from: parsed.data.From,
    body: parsed.data.Body,
  });

  // Simple TwiML-ish response isn't required for inbound SMS webhooks; 200 is enough.
  return new Response("ok", { status: 200 });
}

