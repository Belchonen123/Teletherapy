import Link from "next/link";
import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { getCurrentRole, getDevRoleOverride } from "@/lib/auth/server";
import { isStaffRole } from "@/lib/auth/roles";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { BillingScrubClient } from "./ui";

export default async function BillingScrubPage() {
  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");
  const role = await getCurrentRole();
  const devRole = await getDevRoleOverride();
  if (!role || !isStaffRole(role)) redirect("/account");

  const convex = getConvexServerClient();
  const charges = await convex.query(
    api.billingBot.listApprovedChargesForStaff,
    {
      actorClerkUserId: user.id,
      devRole,
      limit: 80,
    },
  );
  const impact = await convex.query(api.billingBot.getImpactReport, {
    actorClerkUserId: user.id,
    devRole,
    days: 7,
  });

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-7xl space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">
              Billing Bot
            </h1>
            <p className="text-sm text-muted-foreground">
              Pre-submission claim scrubber (modifier/POS/diagnosis/time
              limits). AI is BAA-gated.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link href="/staff/billing/claims">Claims</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff/billing/ar">A/R</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff/billing/replay-lab">Replay Lab</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff">Staff</Link>
            </Button>
          </div>
        </div>

        <Card className="p-4">
          <BillingScrubClient
            clerkUserId={user.id}
            devRole={devRole}
            initialCharges={charges}
            initialImpact={impact}
          />
        </Card>
      </section>
    </main>
  );
}
