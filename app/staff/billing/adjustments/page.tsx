import Link from "next/link";
import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { getCurrentRole } from "@/lib/auth/server";
import { isStaffRole } from "@/lib/auth/roles";
import { Button } from "@/components/ui/button";
import { AdjustmentClient } from "./ui";

export default async function StaffBillingAdjustmentsPage() {
  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");
  const role = await getCurrentRole();
  if (!role || !isStaffRole(role)) redirect("/account");

  const convex = getConvexServerClient();
  const claims = await convex.query(api.claims.listClaimsForStaff, {
    actorClerkUserId: user.id,
  });

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-7xl space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">
              Adjustments and write-offs
            </h1>
            <p className="text-sm text-muted-foreground">
              Post audited charge adjustments for contractual, bad debt, small
              balance, provider error, payer error, and timely filing losses.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link href="/staff/billing/post">Payment posting</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff/billing/claims">Claims</Link>
            </Button>
          </div>
        </div>

        <AdjustmentClient clerkUserId={user.id} claims={claims} />
      </section>
    </main>
  );
}
