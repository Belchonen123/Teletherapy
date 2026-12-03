import Link from "next/link";
import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { getCurrentRole } from "@/lib/auth/server";
import { isStaffRole } from "@/lib/auth/roles";
import {
  getClearinghouseConfig,
  getOptumSandboxReadiness,
} from "@/lib/clearinghouse/config";
import { Button } from "@/components/ui/button";
import { ClaimReplayLab } from "@/components/staff/billing/claim-replay-lab";

export default async function ClaimReplayLabPage() {
  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");
  const role = await getCurrentRole();
  if (!role || !isStaffRole(role)) redirect("/account");

  const clearinghouse = getClearinghouseConfig();
  const optumSandboxReadiness = getOptumSandboxReadiness();

  return (
    <main className="min-h-screen overflow-x-hidden bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto min-w-0 max-w-7xl space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <p className="text-sm font-medium text-muted-foreground">
              Billing / QA
            </p>
            <h1 className="text-2xl font-semibold tracking-tight">
              Claim Replay Lab
            </h1>
            <p className="max-w-3xl text-sm text-muted-foreground">
              Run synthetic clearinghouse scenarios from claim generation through
              mock acknowledgments, ERA posting, patient responsibility, and
              denial handoff. No production claims are sent from this page.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/staff/billing">
              <ArrowLeft className="mr-2 size-4" aria-hidden="true" />
              Billing
            </Link>
          </Button>
        </div>

        <ClaimReplayLab
          actorClerkUserId={user.id}
          clearinghouseMode={clearinghouse.mode}
          clearinghouseVendor={clearinghouse.vendor}
          claimsTestOnly={clearinghouse.claimsTestOnly}
          optumSandboxReadiness={optumSandboxReadiness}
        />
      </section>
    </main>
  );
}
