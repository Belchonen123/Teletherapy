import Link from "next/link";
import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { getCurrentRole } from "@/lib/auth/server";
import { isStaffRole } from "@/lib/auth/roles";
import { Button } from "@/components/ui/button";
import { EraProcessingClient } from "./ui";

export default async function StaffEraPage() {
  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");
  const role = await getCurrentRole();
  if (!role || !isStaffRole(role)) redirect("/account");

  const convex = getConvexServerClient();
  const [unmatched, recentFiles, recentPayments, claimOptions] =
    await Promise.all([
      convex.query(api.era.listUnmatched, {
        actorClerkUserId: user.id,
        limit: 50,
      }),
      convex.query(api.era.listRecentFiles, {
        actorClerkUserId: user.id,
        limit: 10,
      }),
      convex.query(api.era.listRecentPayments, {
        actorClerkUserId: user.id,
        limit: 25,
      }),
      convex.query(api.claims.listClaimsForStaff, {
        actorClerkUserId: user.id,
      }),
    ]);

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-7xl space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">
              ERA processing
            </h1>
            <p className="text-sm text-muted-foreground">
              Import 835 files, post matched payments, and resolve unmatched
              claim payments.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link href="/staff/billing/claims">Claims</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff">Staff</Link>
            </Button>
          </div>
        </div>

        <EraProcessingClient
          clerkUserId={user.id}
          recentFiles={recentFiles}
          recentPayments={recentPayments}
          unmatched={unmatched}
          claimOptions={claimOptions}
        />
      </section>
    </main>
  );
}
