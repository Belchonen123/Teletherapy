"use client";

import posthog from "posthog-js";
import {
  ArrowLeft,
  CheckCircle2,
  HeartHandshake,
  Loader2,
  RotateCcw,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useRef, useState } from "react";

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
import {
  gad7AnswerChoices,
  gad7Questions,
  getGad7Interpretation,
  scoreGad7,
  type Gad7QuestionId,
} from "@/lib/gad7";

type ResponseMap = Partial<Record<Gad7QuestionId, number>>;

type SubmitResult = {
  score: number;
  label: string;
  interpretation: string;
};

function responsesToArray(responses: ResponseMap) {
  return gad7Questions
    .filter((question) => responses[question.id] !== undefined)
    .map((question) => ({
      questionId: question.id,
      score: responses[question.id] ?? 0,
    }));
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "long" }).format(
    new Date(`${value}T12:00:00`),
  );
}

export function Gad7Screening({
  patientName,
  today,
}: {
  patientName: string;
  today: string;
}) {
  const searchParams = useSearchParams();
  const assignmentId = searchParams?.get("assignment") ?? undefined;
  const startedAt = useRef(Date.now());
  const [step, setStep] = useState(0);
  const [responses, setResponses] = useState<ResponseMap>({});
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [result, setResult] = useState<SubmitResult | null>(null);

  const currentQuestion = gad7Questions[step];
  const responseArray = useMemo(() => responsesToArray(responses), [responses]);
  const currentScore = scoreGad7(responseArray);
  const progress = Math.round(((step + 1) / gad7Questions.length) * 100);

  async function submitScreening(nextResponses: ResponseMap) {
    const durationMs = Date.now() - startedAt.current;
    const response = await fetch("/api/screenings/gad7", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        responses: responsesToArray(nextResponses),
        durationMs,
        assignmentId,
      }),
    });
    const body = (await response.json()) as SubmitResult & { error?: string };

    if (!response.ok) {
      throw new Error(body.error ?? "We could not save this screening.");
    }

    posthog.capture("screening_completed", {
      screeningType: "gad7",
      durationMs,
      score: body.score,
      interpretation: body.label,
    });

    return body;
  }

  async function chooseAnswer(score: number) {
    const nextResponses = { ...responses, [currentQuestion.id]: score };
    setResponses(nextResponses);
    setStatus(null);

    if (step < gad7Questions.length - 1) {
      setStep((current) => current + 1);
      return;
    }

    setSaving(true);

    try {
      const body = await submitScreening(nextResponses);
      setResult(body);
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

  function restart() {
    startedAt.current = Date.now();
    setStep(0);
    setResponses({});
    setResult(null);
    setStatus(null);
  }

  if (result) {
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
              <CardTitle className="text-2xl">
                Thank you, {patientName}. Your GAD-7 is saved.
              </CardTitle>
              <CardDescription>
                {result.interpretation} Your care team can review this with you
                and compare it with future check-ins.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="rounded-lg border border-border bg-muted/50 p-4">
                <p className="text-sm font-medium">
                  Your responses suggest {result.label}.
                </p>
                <p className="mt-2 text-sm text-muted-foreground">
                  The screening score is {result.score} out of 21, interpreted
                  as {result.label}. Date: {formatDate(today)}.
                </p>
              </div>
              <div className="flex flex-col gap-3 sm:flex-row">
                <Button asChild>
                  <Link href="/dashboard">Return to dashboard</Link>
                </Button>
                <Button variant="outline" onClick={restart}>
                  <RotateCcw className="size-4" aria-hidden="true" />
                  Take it again
                </Button>
              </div>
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
            <p className="text-sm font-medium text-primary">GAD-7 check-in</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-normal sm:text-4xl">
              A short anxiety check-in for the last two weeks.
            </h1>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">
              There are no good or bad answers. Choose what feels closest, and
              your care team will use it to understand how to support you.
            </p>
          </div>
          <div className="rounded-lg border border-border bg-card p-4 text-sm">
            <dl className="grid gap-3 sm:grid-cols-2">
              <div>
                <dt className="text-xs text-muted-foreground">Name</dt>
                <dd className="font-medium">{patientName}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Date</dt>
                <dd className="font-medium">{formatDate(today)}</dd>
              </div>
            </dl>
          </div>
          <div className="rounded-lg border border-border bg-card p-4">
            <div className="mb-2 flex items-center justify-between text-xs text-muted-foreground">
              <span>
                Question {step + 1} of {gad7Questions.length}
              </span>
              <span>{progress}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary transition-all"
                style={{ width: `${progress}%` }}
              />
            </div>
            <p
              className="mt-3 text-xs text-muted-foreground"
              aria-live="polite"
            >
              Current responses suggest{" "}
              {getGad7Interpretation(currentScore).label}.
            </p>
          </div>
        </div>

        <Card className="self-start">
          <CardHeader>
            <CardTitle className="text-xl" id="gad7-question-heading">
              Over the last 2 weeks, how often have you been bothered by:
            </CardTitle>
            <CardDescription className="text-base text-foreground">
              {currentQuestion.prompt}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {status ? (
              <Alert variant="destructive">
                <AlertTitle>Needs attention</AlertTitle>
                <AlertDescription>{status}</AlertDescription>
              </Alert>
            ) : null}

            <div
              className="grid gap-3"
              role="radiogroup"
              aria-labelledby="gad7-question-heading"
              aria-describedby="gad7-question-help"
            >
              <p id="gad7-question-help" className="sr-only">
                Select one answer. The next question will appear automatically.
              </p>
              {gad7AnswerChoices.map((choice) => (
                <Button
                  key={choice.value}
                  variant={
                    responses[currentQuestion.id] === choice.value
                      ? "default"
                      : "outline"
                  }
                  className="h-auto justify-start whitespace-normal px-4 py-4 text-left"
                  disabled={saving}
                  onClick={() => chooseAnswer(choice.value)}
                  role="radio"
                  aria-checked={responses[currentQuestion.id] === choice.value}
                >
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-full border border-current text-xs">
                    {choice.value}
                  </span>
                  <span>{choice.label}</span>
                </Button>
              ))}
            </div>

            <div className="flex items-center justify-between pt-2">
              <Button
                variant="outline"
                disabled={step === 0 || saving}
                onClick={() => setStep((current) => Math.max(0, current - 1))}
              >
                <ArrowLeft className="size-4" aria-hidden="true" />
                Back
              </Button>
              {saving ? (
                <div
                  className="flex items-center gap-2 text-sm text-muted-foreground"
                  aria-live="polite"
                >
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  Saving...
                </div>
              ) : null}
            </div>
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
