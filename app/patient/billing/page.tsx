import Link from "next/link";
import { DollarSign, CreditCard } from "lucide-react";
import { auth } from "@clerk/nextjs/server";

import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { requireRole } from "@/lib/auth/server";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default async function PatientBillingPage() {
  await requireRole(["patient", "therapist", "supervisor", "admin"]);
  const { userId } = await auth();
  if (!userId) {
    return (
      <main className="min-h-screen bg-background px-4 py-12 text-sm text-muted-foreground sm:px-6">
        Please sign in.
      </main>
    );
  }

  const convex = getConvexServerClient();
  const balance = await convex.query(api.patientBilling.getBalanceForActor, {
    actorClerkUserId: userId,
  });

  const cents = balance?.balanceCents ?? 0;

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-3xl space-y-5">
        <div>
          <Badge variant="secondary" className="mb-3">
            Billing
          </Badge>
          <h1 className="text-3xl font-semibold tracking-tight">
            Payments and statements
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Clear, plain-language billing. If something looks wrong, contact the
            clinic.
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <DollarSign className="size-5" aria-hidden="true" />
              Current balance
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm text-muted-foreground">
            <p className="text-2xl font-semibold text-foreground">
              ${(cents / 100).toFixed(2)}
            </p>
            <p>
              This includes any coinsurance or patient responsibility created
              after payer processing.
            </p>
            <Button asChild disabled={cents <= 0}>
              <Link href="/account">
                <CreditCard className="mr-2 size-4" aria-hidden="true" />
                Pay now
              </Link>
            </Button>
            <p className="text-xs text-muted-foreground">
              Payment plans and one-click statement links are coming next;
              Stripe must be fully configured first.
            </p>
          </CardContent>
        </Card>

        <Button asChild variant="outline">
          <Link href="/account">Back</Link>
        </Button>
      </section>
    </main>
  );
}
