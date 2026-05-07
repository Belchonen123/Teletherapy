import Link from "next/link";
import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { ShieldAlert } from "lucide-react";

import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { getCurrentRole } from "@/lib/auth/server";
import { isStaffRole } from "@/lib/auth/roles";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

function fmtDate(ms: number) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "2-digit",
    year: "numeric",
  }).format(new Date(ms));
}

export default async function CredentialingPage() {
  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");
  const role = await getCurrentRole();
  if (!role || !isStaffRole(role)) redirect("/account");

  const convex = getConvexServerClient();
  const [providers, deadlines] = await Promise.all([
    convex.query(api.credentialing.listProvidersForStaff, {
      actorClerkUserId: user.id,
      limit: 50,
    }),
    convex.query(api.credentialing.listUpcoming, {
      actorClerkUserId: user.id,
      limit: 50,
    }),
  ]);

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-7xl space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight">
              Credentialing
            </h1>
            <p className="text-sm text-muted-foreground">
              Monitor deadlines (licenses, CAQH, malpractice, Medicaid
              revalidation, payer re-credentialing).
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link href="/staff">Staff</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff/billing/ar">Billing</Link>
            </Button>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
          <Card className="p-4">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <ShieldAlert className="size-4 text-primary" aria-hidden="true" />
              Providers
            </div>
            <div className="mt-3 space-y-2">
              {providers.map((p) => (
                <div
                  key={String(p._id)}
                  className="flex items-center justify-between gap-3 rounded-md border p-3"
                >
                  <div>
                    <div className="text-sm font-medium">{p.displayName}</div>
                    <div className="text-xs text-muted-foreground">
                      {p.email}
                    </div>
                  </div>
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/staff/credentialing/providers/${p._id}`}>
                      View
                    </Link>
                  </Button>
                </div>
              ))}
            </div>
          </Card>

          <Card className="p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-semibold">Upcoming deadlines</div>
              <Badge variant="outline">{deadlines.length}</Badge>
            </div>
            <div className="mt-3 space-y-2">
              {deadlines.length === 0 ? (
                <div className="text-sm text-muted-foreground">
                  No upcoming deadlines.
                </div>
              ) : (
                deadlines.map((d) => (
                  <div key={String(d._id)} className="rounded-md border p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="secondary">
                        {d.kind.replaceAll("_", " ")}
                      </Badge>
                      {d.payerName ? (
                        <Badge variant="outline">{d.payerName}</Badge>
                      ) : null}
                      {d.stateCode ? (
                        <Badge variant="outline">{d.stateCode}</Badge>
                      ) : null}
                      <span className="text-xs text-muted-foreground">
                        Due {fmtDate(d.dueAt)}
                      </span>
                    </div>
                    <p className="mt-2 text-sm font-medium">{d.title}</p>
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      </section>
    </main>
  );
}
