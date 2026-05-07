import { headers } from "next/headers";
import Stripe from "stripe";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { getStripeServer } from "@/lib/stripe";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) {
    return new Response("Missing STRIPE_WEBHOOK_SECRET", { status: 500 });
  }

  const stripe = getStripeServer();
  const signature = (await headers()).get("stripe-signature");
  if (!signature) return new Response("Missing signature", { status: 400 });

  const rawBody = await req.text();
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, secret);
  } catch (err) {
    return new Response(
      `Webhook Error: ${err instanceof Error ? err.message : "Invalid signature"}`,
      { status: 400 },
    );
  }

  const convex = getConvexServerClient();

  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;
    const kind = session.metadata?.kind ?? null;
    const appointmentId = session.metadata?.appointmentId ?? null;
    const clerkUserId = session.metadata?.clerkUserId ?? null;
    const patientId = session.metadata?.patientId ?? null;

    if (kind && clerkUserId && patientId) {
      await convex.mutation(
        api.patientBilling.markPaymentSucceededByStripeSession,
        {
          clerkUserId,
          patientId: patientId as Id<"patients">,
          stripeCheckoutSessionId: session.id,
          stripePaymentIntentId:
            typeof session.payment_intent === "string"
              ? session.payment_intent
              : undefined,
          appointmentId: appointmentId
            ? (appointmentId as Id<"appointments">)
            : undefined,
        },
      );
    }
  }

  return new Response("ok", { status: 200 });
}
