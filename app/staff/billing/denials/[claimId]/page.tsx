import Link from "next/link";
import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { getCurrentRole } from "@/lib/auth/server";
import { isStaffRole } from "@/lib/auth/roles";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DenialAppealClient } from "./ui";

export default async function DenialDetailPage(props: {
  params: Promise<{ claimId: string }>;
}) {
  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");
  const role = await getCurrentRole();
  if (!role || !isStaffRole(role)) redirect("/account");

  const { claimId } = await props.params;
  const convex = getConvexServerClient();

  const detail = await convex.query(api.claims.getClaimDetailForStaff, {
    actorClerkUserId: user.id,
    claimId: claimId as Id<"claims">,
  });
  const selected = detail?.claim ?? null;

  if (
    !selected ||
    (selected.status !== "denied" && selected.status !== "rejected_by_payer")
  ) {
    return (
      <main className="min-h-screen bg-background px-4 py-10 text-foreground sm:px-6">
        <p className="text-sm text-muted-foreground">
          Appealable denied or rejected claim not found.
        </p>
        <Button asChild variant="outline" className="mt-3">
          <Link href="/staff/billing/denials">Back</Link>
        </Button>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-6xl space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <Badge variant="secondary">
              {selected.status.replaceAll("_", " ")}
            </Badge>
            <h1 className="text-2xl font-semibold tracking-tight">
              Appeal workflow
            </h1>
            <p className="text-sm text-muted-foreground">
              AI drafts are always editable. Track outcomes and turnaround time
              here.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/staff/billing/denials">Back</Link>
          </Button>
        </div>

        <Card className="p-4">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge variant="outline">{selected.clearinghouse}</Badge>
            <Badge variant="outline">
              Charges: {selected.chargeIds.length}
            </Badge>
            <Badge variant="outline">
              Payer: {selected.payerName ?? "Unknown"}
            </Badge>
          </div>
          {selected.rejectionReason ? (
            <p className="mt-2 text-sm text-destructive">
              {selected.rejectionReason}
            </p>
          ) : null}
        </Card>

        <DenialAppealClient
          clerkUserId={user.id}
          claimId={selected._id as Id<"claims">}
        />
      </section>
    </main>
  );
}
