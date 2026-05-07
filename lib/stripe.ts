import Stripe from "stripe";

export function getStripeServer() {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) {
    throw new Error("Missing STRIPE_SECRET_KEY");
  }
  // Keep API version pinned for consistent webhook parsing.
  return new Stripe(key, { apiVersion: "2024-06-20" });
}

