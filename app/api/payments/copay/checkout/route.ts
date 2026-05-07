import { auth, currentUser } from "@clerk/nextjs/server";
import { z } from "zod";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { getStripeServer } from "@/lib/stripe";
import { getActivePatientIdFromCookies } from "@/lib/patient-context-server";

export const runtime = "nodejs";

const schema = z.object({
  appointmentId: z.string().min(1),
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

  const user = await currentUser();
  const email = user?.primaryEmailAddress?.emailAddress ?? null;

  const convex = getConvexServerClient();
  const activePatientId = await getActivePatientIdFromCookies();
  const appointment = await convex.query(
    api.patientAppointments.getByIdForActor,
    {
      actorClerkUserId: userId,
      appointmentId: parsed.data.appointmentId as Id<"appointments">,
    },
  );
  if (!appointment)
    return Response.json({ error: "Appointment not found" }, { status: 404 });

  const copayCents = appointment.copayCents ?? 0;
  if (copayCents <= 0)
    return Response.json({ error: "No copay due" }, { status: 400 });

  const stripe = getStripeServer();
  const baseUrl =
    process.env.APP_BASE_URL ??
    process.env.NEXT_PUBLIC_APP_URL ??
    "http://localhost:3000";

  // Create a Stripe Customer per Clerk user (stored in Convex).
  const account = await convex.mutation(
    api.patientBilling.ensureBillingAccount,
    {
      clerkUserId: userId,
      patientId: (activePatientId ?? appointment.patientId) as Id<"patients">,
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
          unit_amount: copayCents,
          product_data: {
            name: "Copay for teletherapy visit",
          },
        },
      },
    ],
    metadata: {
      kind: "copay",
      appointmentId: String(appointment._id),
      clerkUserId: userId,
      patientId: String(appointment.patientId),
    },
    success_url: `${baseUrl}/patient/appointments/${appointment._id}/confirmed?copay=success`,
    cancel_url: `${baseUrl}/patient/appointments/${appointment._id}/confirmed?copay=cancelled`,
  });

  // Persist a pending payment record so we can reconcile via webhook.
  await convex.mutation(api.patientBilling.createPendingPayment, {
    clerkUserId: userId,
    patientId: appointment.patientId,
    appointmentId: appointment._id,
    kind: "copay",
    amountCents: copayCents,
    stripeCheckoutSessionId: session.id,
  });

  return Response.json({ url: session.url });
}
