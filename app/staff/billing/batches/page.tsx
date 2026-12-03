import Link from "next/link";
import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { getCurrentRole } from "@/lib/auth/server";
import { isStaffRole } from "@/lib/auth/roles";
import { Button } from "@/components/ui/button";
import { PostingBatchesClient } from "./ui";

export default async function StaffBillingBatchesPage() {
  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");
  const role = await getCurrentRole();
  if (!role || !isStaffRole(role)) redirect("/account");

  const convex = getConvexServerClient();
  const batches = await convex.query(api.claims.listPostingBatchesForStaff, {
    actorClerkUserId: user.id,
    limit: 50,
  });

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-7xl space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">
              Cash posting batches
            </h1>
            <p className="text-sm text-muted-foreground">
              Group payments received on the same date and balance posted
              dollars to total cash received.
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

        <PostingBatchesClient clerkUserId={user.id} batches={batches} />
      </section>
    </main>
  );
}
