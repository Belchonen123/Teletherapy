import { auth, currentUser } from "@clerk/nextjs/server";
import { z } from "zod";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { getStripeServer } from "@/lib/stripe";

export const runtime = "nodejs";

const schema = z.object({
  statementId: z.string().min(1),
});

export async function POST(request: Request) {
  const { userId } = await auth();
  if (!userId) return Response.json({ error: "Unauthorized" }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success)
    return Response.json({ error: "Invalid input" }, { status: 400 });

  const convex = getConvexServerClient();
  const checkout = await convex.query(
    api.patientBilling.getStatementCheckoutForActor,
    {
      actorClerkUserId: userId,
      statementId: parsed.data.statementId as Id<"patientStatements">,
    },
  );
  if (!checkout)
    return Response.json({ error: "Statement not found" }, { status: 404 });

  const amountCents = checkout.statement.totalDueCents;
  if (amountCents <= 0)
    return Response.json({ error: "No balance due" }, { status: 400 });

  const user = await currentUser();
  const email =
    user?.primaryEmailAddress?.emailAddress ?? checkout.patient.email ?? null;
  const stripe = getStripeServer();
  const baseUrl =
    process.env.APP_BASE_URL ??
    process.env.NEXT_PUBLIC_APP_URL ??
    "http://localhost:3000";

  const account = await convex.mutation(
    api.patientBilling.ensureBillingAccount,
    {
      clerkUserId: userId,
      patientId: checkout.patient._id,
      email: email ?? undefined,
    },
  );
  if (!account)
    return Response.json(
      { error: "Billing account unavailable" },
      { status: 500 },
    );

  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    customer: account.stripeCustomerId ?? undefined,
    customer_email: account.stripeCustomerId ? undefined : (email ?? undefined),
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: amountCents,
          product_data: {
            name: "Teletherapy statement payment",
          },
        },
      },
    ],
    metadata: {
      kind: "statement",
      statementId: String(checkout.statement._id),
      clerkUserId: userId,
      patientId: String(checkout.patient._id),
    },
    success_url: `${baseUrl}/patient/billing?payment=success`,
    cancel_url: `${baseUrl}/patient/billing?payment=cancelled`,
  });

  await convex.mutation(api.patientBilling.createPendingPayment, {
    clerkUserId: userId,
    patientId: checkout.patient._id,
    statementId: checkout.statement._id,
    kind: "statement",
    amountCents,
    stripeCheckoutSessionId: session.id,
  });

  return Response.json({ url: session.url });
}
