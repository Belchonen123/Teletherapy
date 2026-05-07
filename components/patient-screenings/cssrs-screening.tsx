"use client";

import {
  AlertTriangle,
  CheckCircle2,
  HeartHandshake,
  Loader2,
  ShieldAlert,
} from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";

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
import { Checkbox } from "@/components/ui/checkbox";
import {
  cssrsQuestions,
  getCssrsOutcome,
  nextCssrsQuestionIndex,
  type CssrsQuestionId,
} from "@/lib/cssrs";

type ResponseMap = Partial<Record<CssrsQuestionId, boolean>>;

type CssrsAlertResult = {
  alertId?: string;
  riskLevel: "low" | "high" | "imminent";
  label: string;
  interpretation: string;
  emailStatus?: string;
  smsStatus?: string;
  primaryTherapistStatus?: string;
};

function responsesToArray(responses: ResponseMap) {
  return cssrsQuestions
    .filter((question) => responses[question.id] !== undefined)
    .map((question) => ({
      questionId: question.id,
      answer: responses[question.id] ?? false,
    }));
}

export function CssrsScreening() {
  const startedAt = useRef(Date.now());
  const [step, setStep] = useState(0);
  const [responses, setResponses] = useState<ResponseMap>({});
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [completed, setCompleted] = useState<CssrsAlertResult | null>(null);
  const [crisis, setCrisis] = useState<CssrsAlertResult | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);

  const currentQuestion = cssrsQuestions[step];
  const progress = Math.round(((step + 1) / cssrsQuestions.length) * 100);

  async function saveScreening(nextResponses: ResponseMap) {
    const response = await fetch("/api/screenings/cssrs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        responses: responsesToArray(nextResponses),
        durationMs: Date.now() - startedAt.current,
      }),
    });
    const body = (await response.json()) as CssrsAlertResult & {
      error?: string;
    };

    if (!response.ok) {
      throw new Error(body.error ?? "We could not save this screening.");
    }

    return body;
  }

  async function triggerCrisis(nextResponses: ResponseMap) {
    const response = await fetch("/api/screenings/cssrs/alert", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        responses: responsesToArray(nextResponses),
        durationMs: Date.now() - startedAt.current,
      }),
    });
    const body = (await response.json()) as CssrsAlertResult & {
      error?: string;
    };

    if (!response.ok) {
      throw new Error(body.error ?? "We could not alert the clinical team.");
    }

    return body;
  }

  async function answer(value: boolean) {
    const nextResponses = { ...responses, [currentQuestion.id]: value };
    setResponses(nextResponses);
    setStatus(null);

    if (value && currentQuestion.highRisk) {
      const outcome = getCssrsOutcome(responsesToArray(nextResponses));
      setCrisis({
        riskLevel: outcome.riskLevel,
        label: outcome.label,
        interpretation: outcome.interpretation,
      });
      setSaving(true);

      try {
        setCrisis(await triggerCrisis(nextResponses));
      } catch (error) {
        setStatus(
          error instanceof Error
            ? error.message
            : "We could not alert the clinical team.",
        );
      } finally {
        setSaving(false);
      }
      return;
    }

    const nextIndex = nextCssrsQuestionIndex(step, nextResponses);

    if (nextIndex >= 0) {
      setStep(nextIndex);
      return;
    }

    setSaving(true);

    try {
      setCompleted(await saveScreening(nextResponses));
    } catch (error) {
      setStatus(
        error instanceof Error
          ? error.message
          : "We could not save this screening.",
      );
    } finally {
      setSaving(false);
    }
  }

  if (crisis) {
    return (
      <main className="min-h-screen bg-background px-4 py-6 text-foreground sm:px-6">
        <section className="mx-auto max-w-3xl space-y-5">
          <div className="flex size-12 items-center justify-center rounded-lg bg-destructive/10 text-destructive">
            <ShieldAlert className="size-6" aria-hidden="true" />
          </div>
          <Card className="border-destructive/30">
            <CardHeader>
              <Badge className="w-fit bg-destructive text-destructive-foreground hover:bg-destructive">
                Stay here for support
              </Badge>
              <CardTitle className="text-2xl">
                Help is available right now.
              </CardTitle>
              <CardDescription>
                Your clinical team has been alerted. Keep this page open while
                you use the resources below or wait for support.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <Alert variant="destructive">
                <AlertTriangle className="size-4" aria-hidden="true" />
                <AlertTitle>
                  If you might hurt yourself, call or text 988 now.
                </AlertTitle>
                <AlertDescription>
                  If there is immediate danger, call 911 or go to the nearest
                  emergency room.
                </AlertDescription>
              </Alert>

              <div className="grid gap-3 sm:grid-cols-2">
                <Button size="lg" asChild>
                  <a href="tel:988">Call 988</a>
                </Button>
                <Button size="lg" variant="outline" asChild>
                  <a href="sms:988">Text 988</a>
                </Button>
              </div>

              <div className="rounded-lg border border-border bg-muted/50 p-4 text-sm leading-6">
                <p className="font-medium">Local crisis options</p>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
                  <li>
                    Call your local county crisis line if your clinic gave you
                    one.
                  </li>
                  <li>
                    Go to the nearest emergency department if you cannot stay
                    safe.
                  </li>
                  <li>
                    Ask a trusted person to stay with you while help is coming.
                  </li>
                </ul>
              </div>

              <div className="rounded-lg border border-border bg-background p-4 text-sm text-muted-foreground">
                <p>{crisis.interpretation}</p>
                <p className="mt-3">
                  Alert status: email {crisis.emailStatus ?? "pending"}, SMS{" "}
                  {crisis.smsStatus ?? "pending"}, primary therapist{" "}
                  {crisis.primaryTherapistStatus ?? "pending"}.
                </p>
              </div>

              {status ? (
                <Alert variant="destructive">
                  <AlertTriangle className="size-4" aria-hidden="true" />
                  <AlertTitle>Alert issue</AlertTitle>
                  <AlertDescription>{status}</AlertDescription>
                </Alert>
              ) : null}

              <label className="flex gap-3 rounded-lg border border-border bg-card p-4 text-sm">
                <Checkbox
                  checked={acknowledged}
                  onCheckedChange={(checked) =>
                    setAcknowledged(Boolean(checked))
                  }
                  aria-label="I have reviewed the crisis resources"
                />
                <span>
                  I have reviewed these crisis resources and understand I should
                  call or text 988, call 911, or go to an emergency room if I
                  cannot stay safe.
                </span>
              </label>

              <Button disabled={!acknowledged || saving} asChild={acknowledged}>
                {acknowledged ? (
                  <Link href="/dashboard">Return to dashboard</Link>
                ) : (
                  <span>Review resources before leaving</span>
                )}
              </Button>
            </CardContent>
          </Card>
        </section>
      </main>
    );
  }

  if (completed) {
    return (
      <main className="min-h-screen bg-background px-4 py-6 text-foreground sm:px-6">
        <section className="mx-auto max-w-3xl space-y-5">
          <div className="flex size-12 items-center justify-center rounded-lg bg-accent text-accent-foreground">
            <CheckCircle2 className="size-6" aria-hidden="true" />
          </div>
          <Card>
            <CardHeader>
              <Badge className="w-fit bg-accent text-accent-foreground hover:bg-accent">
                Screening saved
              </Badge>
              <CardTitle>C-SSRS screening complete</CardTitle>
              <CardDescription>{completed.interpretation}</CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild>
                <Link href="/dashboard">Return to dashboard</Link>
              </Button>
            </CardContent>
          </Card>
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-background px-4 py-6 text-foreground sm:px-6">
      <section className="mx-auto grid max-w-5xl gap-6 lg:grid-cols-[0.8fr_1.2fr]">
        <div className="space-y-5">
          <div className="flex size-12 items-center justify-center rounded-lg bg-accent text-accent-foreground">
            <HeartHandshake className="size-6" aria-hidden="true" />
          </div>
          <div>
            <p className="text-sm font-medium text-primary">
              C-SSRS safety check
            </p>
            <h1 className="mt-2 text-3xl font-semibold tracking-normal sm:text-4xl">
              A short safety check-in.
            </h1>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">
              These questions help your care team respond quickly if support is
              needed. You are not in trouble for answering honestly.
            </p>
          </div>
          <div className="rounded-lg border border-border bg-card p-4">
            <div className="mb-2 flex items-center justify-between text-xs text-muted-foreground">
              <span>Question {step + 1}</span>
              <span>{progress}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary transition-all"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        </div>

        <Card className="self-start">
          <CardHeader>
            <CardTitle id="cssrs-question-title">
              {currentQuestion.title}
            </CardTitle>
            <CardDescription className="text-base text-foreground">
              {currentQuestion.prompt}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {status ? (
              <Alert variant="destructive">
                <AlertTriangle className="size-4" aria-hidden="true" />
                <AlertTitle>Needs attention</AlertTitle>
                <AlertDescription>{status}</AlertDescription>
              </Alert>
            ) : null}

            <div
              className="grid gap-3 sm:grid-cols-2"
              role="radiogroup"
              aria-labelledby="cssrs-question-title"
            >
              <Button
                variant="outline"
                className="h-auto justify-start px-4 py-4"
                disabled={saving}
                onClick={() => answer(false)}
                role="radio"
                aria-checked={responses[currentQuestion.id] === false}
              >
                No
              </Button>
              <Button
                variant="outline"
                className="h-auto justify-start px-4 py-4"
                disabled={saving}
                onClick={() => answer(true)}
                role="radio"
                aria-checked={responses[currentQuestion.id] === true}
              >
                Yes
              </Button>
            </div>

            {saving ? (
              <div
                className="flex items-center gap-2 text-sm text-muted-foreground"
                aria-live="polite"
              >
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                Saving and alerting the clinical team...
              </div>
            ) : null}
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
