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
import { createSeriesProposalForMyPatient } from "@/app/actions/recurring";

export default async function StaffSeriesProposalsPage() {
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
              Propose recurring series
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Use this after a session to propose a standing weekly time. The
              patient confirms asynchronously.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/staff">Back</Link>
          </Button>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>New proposal</CardTitle>
            <CardDescription>
              Requires a patient id. We will replace this with an in-chart
              action once scheduling UI is richer.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              action={createSeriesProposalForMyPatient}
              className="space-y-4"
            >
              <div className="grid gap-2">
                <Label htmlFor="patientId">Patient ID</Label>
                <Input
                  id="patientId"
                  name="patientId"
                  placeholder="patients/..."
                  required
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="grid gap-2">
                  <Label htmlFor="weekday">Weekday (0=Sun)</Label>
                  <Input
                    id="weekday"
                    name="weekday"
                    type="number"
                    min={0}
                    max={6}
                    defaultValue={2}
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="timeLocal">Time (HH:mm)</Label>
                  <Input id="timeLocal" name="timeLocal" defaultValue="15:00" />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="weeks">Weeks</Label>
                  <Input
                    id="weeks"
                    name="weeks"
                    type="number"
                    min={2}
                    max={24}
                    defaultValue={12}
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="grid gap-2">
                  <Label htmlFor="durationMinutes">Duration</Label>
                  <Input
                    id="durationMinutes"
                    name="durationMinutes"
                    type="number"
                    min={15}
                    max={180}
                    defaultValue={45}
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="visitType">Visit type</Label>
                  <select
                    id="visitType"
                    name="visitType"
                    defaultValue="individual"
                    className="h-10 rounded-md border border-input bg-background px-3 text-sm"
                  >
                    <option value="initial">Initial</option>
                    <option value="individual">Follow-up</option>
                    <option value="family">Family</option>
                    <option value="group">Group</option>
                  </select>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="modality">Modality</Label>
                  <select
                    id="modality"
                    name="modality"
                    defaultValue="telehealth"
                    className="h-10 rounded-md border border-input bg-background px-3 text-sm"
                  >
                    <option value="telehealth">Telehealth</option>
                    <option value="in_person">In-person</option>
                  </select>
                </div>
              </div>

              <div className="grid gap-2">
                <Label htmlFor="holidayPolicy">Holiday policy</Label>
                <select
                  id="holidayPolicy"
                  name="holidayPolicy"
                  defaultValue="skip"
                  className="h-10 rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="skip">Skip holidays</option>
                  <option value="offer_alternative">Offer alternatives</option>
                </select>
              </div>

              <div className="grid gap-2">
                <Label htmlFor="message">Message (optional)</Label>
                <Textarea
                  id="message"
                  name="message"
                  rows={3}
                  placeholder="Add a note for the patient..."
                />
              </div>

              <Button type="submit">Send proposal</Button>
            </form>
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
