import Link from "next/link";

import { CalendarCheck, MailQuestion, XCircle } from "lucide-react";
import { auth } from "@clerk/nextjs/server";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { api } from "@/convex/_generated/api";
import { getConvexServerClient } from "@/lib/convex-server";
import { getActivePatientIdFromCookies } from "@/lib/patient-context-server";
import { requireRole } from "@/lib/auth/server";
import { respondToSeriesProposal } from "@/app/actions/recurring";

export default async function SeriesProposalsPage() {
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
  const proposals = await convex.query(api.recurring.listProposalsForPatient, {
    actorClerkUserId: userId,
    targetPatientId: await getActivePatientIdFromCookies(),
  });

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-3xl space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <Badge
              variant="secondary"
              className="mb-3 inline-flex items-center gap-2"
            >
              <MailQuestion className="size-4" aria-hidden="true" />
              Recurring proposals
            </Badge>
            <h1 className="text-3xl font-semibold tracking-tight">
              Confirm a recurring series
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Your therapist can propose a schedule. You can accept or decline
              asynchronously.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/account">Back</Link>
          </Button>
        </div>

        {proposals.length ? (
          <div className="grid gap-4">
            {proposals.map((p) => (
              <Card key={p.proposalId}>
                <CardHeader>
                  <CardTitle className="text-base">
                    {p.weeks} weeks · {p.timeLocal} · {p.modality} ·{" "}
                    {p.visitType}
                  </CardTitle>
                  <CardDescription>
                    Holiday policy: {p.holidayPolicy} · Timezone: {p.timezone}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  {p.message ? (
                    <p className="text-sm text-muted-foreground">{p.message}</p>
                  ) : null}
                  <div className="grid gap-2 sm:grid-cols-2">
                    <form
                      action={respondToSeriesProposal}
                      className="grid gap-2"
                    >
                      <input
                        type="hidden"
                        name="proposalId"
                        value={p.proposalId}
                      />
                      <input type="hidden" name="action" value="accept" />
                      <Button type="submit">
                        <CalendarCheck
                          className="mr-2 size-4"
                          aria-hidden="true"
                        />
                        Accept series
                      </Button>
                    </form>
                    <form
                      action={respondToSeriesProposal}
                      className="grid gap-2"
                    >
                      <input
                        type="hidden"
                        name="proposalId"
                        value={p.proposalId}
                      />
                      <input type="hidden" name="action" value="decline" />
                      <Button type="submit" variant="outline">
                        <XCircle className="mr-2 size-4" aria-hidden="true" />
                        Decline
                      </Button>
                    </form>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        ) : (
          <Card>
            <CardHeader>
              <CardTitle>No proposals right now</CardTitle>
              <CardDescription>
                If your therapist proposes a recurring schedule, it will show up
                here.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild variant="outline">
                <Link href="/patient/appointments">View appointments</Link>
              </Button>
            </CardContent>
          </Card>
        )}
      </section>
    </main>
  );
}
