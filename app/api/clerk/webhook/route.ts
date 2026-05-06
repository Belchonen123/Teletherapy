import { verifyWebhook } from "@clerk/nextjs/webhooks";
import { ConvexHttpClient } from "convex/browser";
import { type NextRequest } from "next/server";

import { api } from "@/convex/_generated/api";
import { normalizeRole } from "@/lib/auth/roles";

export const runtime = "nodejs";

type ClerkEmailAddress = {
  id: string;
  email_address?: string;
  verification?: {
    status?: string;
  };
};

type ClerkWebhookUser = {
  id?: string;
  email_addresses?: ClerkEmailAddress[];
  primary_email_address_id?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  image_url?: string | null;
  public_metadata?: {
    role?: unknown;
  };
  two_factor_enabled?: boolean;
};

function getPrimaryEmail(data: ClerkWebhookUser) {
  const primary = data.email_addresses?.find(
    (email) => email.id === data.primary_email_address_id,
  );

  return primary ?? data.email_addresses?.[0];
}

function getConvexClient() {
  const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;

  if (!convexUrl) {
    throw new Error("NEXT_PUBLIC_CONVEX_URL is required for Clerk webhooks.");
  }

  return new ConvexHttpClient(convexUrl);
}

export async function POST(request: NextRequest) {
  const signingSecret =
    process.env.CLERK_WEBHOOK_SIGNING_SECRET ??
    process.env.CLERK_WEBHOOK_SECRET;

  if (!signingSecret) {
    return Response.json(
      { error: "Missing Clerk webhook signing secret." },
      { status: 500 },
    );
  }

  let event;

  try {
    event = await verifyWebhook(request, { signingSecret });
  } catch {
    return Response.json(
      { error: "Invalid webhook signature." },
      { status: 400 },
    );
  }

  const client = getConvexClient();
  const data = event.data as ClerkWebhookUser;
  const clerkUserId = data.id;
  const webhookEventId =
    request.headers.get("svix-id") ??
    `${event.type}:${clerkUserId}:${Date.now().toString()}`;

  if (!clerkUserId) {
    return Response.json({ error: "Missing Clerk user id." }, { status: 400 });
  }

  if (event.type === "user.deleted") {
    await client.mutation(api.auth.markDeletedFromWebhook, {
      clerkUserId,
      webhookEventId,
      webhookEventType: event.type,
    });

    return Response.json({ ok: true });
  }

  if (event.type === "user.created" || event.type === "user.updated") {
    const primaryEmail = getPrimaryEmail(data);

    await client.mutation(api.auth.upsertFromWebhook, {
      clerkUserId,
      email: primaryEmail?.email_address,
      firstName: data.first_name ?? undefined,
      lastName: data.last_name ?? undefined,
      imageUrl: data.image_url ?? undefined,
      role: normalizeRole(data.public_metadata?.role),
      emailVerified: primaryEmail?.verification?.status === "verified",
      twoFactorEnabled: Boolean(data.two_factor_enabled),
      webhookEventId,
      webhookEventType: event.type,
    });

    return Response.json({ ok: true });
  }

  return Response.json({ ok: true, ignored: event.type });
}
