import Link from "next/link";
import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { FileSearch, Plus } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { getCurrentRole, getDevRoleOverride } from "@/lib/auth/server";
import { isStaffRole } from "@/lib/auth/roles";
import { Button } from "@/components/ui/button";
import { ClaimsWorklist } from "./claims-worklist";
import { MedicaidClaimReadiness } from "./medicaid-readiness";

type ClaimListRow = {
  _id: Id<"claims">;
  chargeIds: Id<"charges">[];
  status: string;
  clearinghouse: string;
  payerName?: string | null;
  payerCategory?: string | null;
  payerSequence?: string | null;
  submittedAt?: number | null;
  daysFromDosToSubmission?: number | null;
  rejectionReason?: string | null;
  externalClaimId?: string | null;
  patientId?: Id<"patients"> | null;
  patientDisplayName: string;
  therapistId?: Id<"therapists"> | null;
  therapistDisplayName: string;
  visitType?: string | null;
  modality?: string | null;
  earliestDosUtcMs?: number | null;
  latestDosUtcMs?: number | null;
  cpts: string[];
  modifiers: string[];
  placeOfService?: string | null;
  icd10: string[];
  expectedCents: number;
  paidCents: number;
  outstandingCents: number;
  chargeStatuses: string[];
};

export default async function StaffClaimsPage() {
  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");
  const role = await getCurrentRole();
  const devRole = await getDevRoleOverride();
  if (!role || !isStaffRole(role)) redirect("/account");

  const convex = getConvexServerClient();
  const claims = (await convex.query(api.claims.listClaimsForStaff, {
    actorClerkUserId: user.id,
    devRole,
  })) as ClaimListRow[];

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-7xl space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">Claims</h1>
            <p className="text-sm text-muted-foreground">
              Submit claims through Billing Bot, then track payer status,
              coding, provider, visit, and patient context from this worklist.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild>
              <Link href="/staff/billing/scrub">
                <FileSearch className="mr-2 size-4" aria-hidden="true" />
                Submit new claim
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff/billing/drafts">
                <Plus className="mr-2 size-4" aria-hidden="true" />
                Add bill
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff/billing/appeals">Appeals</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff/billing/denials">Denials</Link>
            </Button>
          </div>
        </div>

        <MedicaidClaimReadiness />

        <ClaimsWorklist claims={claims} />
      </section>
    </main>
  );
}
