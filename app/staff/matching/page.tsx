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
import { Textarea } from "@/components/ui/textarea";
import { requireRole } from "@/lib/auth/server";
import { setTherapistMatchOverride } from "@/app/actions/matching-admin";

export default async function StaffMatchingPage() {
  await requireRole(["therapist", "supervisor", "admin"]);

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-3xl space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <Badge variant="secondary" className="mb-3">
              Staff tools
            </Badge>
            <h1 className="text-3xl font-semibold tracking-tight">
              Matching override
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              This sets a manual therapist suggestion that appears to the
              patient alongside AI-ranked matches.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/staff">Back to staff</Link>
          </Button>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Suggest a therapist</CardTitle>
            <CardDescription>
              Requires internal patient and therapist IDs. This is intentionally
              explicit while we build the chart UI.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form action={setTherapistMatchOverride} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label htmlFor="patientId">Patient ID</Label>
                  <Input
                    id="patientId"
                    name="patientId"
                    placeholder="patients/..."
                    required
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="therapistId">Therapist ID</Label>
                  <Input
                    id="therapistId"
                    name="therapistId"
                    placeholder="therapists/..."
                    required
                  />
                </div>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="reason">Reason (optional)</Label>
                <Textarea
                  id="reason"
                  name="reason"
                  rows={3}
                  placeholder="Why this therapist is a good fit..."
                />
              </div>
              <Button type="submit">Save override</Button>
            </form>
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
