import Link from "next/link";
import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { getCurrentRole } from "@/lib/auth/server";
import { isStaffRole } from "@/lib/auth/roles";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ProviderCredentialingClient } from "./ui";

export default async function ProviderCredentialingPage({
  params,
}: {
  params: Promise<{ therapistId: string }>;
}) {
  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");
  const role = await getCurrentRole();
  if (!role || !isStaffRole(role)) redirect("/account");

  const { therapistId } = await params;
  const convex = getConvexServerClient();

  const provider = await convex.query(api.therapists.getByIdInternal, {
    therapistId: therapistId as Id<"therapists">,
  });
  if (!provider) redirect("/staff/credentialing");

  const deadlines = await convex.query(api.credentialing.listUpcoming, {
    actorClerkUserId: user.id,
    therapistId: provider._id,
    limit: 100,
  });
  const payerCredentials = await convex.query(
    api.credentialing.listPayerCredentialsForTherapist,
    {
      actorClerkUserId: user.id,
      therapistId: provider._id,
    },
  );

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-5xl space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">
              {provider.displayName}
            </h1>
            <p className="text-sm text-muted-foreground">
              Provider credentialing record (single source of truth).
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link href="/staff/credentialing">Credentialing list</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff/billing/scrub">Billing Bot</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff">Staff dashboard</Link>
            </Button>
          </div>
        </div>

        <Card className="p-4">
          <ProviderCredentialingClient
            clerkUserId={user.id}
            therapistId={provider._id}
            initialDeadlines={deadlines}
            initialPayerCredentials={payerCredentials}
          />
        </Card>
      </section>
    </main>
  );
}
