import { ShieldCheck } from "lucide-react";
import Link from "next/link";

import { CostMeter } from "@/components/admin/cost-meter";
import { ComplianceConsole } from "@/components/admin/compliance-console";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import { getDevRoleOverride, requireRole } from "@/lib/auth/server";
import { getConvexServerClient } from "@/lib/convex-server";

export default async function AdminComplianceConsolePage() {
  const { clerkUserId } = await requireRole("admin");
  const devRole = await getDevRoleOverride();
  const convex = getConvexServerClient();
  const [ledger, readiness, vendors, controls] = await Promise.all([
    convex.query(api.aiWorkforce.getLedger, {
      actorClerkUserId: clerkUserId,
      days: 7,
    }),
    convex.query(api.launchReadiness.getLaunchReadiness, {
      actorClerkUserId: clerkUserId,
    }),
    convex.query(api.vendorMatrix.list, {
      actorClerkUserId: clerkUserId,
    }),
    convex.query(api.compliance.getControlsSummary, {
      actorClerkUserId: clerkUserId,
    }),
  ]);

  return (
    <main className="min-h-screen bg-background px-5 py-8 text-foreground sm:px-8">
      <section className="mx-auto max-w-7xl space-y-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <Badge variant="secondary" className="mb-2">
              Admin compliance
            </Badge>
            <h1 className="flex items-center gap-2 text-3xl font-semibold tracking-normal">
              <ShieldCheck className="size-7" aria-hidden="true" />
              Compliance Console
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
              Launch gates, AI vendor readiness, cost ceilings, and governance
              evidence for the virtual worker layer.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">Role: {devRole ?? "admin"}</Badge>
            <Button asChild variant="outline">
              <Link href="/staff/ai-workforce">AI Workforce Ledger</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/admin">Admin</Link>
            </Button>
          </div>
        </div>

        <CostMeter
          workers={ledger.workers}
          totalCostCents={ledger.totalCostCents}
        />
        <ComplianceConsole
          readiness={readiness}
          vendors={vendors}
          controls={controls}
        />
      </section>
    </main>
  );
}
