import { currentUser } from "@clerk/nextjs/server";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AiWorkforceLedger } from "@/components/staff/ai-workforce-ledger";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import { getCurrentRole } from "@/lib/auth/server";
import { isStaffRole } from "@/lib/auth/roles";
import { getConvexServerClient } from "@/lib/convex-server";

export default async function StaffAiWorkforcePage() {
  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");

  const role = await getCurrentRole();
  if (!role || !isStaffRole(role)) redirect("/account");

  const convex = getConvexServerClient();
  const ledger = await convex.query(api.aiWorkforce.getLedger, {
    actorClerkUserId: user.id,
    days: 7,
  });

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-7xl space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <Badge variant="secondary" className="mb-2">
              Governance
            </Badge>
            <h1 className="flex items-center gap-2 text-3xl font-semibold tracking-normal">
              <ShieldCheck className="size-7" aria-hidden="true" />
              AI Workforce Ledger
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
              Worker spend, action outcomes, workflow cost rollups, and open
              escalation pressure for local launch review.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link href="/staff/agent-inbox">Agent Inbox</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff">
                <ArrowLeft className="size-4" aria-hidden="true" />
                Staff
              </Link>
            </Button>
          </div>
        </div>

        <AiWorkforceLedger ledger={ledger} />
      </section>
    </main>
  );
}
