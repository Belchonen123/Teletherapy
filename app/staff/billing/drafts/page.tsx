import Link from "next/link";
import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { getCurrentRole, getDevRoleOverride } from "@/lib/auth/server";
import { isStaffRole } from "@/lib/auth/roles";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DraftChargesClient } from "./ui";
import { ClaimsWorklist, type ClaimListRow } from "../claims/claims-worklist";

export default async function BillingDraftsPage() {
  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");
  const role = await getCurrentRole();
  const devRole = await getDevRoleOverride();
  if (!role || !isStaffRole(role)) redirect("/account");

  const convex = getConvexServerClient();
  const drafts = await convex.query(api.claims.listDraftChargesForStaff, {
    actorClerkUserId: user.id,
    devRole,
    limit: 100,
  });
  const held = await convex.query(api.claims.listHeldChargesForStaff, {
    actorClerkUserId: user.id,
    devRole,
    limit: 100,
  });
  const claims = (await convex.query(api.claims.listClaimsForStaff, {
    actorClerkUserId: user.id,
    devRole,
  })) as ClaimListRow[];
  const billableVisits = await convex.query(
    api.claims.listBillableVisitsForStaff,
    {
      actorClerkUserId: user.id,
      devRole,
      limit: 150,
    },
  );
  const authorizationAlerts = await convex.query(
    api.authorizations.listBurnDownAlertsForStaff,
    {
      actorClerkUserId: user.id,
      devRole,
      days: 14,
    },
  );

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-7xl space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">
              Billing queue
            </h1>
            <p className="text-sm text-muted-foreground">
              Work draft charges, held items, and submitted claims from one
              searchable queue.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild>
              <Link href="/staff/billing/scrub">Submit new claim</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff/billing/ar">A/R</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff/billing/claims">Claims</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff">Staff</Link>
            </Button>
          </div>
        </div>

        <Card className="p-4">
          <DraftChargesClient
            clerkUserId={user.id}
            initialDrafts={drafts}
            initialHeld={held}
            initialBillableVisits={billableVisits}
            authorizationAlerts={authorizationAlerts}
            devRole={devRole}
          />
        </Card>

        <div className="space-y-2">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">
              All submitted claims
            </h2>
            <p className="text-sm text-muted-foreground">
              Every claim row opens to the full claim detail, with ledger access
              when a patient is linked.
            </p>
          </div>
          <ClaimsWorklist claims={claims} />
        </div>
      </section>
    </main>
  );
}
