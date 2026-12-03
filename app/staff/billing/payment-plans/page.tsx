import Link from "next/link";
import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { getCurrentRole } from "@/lib/auth/server";
import { isStaffRole } from "@/lib/auth/roles";
import { Button } from "@/components/ui/button";
import { PaymentPlansClient } from "./ui";

export default async function StaffBillingPaymentPlansPage() {
  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");
  const role = await getCurrentRole();
  if (!role || !isStaffRole(role)) redirect("/account");

  const convex = getConvexServerClient();
  const [patients, plans] = await Promise.all([
    convex.query(api.patientBilling.listPatientsForPaymentPlans, {
      actorClerkUserId: user.id,
      limit: 100,
    }),
    convex.query(api.patientBilling.listPaymentPlansForStaff, {
      actorClerkUserId: user.id,
      limit: 100,
    }),
  ]);

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-7xl space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">
              Payment plans
            </h1>
            <p className="text-sm text-muted-foreground">
              Create, pause, resume, and cancel patient payment plans.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link href="/staff/billing/statements">Statements</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff/billing/post">Payment posting</Link>
            </Button>
          </div>
        </div>

        <PaymentPlansClient
          clerkUserId={user.id}
          patients={patients}
          plans={plans}
        />
      </section>
    </main>
  );
}
