import { currentUser } from "@clerk/nextjs/server";
import {
  ClipboardList,
  HeartPulse,
  MessageSquareText,
  RotateCcw,
  ShieldAlert,
} from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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

export default async function DashboardPage() {
  const user = await currentUser();

  if (!user) {
    redirect("/sign-in");
  }

  const openAlerts = await getConvexServerClient().query(
    api.screenings.openAlertsForUser,
    { clerkUserId: user.id },
  );
  const cssrsAlert = openAlerts.find(
    (alert) => alert.alertType === "cssrs_high_risk",
  );

  return (
    <main className="min-h-screen bg-background px-4 py-6 text-foreground sm:px-6">
      <section className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-col gap-4 border-b border-border pb-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <Badge className="mb-3 bg-accent text-accent-foreground hover:bg-accent">
              Patient dashboard
            </Badge>
            <h1 className="text-3xl font-semibold tracking-normal sm:text-4xl">
              Your care tasks
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
              Intake, screenings, and follow-up tasks live here so the clinic
              can keep your care moving without making you repeat yourself.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/account">Account home</Link>
          </Button>
        </div>

        {cssrsAlert ? (
          <Alert variant="destructive">
            <ShieldAlert className="size-4" aria-hidden="true" />
            <AlertTitle>Crisis support alert is active</AlertTitle>
            <AlertDescription>
              Your care team has been alerted from the C-SSRS safety check. Keep
              your phone nearby and use 988 or emergency services if you cannot
              stay safe.
            </AlertDescription>
          </Alert>
        ) : null}

        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardHeader>
              <div className="mb-2 flex size-10 items-center justify-center rounded-md bg-muted text-primary">
                <MessageSquareText className="size-5" aria-hidden="true" />
              </div>
              <CardTitle>Presenting concerns</CardTitle>
              <CardDescription>
                Share what brings you here, preferences, and matching details.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild>
                <Link href="/patient/intake/presenting-concerns">
                  Continue intake
                </Link>
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="mb-2 flex size-10 items-center justify-center rounded-md bg-muted text-primary">
                <ClipboardList className="size-5" aria-hidden="true" />
              </div>
              <CardTitle>PHQ-9 depression screening</CardTitle>
              <CardDescription>
                A short check-in about the last two weeks. You can take it now
                or re-administer it later when your clinic asks for an updated
                score.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild>
                <Link href="/patient/screenings/phq9">
                  <RotateCcw className="size-4" aria-hidden="true" />
                  Take PHQ-9
                </Link>
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="mb-2 flex size-10 items-center justify-center rounded-md bg-muted text-primary">
                <HeartPulse className="size-5" aria-hidden="true" />
              </div>
              <CardTitle>GAD-7 anxiety screening</CardTitle>
              <CardDescription>
                A standalone anxiety check-in that can also be included in the
                broader intake battery.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild variant="outline">
                <Link href="/patient/screenings/gad7">
                  <RotateCcw className="size-4" aria-hidden="true" />
                  Take GAD-7
                </Link>
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="mb-2 flex size-10 items-center justify-center rounded-md bg-muted text-primary">
                <ShieldAlert className="size-5" aria-hidden="true" />
              </div>
              <CardTitle>C-SSRS safety check</CardTitle>
              <CardDescription>
                A short branching safety screener used when extra support may
                be needed.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild variant="outline">
                <Link href="/patient/screenings/cssrs">
                  <RotateCcw className="size-4" aria-hidden="true" />
                  Take C-SSRS
                </Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      </section>
    </main>
  );
}
