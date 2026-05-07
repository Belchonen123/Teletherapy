import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { requireRole } from "@/lib/auth/server";

import { WaitlistClient } from "./waitlist-client";

export default async function PatientWaitlistPage() {
  const { clerkUserId } = await requireRole([
    "patient",
    "therapist",
    "supervisor",
    "admin",
  ]);
  const convex = getConvexServerClient();

  const [entries, offers] = await Promise.all([
    convex.query(api.waitlist.myEntries, { actorClerkUserId: clerkUserId }),
    convex.query(api.waitlist.myOffers, { actorClerkUserId: clerkUserId }),
  ]);

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <WaitlistClient
        clerkUserId={clerkUserId}
        initialEntries={entries}
        initialOffers={offers}
      />
    </main>
  );
}
