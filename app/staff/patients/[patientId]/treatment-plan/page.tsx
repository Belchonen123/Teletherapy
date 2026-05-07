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
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { requireRole } from "@/lib/auth/server";
import {
  addTreatmentGoal,
  createDraftTreatmentPlan,
  publishTreatmentPlan,
  updateTreatmentGoal,
  updateTreatmentPlan,
} from "@/app/actions/treatment-plan";

export default async function StaffPatientTreatmentPlanPage(props: {
  params: Promise<{ patientId: string }>;
}) {
  const { clerkUserId } = await requireRole([
    "therapist",
    "supervisor",
    "admin",
  ]);
  const { patientId } = await props.params;

  const convex = getConvexServerClient();
  const latest = await convex.query(
    api.treatmentPlans.getLatestPlanForPatient,
    {
      actorClerkUserId: clerkUserId,
      patientId: patientId as Id<"patients">,
    },
  );

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <Badge variant="secondary" className="mb-3">
              Staff
            </Badge>
            <h1 className="text-3xl font-semibold tracking-tight">
              Treatment plan
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Build measurable goals with target dates and track plan currency
              for compliance.
            </p>
          </div>
          <div className="flex gap-2">
            <Button asChild variant="outline">
              <Link href="/staff/patients">Back</Link>
            </Button>
          </div>
        </div>

        {!latest ? (
          <Card>
            <CardHeader>
              <CardTitle>No plan yet</CardTitle>
              <CardDescription>
                Create the first treatment plan for this patient.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                action={createDraftTreatmentPlan}
                className="flex flex-col gap-3 sm:flex-row sm:items-end"
              >
                <input type="hidden" name="patientId" value={patientId} />
                <div className="grid gap-2 sm:flex-1">
                  <Label htmlFor="title">Title</Label>
                  <Input id="title" name="title" placeholder="Treatment plan" />
                </div>
                <Button type="submit">Create draft</Button>
              </form>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>
                  {latest.plan.title}{" "}
                  <span className="text-sm font-normal text-muted-foreground">
                    (v{latest.plan.version}, {latest.plan.status})
                  </span>
                </CardTitle>
                <CardDescription>
                  Update plan details, add goals, then publish for patient
                  acknowledgment.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form action={updateTreatmentPlan} className="space-y-4">
                  <input type="hidden" name="patientId" value={patientId} />
                  <input
                    type="hidden"
                    name="planId"
                    value={String(latest.plan._id)}
                  />

                  <div className="grid gap-2">
                    <Label htmlFor="titlePlan">Title</Label>
                    <Input
                      id="titlePlan"
                      name="title"
                      defaultValue={latest.plan.title}
                    />
                  </div>

                  <div className="grid gap-2">
                    <Label htmlFor="summary">Summary</Label>
                    <Textarea
                      id="summary"
                      name="summary"
                      rows={3}
                      defaultValue={latest.plan.summary ?? ""}
                      placeholder="Short clinical summary for the plan (patient-friendly where possible)."
                    />
                  </div>

                  <div className="grid gap-2">
                    <Label htmlFor="diagnoses">
                      Diagnoses (ICD-10 codes, comma-separated)
                    </Label>
                    <Input
                      id="diagnoses"
                      name="diagnoses"
                      defaultValue={(latest.plan.diagnoses ?? []).join(", ")}
                      placeholder="F41.1, F33.1"
                    />
                  </div>

                  <div className="grid gap-2 sm:max-w-xs">
                    <Label htmlFor="reviewDays">
                      Next review (days from now)
                    </Label>
                    <Input
                      id="reviewDays"
                      name="reviewDays"
                      type="number"
                      min={7}
                      max={365}
                      step={1}
                      defaultValue={90}
                    />
                  </div>

                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      name="requiresPatientAck"
                      defaultChecked={latest.plan.requiresPatientAcknowledgment}
                    />
                    Patient acknowledgment required
                  </label>

                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Button type="submit">Save plan</Button>
                    <Button asChild variant="outline">
                      <Link
                        href={`/api/treatment-plan/export?planId=${String(latest.plan._id)}&patientId=${patientId}`}
                        target="_blank"
                      >
                        View / print PDF
                      </Link>
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Goals</CardTitle>
                <CardDescription>
                  Goals should be measurable with targets and dates when
                  possible.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <form
                  action={addTreatmentGoal}
                  className="grid gap-4 rounded-lg border border-border p-4"
                >
                  <input type="hidden" name="patientId" value={patientId} />
                  <input
                    type="hidden"
                    name="planId"
                    value={String(latest.plan._id)}
                  />
                  <div className="grid gap-2">
                    <Label htmlFor="goalTitle">Goal</Label>
                    <Input
                      id="goalTitle"
                      name="title"
                      placeholder="Reduce PHQ-9 from 18 to under 10 within 12 weeks"
                      required
                    />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="grid gap-2">
                      <Label htmlFor="measure">Measure</Label>
                      <Input
                        id="measure"
                        name="measure"
                        placeholder="PHQ-9 total score"
                      />
                    </div>
                    <div className="grid gap-2">
                      <Label htmlFor="targetDate">
                        Target date (YYYY-MM-DD)
                      </Label>
                      <Input
                        id="targetDate"
                        name="targetDate"
                        placeholder="2026-08-07"
                      />
                    </div>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="grid gap-2">
                      <Label htmlFor="baseline">Baseline</Label>
                      <Input id="baseline" name="baseline" placeholder="18" />
                    </div>
                    <div className="grid gap-2">
                      <Label htmlFor="target">Target</Label>
                      <Input id="target" name="target" placeholder="Under 10" />
                    </div>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="grid gap-2">
                      <Label htmlFor="modalities">
                        Modalities (comma-separated)
                      </Label>
                      <Input
                        id="modalities"
                        name="modalities"
                        placeholder="CBT"
                      />
                    </div>
                    <div className="grid gap-2">
                      <Label htmlFor="frequency">Cadence</Label>
                      <Input
                        id="frequency"
                        name="frequency"
                        placeholder="Weekly sessions"
                      />
                    </div>
                  </div>
                  <Button type="submit" variant="outline">
                    Add goal
                  </Button>
                </form>

                <div className="space-y-4">
                  {(latest.goals ?? []).length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      No goals yet.
                    </p>
                  ) : null}
                  {(latest.goals ?? []).map((goal) => (
                    <form
                      key={String(goal._id)}
                      action={updateTreatmentGoal}
                      className="grid gap-3 rounded-lg border border-border p-4"
                    >
                      <input type="hidden" name="patientId" value={patientId} />
                      <input
                        type="hidden"
                        name="goalId"
                        value={String(goal._id)}
                      />

                      <div className="grid gap-2">
                        <Label>Goal</Label>
                        <Input name="title" defaultValue={goal.title} />
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="grid gap-2">
                          <Label>Measure</Label>
                          <Input
                            name="measure"
                            defaultValue={goal.measure ?? ""}
                          />
                        </div>
                        <div className="grid gap-2">
                          <Label>Cadence</Label>
                          <Input
                            name="frequency"
                            defaultValue={goal.frequency ?? ""}
                          />
                        </div>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="grid gap-2">
                          <Label>Baseline</Label>
                          <Input
                            name="baseline"
                            defaultValue={goal.baseline ?? ""}
                          />
                        </div>
                        <div className="grid gap-2">
                          <Label>Target</Label>
                          <Input
                            name="target"
                            defaultValue={goal.target ?? ""}
                          />
                        </div>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="grid gap-2">
                          <Label>Status</Label>
                          <Input
                            name="status"
                            defaultValue={goal.status}
                            placeholder="in_progress / achieved / modified / discontinued"
                          />
                        </div>
                        <div className="grid gap-2">
                          <Label>
                            Status reason (if modified/discontinued)
                          </Label>
                          <Input
                            name="statusReason"
                            defaultValue={goal.statusReason ?? ""}
                          />
                        </div>
                      </div>

                      <Button type="submit">Save goal</Button>
                    </form>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Publish</CardTitle>
                <CardDescription>
                  Publishing makes this the active plan and enables patient
                  acknowledgment.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-sm text-muted-foreground">
                  {latest.plan.patientAcknowledgedAt
                    ? `Acknowledged: ${new Date(latest.plan.patientAcknowledgedAt).toLocaleString()}`
                    : "Not acknowledged yet."}
                </div>
                <form action={publishTreatmentPlan}>
                  <input type="hidden" name="patientId" value={patientId} />
                  <input
                    type="hidden"
                    name="planId"
                    value={String(latest.plan._id)}
                  />
                  <Button
                    type="submit"
                    disabled={latest.plan.status !== "draft"}
                  >
                    Publish plan
                  </Button>
                </form>
              </CardContent>
            </Card>
          </div>
        )}
      </section>
    </main>
  );
}
