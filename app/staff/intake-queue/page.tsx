import { currentUser } from "@clerk/nextjs/server";
import { ClipboardList } from "lucide-react";
import { redirect } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { api } from "@/convex/_generated/api";
import { getCurrentRole } from "@/lib/auth/server";
import { isStaffRole } from "@/lib/auth/roles";
import { getConvexServerClient } from "@/lib/convex-server";

export default async function IntakeQueuePage() {
  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");

  const role = await getCurrentRole();
  if (!role || !isStaffRole(role)) redirect("/account");

  const rows = await getConvexServerClient().query(
    api.intake.listStalledIntakes,
    {
      actorClerkUserId: user.id,
      status: "started",
    },
  );

  return (
    <main className="min-h-screen bg-background text-foreground">
      <section className="mx-auto w-full max-w-6xl px-5 py-8 sm:px-8 lg:px-10">
        <Badge variant="secondary" className="mb-3">
          Iris
        </Badge>
        <h1 className="flex items-center gap-2 text-3xl font-semibold tracking-normal">
          <ClipboardList className="size-7" aria-hidden="true" />
          Intake Queue
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
          Stalled and escalated intake sessions from the patient wizard and
          Maya handoffs.
        </p>

        <div className="mt-6 divide-y rounded-lg border bg-card">
          {rows.length ? (
            rows.map((row) => (
              <article key={String(row._id)} className="p-4">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">
                        {row.patientDisplayName ?? row.leadPhone ?? "Intake"}
                      </span>
                      <Badge variant="outline">{row.status}</Badge>
                      {row.riskLevel ? (
                        <Badge
                          variant={
                            row.riskLevel === "red"
                              ? "destructive"
                              : row.riskLevel === "yellow"
                                ? "secondary"
                                : "outline"
                          }
                        >
                          {row.riskLevel}
                        </Badge>
                      ) : null}
                    </div>
                    <p className="mt-2 text-sm text-muted-foreground">
                      Current step: {row.currentStepKey}
                    </p>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Last activity {new Date(row.lastActivityAt).toLocaleString()}
                  </p>
                </div>
              </article>
            ))
          ) : (
            <div className="p-6 text-sm text-muted-foreground">
              No stalled intake sessions older than 24 hours.
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
