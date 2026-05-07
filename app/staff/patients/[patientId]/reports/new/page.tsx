import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { requireRole } from "@/lib/auth/server";
import { initiateMandatoryReport } from "@/app/actions/mandatory-report";

export default async function NewReportPage(props: {
  params: Promise<{ patientId: string }>;
}) {
  await requireRole(["therapist", "supervisor", "admin"]);
  const { patientId } = await props.params;

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-3xl space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <Badge variant="secondary" className="mb-3">
              Staff
            </Badge>
            <h1 className="text-3xl font-semibold tracking-tight">
              Initiate report
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Creates a restricted report record and notifies supervisor/legal
              admin for awareness.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href={`/staff/patients/${patientId}/reports`}>Back</Link>
          </Button>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Report details</CardTitle>
            <CardDescription>
              Optionally attach a session id to pull transcript snippets into
              the context snapshot.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form action={initiateMandatoryReport} className="space-y-4">
              <input type="hidden" name="patientId" value={patientId} />

              <div className="grid gap-2">
                <Label htmlFor="reportType">Type</Label>
                <select
                  id="reportType"
                  name="reportType"
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  defaultValue="child_abuse"
                >
                  <option value="child_abuse">Child abuse / neglect</option>
                  <option value="elder_abuse">
                    Elder / vulnerable adult abuse
                  </option>
                  <option value="duty_to_warn">
                    Duty to warn / protect (Tarasoff-style)
                  </option>
                </select>
              </div>

              <div className="grid gap-2">
                <Label htmlFor="sessionId">Session id (optional)</Label>
                <Input
                  id="sessionId"
                  name="sessionId"
                  placeholder="convex session id"
                />
              </div>

              <Button type="submit">Create report</Button>
            </form>
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
