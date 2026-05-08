"use client";

import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  HeartHandshake,
  Loader2,
  RotateCcw,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";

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
  getPhq9Interpretation,
  getQuestionNineScore,
  phq9AnswerChoices,
  phq9Questions,
  scorePhq9,
  type Phq9QuestionId,
} from "@/lib/phq9";

type ResponseMap = Partial<Record<Phq9QuestionId, number>>;

type SubmitResult = {
  score: number;
  label: string;
  interpretation: string;
  highRisk: boolean;
  alertEmailStatus?: "sent" | "skipped" | "failed";
};

function responsesToArray(responses: ResponseMap) {
  return phq9Questions
    .filter((question) => responses[question.id] !== undefined)
    .map((question) => ({
      questionId: question.id,
      score: responses[question.id] ?? 0,
    }));
}

function formatSavedAt() {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date());
}

export function Phq9Screening() {
  const searchParams = useSearchParams();
  const assignmentId = searchParams?.get("assignment") ?? undefined;
  const [step, setStep] = useState(0);
  const [responses, setResponses] = useState<ResponseMap>({});
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [result, setResult] = useState<SubmitResult | null>(null);
  const [crisis, setCrisis] = useState<SubmitResult | null>(null);

  const currentQuestion = phq9Questions[step];
  const responseArray = useMemo(() => responsesToArray(responses), [responses]);
  const currentScore = scorePhq9(responseArray);
  const progress = Math.round(((step + 1) / phq9Questions.length) * 100);

  async function submitScreening(nextResponses: ResponseMap) {
    const response = await fetch("/api/screenings/phq9", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        responses: responsesToArray(nextResponses),
        assignmentId,
      }),
    });
    const body = (await response.json()) as SubmitResult & { error?: string };

    if (!response.ok) {
      throw new Error(body.error ?? "We could not save this screening.");
    }

    return body;
  }

  async function triggerCrisisAlert(nextResponses: ResponseMap) {
    const response = await fetch("/api/screenings/phq9/crisis-alert", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        responses: responsesToArray(nextResponses),
        assignmentId,
      }),
    });
    const body = (await response.json()) as SubmitResult & { error?: string };

    if (!response.ok) {
      throw new Error(body.error ?? "We could not alert the care team.");
    }

    return body;
  }

  async function chooseAnswer(score: number) {
    const nextResponses = { ...responses, [currentQuestion.id]: score };
    setResponses(nextResponses);
    setStatus(null);

    if (currentQuestion.id === "selfHarm" && score > 0) {
      const interpretation = getPhq9Interpretation(
        scorePhq9(responsesToArray(nextResponses)),
      );
      setCrisis({
        score: scorePhq9(responsesToArray(nextResponses)),
        label: interpretation.label,
        interpretation: interpretation.text,
        highRisk: true,
      });
      setSaving(true);

      try {
        const body = await triggerCrisisAlert(nextResponses);
        setCrisis(body);
      } catch (error) {
        setStatus(
          error instanceof Error
            ? error.message
            : "We could not alert the care team.",
        );
      } finally {
        setSaving(false);
      }
      return;
    }

    if (step < phq9Questions.length - 1) {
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
    setStep(0);
    setResponses({});
    setResult(null);
    setCrisis(null);
    setStatus(null);
  }

  if (crisis) {
    const q9Score = getQuestionNineScore(responseArray);

    return (
      <main className="min-h-screen bg-background px-4 py-6 text-foreground sm:px-6">
        <section className="mx-auto max-w-3xl space-y-5">
          <div className="flex size-12 items-center justify-center rounded-lg bg-destructive/10 text-destructive">
            <AlertTriangle className="size-6" aria-hidden="true" />
          </div>
          <Card className="border-destructive/30">
            <CardHeader>
              <Badge className="w-fit bg-destructive text-destructive-foreground hover:bg-destructive">
                Immediate support
              </Badge>
              <CardTitle className="text-2xl">
                You do not have to handle this alone.
              </CardTitle>
              <CardDescription>
                Your response tells us support may be needed right away. Your
                care team has been alerted for clinical review.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <Alert variant="destructive">
                <AlertTriangle className="size-4" aria-hidden="true" />
                <AlertTitle>
                  Call or text 988 now if you might hurt yourself.
                </AlertTitle>
                <AlertDescription>
                  The 988 Suicide and Crisis Lifeline is available 24/7 in the
                  United States. If there is immediate danger, call 911 or go to
                  the nearest emergency room.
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

              <div className="rounded-lg border border-border bg-muted/50 p-4 text-sm leading-6 text-muted-foreground">
                <p>
                  Your responses suggest {crisis.label}. The item about thoughts
                  of death or self-harm was answered above zero
                  {q9Score === 3 ? " nearly every day" : ""}, so this has been
                  moved to the top of the clinical queue.
                </p>
                <p className="mt-3">
                  Saved at {formatSavedAt()}. Alert email status:{" "}
                  {crisis.alertEmailStatus ?? "pending"}.
                </p>
              </div>

              {status ? (
                <Alert variant="destructive">
                  <AlertTriangle className="size-4" aria-hidden="true" />
                  <AlertTitle>Alert issue</AlertTitle>
                  <AlertDescription>{status}</AlertDescription>
                </Alert>
              ) : null}

              <div className="flex flex-col gap-3 sm:flex-row">
                <Button variant="outline" asChild>
                  <Link href="/account">Return to dashboard</Link>
                </Button>
                <Button asChild>
                  <Link href="/patient/screenings/cssrs">
                    Continue safety check
                  </Link>
                </Button>
                <Button variant="outline" onClick={restart} disabled={saving}>
                  <RotateCcw className="size-4" aria-hidden="true" />
                  Start again
                </Button>
              </div>
            </CardContent>
          </Card>
        </section>
      </main>
    );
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
                Thank you for sharing how the last two weeks have felt.
              </CardTitle>
              <CardDescription>
                {result.interpretation} Your care team can review this with you
                and repeat it over time.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="rounded-lg border border-border bg-muted/50 p-4">
                <p className="text-sm font-medium">
                  Your responses suggest {result.label}.
                </p>
                <p className="mt-2 text-sm text-muted-foreground">
                  The screening score is {result.score} out of 27, which is
                  interpreted as {result.label}. Saved at {formatSavedAt()}.
                </p>
              </div>
              <div className="flex flex-col gap-3 sm:flex-row">
                <Button asChild>
                  <Link href="/account">Return to dashboard</Link>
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
            <p className="text-sm font-medium text-primary">PHQ-9 check-in</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-normal sm:text-4xl">
              A short check-in about the last two weeks.
            </h1>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">
              There are no good or bad answers here. Pick the response that
              feels closest, and your care team will use it to understand how to
              support you.
            </p>
          </div>
          <div className="rounded-lg border border-border bg-card p-4">
            <div className="mb-2 flex items-center justify-between text-xs text-muted-foreground">
              <span>
                Question {step + 1} of {phq9Questions.length}
              </span>
              <span>{progress}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary transition-all"
                style={{ width: `${progress}%` }}
              />
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              Current responses suggest{" "}
              {getPhq9Interpretation(currentScore).label}.
            </p>
          </div>
        </div>

        <Card className="self-start">
          <CardHeader>
            <CardTitle className="text-xl">
              Over the last 2 weeks, how often have you been bothered by:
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
              className="grid gap-3"
              role="radiogroup"
              aria-label={currentQuestion.prompt}
            >
              {phq9AnswerChoices.map((choice) => (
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
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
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
