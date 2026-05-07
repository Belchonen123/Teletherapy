"use client";

import {
  CheckCircle2,
  FileText,
  Loader2,
  PenLine,
  RotateCcw,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import SignatureCanvas from "react-signature-canvas";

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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type PlanResponse = {
  ok: true;
  result: null | {
    plan: {
      _id: string;
      title: string;
      version: number;
      status: string;
      summary?: string;
      diagnoses?: string[];
      effectiveAt?: number;
      nextReviewDueAt?: number;
      requiresPatientAcknowledgment: boolean;
      patientAcknowledgedAt?: number;
    };
    goals: Array<{
      _id: string;
      title: string;
      measure?: string;
      baseline?: string;
      target?: string;
      targetDate?: number;
      modalities?: string[];
      frequency?: string;
      status: string;
    }>;
  };
};

type ActionState = { loading: boolean; error?: string; success?: string };

export function PatientTreatmentPlanScreen() {
  const signatureRef = useRef<SignatureCanvas | null>(null);
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<PlanResponse["result"]>(null);
  const [signedName, setSignedName] = useState("");
  const [state, setState] = useState<ActionState>({ loading: false });

  const plan = data?.plan ?? null;
  const goals = data?.goals ?? [];
  const needsAck =
    !!plan &&
    plan.status === "active" &&
    plan.requiresPatientAcknowledgment &&
    !plan.patientAcknowledgedAt;

  const effectiveLabel = useMemo(() => {
    if (!plan) return "";
    const ts = plan.effectiveAt ?? Date.now();
    return new Date(ts).toLocaleDateString();
  }, [plan]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const resp = await fetch("/api/treatment-plan/patient");
        const body = (await resp.json()) as PlanResponse & { error?: string };
        if (!resp.ok)
          throw new Error(body.error ?? "Could not load treatment plan.");
        if (!cancelled) setData(body.result ?? null);
      } catch (err) {
        if (!cancelled) {
          setState({
            loading: false,
            error:
              err instanceof Error
                ? err.message
                : "Could not load treatment plan.",
          });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  async function acknowledge() {
    if (!plan) return;
    if (!needsAck) return;

    if (!signedName.trim()) {
      setState({ loading: false, error: "Enter your name before signing." });
      return;
    }
    if (!signatureRef.current || signatureRef.current.isEmpty()) {
      setState({
        loading: false,
        error: "Please draw your signature in the signature box.",
      });
      return;
    }

    setState({ loading: true });
    try {
      const resp = await fetch("/api/treatment-plan/acknowledge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          planId: plan._id,
          signedName,
          signatureDataUrl: signatureRef.current
            .getTrimmedCanvas()
            .toDataURL("image/png"),
        }),
      });
      const body = (await resp.json()) as { ok?: boolean; error?: string };
      if (!resp.ok)
        throw new Error(body.error ?? "Could not save acknowledgment.");
      setState({ loading: false, success: "Saved. Thank you." });
      const reload = await fetch("/api/treatment-plan/patient");
      const rebody = (await reload.json()) as PlanResponse;
      setData(rebody.result ?? null);
    } catch (err) {
      setState({
        loading: false,
        error:
          err instanceof Error ? err.message : "Could not save acknowledgment.",
      });
    }
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-background px-4 py-10 text-foreground sm:px-6">
        <div className="mx-auto max-w-3xl text-sm text-muted-foreground">
          Loading treatment plan…
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-3xl space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <Badge variant="secondary" className="mb-3">
              Patient
            </Badge>
            <h1 className="text-3xl font-semibold tracking-tight">
              Your treatment plan
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              This plan summarizes your goals and the approaches we’ll use
              together.
            </p>
          </div>
        </div>

        {!plan ? (
          <Card>
            <CardHeader>
              <CardTitle>No active plan yet</CardTitle>
              <CardDescription>
                Your care team will publish your plan when ready.
              </CardDescription>
            </CardHeader>
          </Card>
        ) : (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center justify-between gap-3">
                <span>{plan.title}</span>
                <span className="text-sm font-normal text-muted-foreground">
                  v{plan.version}
                </span>
              </CardTitle>
              <CardDescription>
                Effective {effectiveLabel}
                {plan.nextReviewDueAt
                  ? ` · Review due ${new Date(plan.nextReviewDueAt).toLocaleDateString()}`
                  : null}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              {plan.summary?.trim() ? (
                <div className="space-y-1">
                  <div className="text-sm font-medium">Summary</div>
                  <div className="text-sm leading-6 text-muted-foreground">
                    {plan.summary}
                  </div>
                </div>
              ) : null}

              {goals.length ? (
                <div className="space-y-3">
                  <div className="text-sm font-medium">Goals</div>
                  <div className="space-y-3">
                    {goals.map((g, idx) => (
                      <div
                        key={g._id}
                        className="rounded-lg border border-border p-3"
                      >
                        <div className="text-sm font-medium">
                          {idx + 1}. {g.title}
                        </div>
                        <div className="mt-2 grid gap-1 text-sm text-muted-foreground">
                          {g.measure ? <div>Measure: {g.measure}</div> : null}
                          {g.baseline ? (
                            <div>Baseline: {g.baseline}</div>
                          ) : null}
                          {g.target ? <div>Target: {g.target}</div> : null}
                          {g.targetDate ? (
                            <div>
                              Target date:{" "}
                              {new Date(g.targetDate).toLocaleDateString()}
                            </div>
                          ) : null}
                          {g.modalities?.length ? (
                            <div>Modalities: {g.modalities.join(", ")}</div>
                          ) : null}
                          {g.frequency ? (
                            <div>Cadence: {g.frequency}</div>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="text-sm text-muted-foreground">
                  No goals listed yet.
                </div>
              )}

              {plan.patientAcknowledgedAt ? (
                <div className="rounded-lg border border-border bg-muted/40 p-4">
                  <div className="flex items-start gap-3">
                    <CheckCircle2 className="mt-0.5 h-5 w-5 text-primary" />
                    <div>
                      <p className="text-sm font-medium">Acknowledged</p>
                      <p className="mt-1 text-sm leading-6 text-muted-foreground">
                        Signed on{" "}
                        {new Date(plan.patientAcknowledgedAt).toLocaleString()}.
                      </p>
                    </div>
                  </div>
                </div>
              ) : needsAck ? (
                <div className="space-y-4">
                  <Alert>
                    <FileText className="h-4 w-4" />
                    <AlertTitle>Please acknowledge</AlertTitle>
                    <AlertDescription>
                      Your plan requires your signature to confirm you reviewed
                      it. This helps meet documentation requirements for
                      telehealth care.
                    </AlertDescription>
                  </Alert>

                  <div className="grid gap-2">
                    <Label htmlFor="signedName">Your name</Label>
                    <Input
                      id="signedName"
                      value={signedName}
                      onChange={(e) => setSignedName(e.target.value)}
                    />
                  </div>

                  <div className="grid gap-2">
                    <div className="flex items-center justify-between gap-3">
                      <Label>Signature</Label>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => signatureRef.current?.clear()}
                      >
                        <RotateCcw className="h-4 w-4" />
                        Clear
                      </Button>
                    </div>
                    <div className="touch-none rounded-lg border border-input bg-card p-2">
                      <SignatureCanvas
                        ref={signatureRef}
                        penColor="#193b47"
                        minWidth={1.4}
                        maxWidth={3.2}
                        canvasProps={{
                          className: "h-44 w-full rounded-md bg-white sm:h-52",
                          "aria-label": "Signature pad",
                        }}
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Use your finger, stylus, or mouse. Turning your phone
                      sideways can make signing easier.
                    </p>
                  </div>

                  {state.error ? (
                    <div className="text-sm text-destructive">
                      {state.error}
                    </div>
                  ) : null}
                  {state.success ? (
                    <div className="text-sm text-primary">{state.success}</div>
                  ) : null}

                  <Button disabled={state.loading} onClick={acknowledge}>
                    {state.loading ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <PenLine className="h-4 w-4" />
                    )}
                    Sign and save PDF
                  </Button>
                </div>
              ) : (
                <div className="text-sm text-muted-foreground">
                  Acknowledgment is not required for this plan.
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </section>
    </main>
  );
}
