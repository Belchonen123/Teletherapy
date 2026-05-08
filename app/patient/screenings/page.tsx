import Link from "next/link";
import { currentUser } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { ClipboardCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";

export default async function PatientScreeningsHome() {
  const user = await currentUser();
  if (!user) redirect("/sign-in");

  const convex = getConvexServerClient();
  const assigned = await convex.query(api.outcomesBot.listAssignedForPatient, {
    clerkUserId: user.id,
  });

  return (
    <main className="min-h-screen bg-background px-4 py-10 text-foreground sm:px-6">
      <section className="mx-auto max-w-3xl space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <Badge variant="secondary" className="mb-3">
              Screenings
            </Badge>
            <h1 className="text-2xl font-semibold tracking-tight">
              Quick check-ins
            </h1>
            <p className="text-sm text-muted-foreground">
              These help your care team track how things are going over time.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/account">Back</Link>
          </Button>
        </div>

        <Card className="p-4">
          {assigned.length === 0 ? (
            <div className="text-sm text-muted-foreground">
              No screenings assigned right now.
            </div>
          ) : (
            <div className="space-y-3">
              {assigned.map((a) => {
                const label =
                  a.screeningType === "phq9"
                    ? "PHQ-9"
                    : a.screeningType === "gad7"
                      ? "GAD-7"
                      : a.screeningType;
                const href =
                  a.screeningType === "phq9"
                    ? `/patient/screenings/phq9?assignment=${String(a._id)}`
                    : a.screeningType === "gad7"
                      ? `/patient/screenings/gad7?assignment=${String(a._id)}`
                      : `/patient/screenings`;
                const due = a.dueAt
                  ? new Date(a.dueAt).toLocaleDateString()
                  : null;
                return (
                  <div
                    key={a._id}
                    className="flex flex-col gap-2 rounded-md border p-3 sm:flex-row sm:items-start sm:justify-between"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <ClipboardCheck
                          className="size-4 text-primary"
                          aria-hidden="true"
                        />
                        <div className="font-medium">{label}</div>
                        {due ? (
                          <Badge variant="outline">Due {due}</Badge>
                        ) : null}
                      </div>
                      {a.reason ? (
                        <div className="text-xs text-muted-foreground">
                          {a.reason}
                        </div>
                      ) : null}
                    </div>
                    <Button asChild size="sm">
                      <Link href={href}>Start</Link>
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </section>
    </main>
  );
}
