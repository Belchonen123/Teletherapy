import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { requireRole } from "@/lib/auth/server";

import { AdminWaitlistClient } from "./waitlist-client";

export default async function AdminWaitlistPage() {
  const { clerkUserId } = await requireRole(["admin", "supervisor"]);
  const convex = getConvexServerClient();

  const entries = await convex.query(api.waitlist.adminList, {
    actorClerkUserId: clerkUserId,
    status: "active",
  });

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <AdminWaitlistClient clerkUserId={clerkUserId} initialEntries={entries} />
    </main>
  );
}
