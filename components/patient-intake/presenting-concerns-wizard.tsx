"use client";

import posthog from "posthog-js";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  HeartHandshake,
  Loader2,
  Save,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  emptyPresentingConcerns,
  languageOptions,
  specialtyInterestOptions,
  symptomOptions,
  therapistGenderOptions,
  type PresentingConcernsDraft,
} from "@/lib/presenting-concerns";

const steps = [
  {
    title: "What brings you here today?",
    description:
      "Write as much or as little as you want. A few words is enough.",
  },
  {
    title: "What has been showing up lately?",
    description:
      "Choose anything that fits. This helps us understand the shape of things.",
  },
  {
    title: "A little history and safety info",
    description:
      "Only emergency contact is required. The rest can be brief or blank.",
  },
  {
    title: "Therapist preferences",
    description:
      "These preferences help the matching engine look for a comfortable fit.",
  },
  {
    title: "Review your responses",
    description:
      "Take a quick look before submitting. You can edit any section.",
  },
] as const;

type FieldErrors = Partial<Record<keyof PresentingConcernsDraft, string>>;

function toggleList<T extends string>(list: T[], value: T) {
  return list.includes(value)
    ? list.filter((item) => item !== value)
    : [...list, value];
}

function labelize(value: string) {
  return value.replaceAll("_", " ");
}

export function PresentingConcernsWizard() {
  const startedAt = useRef(Date.now());
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<PresentingConcernsDraft>(
    emptyPresentingConcerns(),
  );
  const [errors, setErrors] = useState<FieldErrors>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [clinicalSummary, setClinicalSummary] = useState("");
  const [status, setStatus] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const progress = useMemo(
    () => Math.round(((step + 1) / steps.length) * 100),
    [step],
  );

  useEffect(() => {
    let cancelled = false;

    async function loadDraft() {
      try {
        const response = await fetch("/api/intake/presenting-concerns");
        const body = (await response.json()) as {
          data?: PresentingConcernsDraft;
          step?: number;
          completed?: boolean;
          clinicalSummary?: string;
          error?: string;
        };

        if (!response.ok) {
          throw new Error(body.error ?? "We could not load your saved intake.");
        }

        if (!cancelled) {
          setDraft({ ...emptyPresentingConcerns(), ...body.data });
          setStep(Math.min(body.step ?? 0, steps.length - 1));
          setCompleted(Boolean(body.completed));
          setClinicalSummary(body.clinicalSummary ?? "");
        }
      } catch (error) {
        if (!cancelled) {
          setStatus({
            type: "error",
            message:
              error instanceof Error
                ? error.message
                : "We could not load your saved intake.",
          });
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadDraft();

    return () => {
      cancelled = true;
    };
  }, []);

  function updateField<Key extends keyof PresentingConcernsDraft>(
    key: Key,
    value: PresentingConcernsDraft[Key],
  ) {
    setDraft((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  }

  function emergencyContactMissing() {
    const nextErrors: FieldErrors = {};

    if (!draft.emergencyContactName.trim()) {
      nextErrors.emergencyContactName = "Emergency contact name is required.";
    }
    if (!draft.emergencyContactPhone.trim()) {
      nextErrors.emergencyContactPhone = "Emergency contact phone is required.";
    }
    if (!draft.emergencyContactRelationship.trim()) {
      nextErrors.emergencyContactRelationship = "Relationship is required.";
    }

    setErrors(nextErrors);
    return Object.keys(nextErrors).length > 0;
  }

  async function save(options: {
    nextStep: number;
    completed?: boolean;
    savedForLater?: boolean;
  }) {
    setSaving(true);
    setStatus(null);

    try {
      const response = await fetch("/api/intake/presenting-concerns", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          data: draft,
          step: options.nextStep,
          completed: Boolean(options.completed),
          savedForLater: Boolean(options.savedForLater),
          durationMs: Date.now() - startedAt.current,
        }),
      });
      const body = (await response.json()) as {
        data?: PresentingConcernsDraft;
        completed?: boolean;
        clinicalSummary?: string;
        error?: string;
        issues?: FieldErrors;
      };

      if (!response.ok) {
        if (body.issues) {
          setErrors(body.issues);
        }
        throw new Error(body.error ?? "We could not save this intake.");
      }

      setDraft({ ...draft, ...body.data });
      setCompleted(Boolean(body.completed));
      setClinicalSummary(body.clinicalSummary ?? clinicalSummary);
      setStatus({
        type: "success",
        message: options.completed
          ? "Submitted. Your therapist will have a short summary before session."
          : options.savedForLater
            ? "Saved. You can come back to this whenever you are ready."
            : "Saved. We will keep this moving at your pace.",
      });

      posthog.capture("presenting_concerns_step_saved", {
        step: options.nextStep,
        completed: Boolean(options.completed),
        savedForLater: Boolean(options.savedForLater),
      });

      if (options.completed) {
        posthog.capture("presenting_concerns_completed", {
          durationMs: Date.now() - startedAt.current,
          symptomCount: draft.symptoms.length,
          specialtyInterestCount: draft.specialtyInterests.length,
        });
      }
    } catch (error) {
      setStatus({
        type: "error",
        message:
          error instanceof Error
            ? error.message
            : "We could not save this intake.",
      });
    } finally {
      setSaving(false);
    }
  }

  async function continueNext() {
    if (step === 2 && emergencyContactMissing()) {
      return;
    }

    if (step === steps.length - 1) {
      if (emergencyContactMissing()) {
        setStep(2);
        return;
      }
      await save({ nextStep: step, completed: true });
      return;
    }

    const nextStep = step + 1;
    await save({ nextStep });
    setStep(nextStep);
  }

  async function saveForLater() {
    await save({ nextStep: step, savedForLater: true });
  }

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background text-foreground">
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          Loading your saved intake...
        </div>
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
                Intake submitted
              </Badge>
              <CardTitle>Thank you for sharing this.</CardTitle>
              <CardDescription>
                Your therapist will see a concise pre-session summary and your
                matching preferences.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              {clinicalSummary ? (
                <div className="rounded-lg border border-border bg-muted/50 p-4 text-sm leading-6 text-muted-foreground">
                  <p className="mb-2 font-medium text-foreground">
                    Clinical summary preview
                  </p>
                  <p className="whitespace-pre-line">{clinicalSummary}</p>
                </div>
              ) : null}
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
              Presenting concerns
            </p>
            <h1 className="mt-2 text-3xl font-semibold tracking-normal sm:text-4xl">
              Tell us what would help you feel understood.
            </h1>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">
              This takes about five minutes. You can pause at any point, and
              only emergency contact is required.
            </p>
          </div>
          <div className="rounded-lg border border-border bg-card p-4">
            <div className="mb-2 flex items-center justify-between text-xs text-muted-foreground">
              <span>
                Step {step + 1} of {steps.length}
              </span>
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
            <CardTitle>{steps[step].title}</CardTitle>
            <CardDescription>{steps[step].description}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {status ? (
              <Alert
                variant={status.type === "error" ? "destructive" : "default"}
              >
                <AlertTitle>
                  {status.type === "error" ? "Needs attention" : "Saved"}
                </AlertTitle>
                <AlertDescription>{status.message}</AlertDescription>
              </Alert>
            ) : null}

            {step === 0 ? (
              <Textarea
                value={draft.whatBringsYouHere}
                onChange={(event) =>
                  updateField("whatBringsYouHere", event.target.value)
                }
                rows={8}
                placeholder="For example: I have been feeling overwhelmed and want help with anxiety..."
              />
            ) : null}

            {step === 1 ? (
              <div className="space-y-5">
                <div className="grid gap-3 sm:grid-cols-2">
                  {symptomOptions.map((symptom) => (
                    <label
                      key={symptom}
                      className="flex items-center gap-3 rounded-lg border border-border bg-background p-3 text-sm capitalize"
                    >
                      <Checkbox
                        checked={draft.symptoms.includes(symptom)}
                        onCheckedChange={() =>
                          updateField(
                            "symptoms",
                            toggleList(draft.symptoms, symptom),
                          )
                        }
                      />
                      {labelize(symptom)}
                    </label>
                  ))}
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="priorTherapy">Prior therapy</Label>
                  <select
                    id="priorTherapy"
                    value={draft.priorTherapy ?? ""}
                    onChange={(event) =>
                      updateField(
                        "priorTherapy",
                        event.target.value
                          ? (event.target
                              .value as PresentingConcernsDraft["priorTherapy"])
                          : undefined,
                      )
                    }
                    className="h-10 rounded-md border border-input bg-background px-3 text-sm"
                  >
                    <option value="">Choose if you want</option>
                    <option value="yes">Yes</option>
                    <option value="no">No</option>
                    <option value="not_sure">Not sure</option>
                    <option value="prefer_not_to_say">Prefer not to say</option>
                  </select>
                </div>
                <Textarea
                  value={draft.priorTherapyDetails}
                  onChange={(event) =>
                    updateField("priorTherapyDetails", event.target.value)
                  }
                  rows={4}
                  placeholder="Anything about past therapy that would be useful to know?"
                />
              </div>
            ) : null}

            {step === 2 ? (
              <div className="space-y-5">
                <Textarea
                  value={draft.currentMedications}
                  onChange={(event) =>
                    updateField("currentMedications", event.target.value)
                  }
                  rows={4}
                  placeholder="Current medications, prescribers, or anything you want your therapist to know"
                />
                <div className="rounded-lg border border-border bg-muted/40 p-4">
                  <p className="mb-4 text-sm font-medium">Emergency contact</p>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="grid gap-2">
                      <Label htmlFor="emergencyName">Name</Label>
                      <Input
                        id="emergencyName"
                        value={draft.emergencyContactName}
                        onChange={(event) =>
                          updateField(
                            "emergencyContactName",
                            event.target.value,
                          )
                        }
                        aria-invalid={Boolean(errors.emergencyContactName)}
                      />
                      {errors.emergencyContactName ? (
                        <p className="text-xs text-destructive">
                          {errors.emergencyContactName}
                        </p>
                      ) : null}
                    </div>
                    <div className="grid gap-2">
                      <Label htmlFor="emergencyPhone">Phone</Label>
                      <Input
                        id="emergencyPhone"
                        value={draft.emergencyContactPhone}
                        onChange={(event) =>
                          updateField(
                            "emergencyContactPhone",
                            event.target.value,
                          )
                        }
                        aria-invalid={Boolean(errors.emergencyContactPhone)}
                      />
                      {errors.emergencyContactPhone ? (
                        <p className="text-xs text-destructive">
                          {errors.emergencyContactPhone}
                        </p>
                      ) : null}
                    </div>
                    <div className="grid gap-2 sm:col-span-2">
                      <Label htmlFor="emergencyRelationship">
                        Relationship
                      </Label>
                      <Input
                        id="emergencyRelationship"
                        value={draft.emergencyContactRelationship}
                        onChange={(event) =>
                          updateField(
                            "emergencyContactRelationship",
                            event.target.value,
                          )
                        }
                        aria-invalid={Boolean(
                          errors.emergencyContactRelationship,
                        )}
                      />
                      {errors.emergencyContactRelationship ? (
                        <p className="text-xs text-destructive">
                          {errors.emergencyContactRelationship}
                        </p>
                      ) : null}
                    </div>
                  </div>
                </div>
              </div>
            ) : null}

            {step === 3 ? (
              <div className="space-y-5">
                <div className="grid gap-2">
                  <Label htmlFor="therapistGender">
                    Therapist gender preference
                  </Label>
                  <select
                    id="therapistGender"
                    value={draft.therapistGenderPreference}
                    onChange={(event) =>
                      updateField(
                        "therapistGenderPreference",
                        event.target
                          .value as PresentingConcernsDraft["therapistGenderPreference"],
                      )
                    }
                    className="h-10 rounded-md border border-input bg-background px-3 text-sm capitalize"
                  >
                    {therapistGenderOptions.map((option) => (
                      <option key={option} value={option}>
                        {labelize(option)}
                      </option>
                    ))}
                  </select>
                </div>
                {draft.therapistGenderPreference === "self_describe" ? (
                  <Input
                    value={draft.therapistGenderSelfDescribe}
                    onChange={(event) =>
                      updateField(
                        "therapistGenderSelfDescribe",
                        event.target.value,
                      )
                    }
                    placeholder="Tell us what would feel best"
                  />
                ) : null}
                <div>
                  <p className="mb-3 text-sm font-medium">
                    Preferred languages
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {languageOptions.map((language) => (
                      <label
                        key={language}
                        className="flex items-center gap-3 rounded-lg border border-border bg-background p-3 text-sm"
                      >
                        <Checkbox
                          checked={draft.preferredLanguages.includes(language)}
                          onCheckedChange={() =>
                            updateField(
                              "preferredLanguages",
                              toggleList(draft.preferredLanguages, language),
                            )
                          }
                        />
                        {language}
                      </label>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="mb-3 text-sm font-medium">
                    Specialty interests
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {specialtyInterestOptions.map((specialty) => (
                      <label
                        key={specialty}
                        className="flex items-center gap-3 rounded-lg border border-border bg-background p-3 text-sm capitalize"
                      >
                        <Checkbox
                          checked={draft.specialtyInterests.includes(specialty)}
                          onCheckedChange={() =>
                            updateField(
                              "specialtyInterests",
                              toggleList(draft.specialtyInterests, specialty),
                            )
                          }
                        />
                        {labelize(specialty)}
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            ) : null}

            {step === 4 ? (
              <div className="space-y-4 text-sm">
                {[
                  ["What brings you here", draft.whatBringsYouHere || "Blank"],
                  ["Symptoms", draft.symptoms.join(", ") || "None selected"],
                  [
                    "Prior therapy",
                    draft.priorTherapy ? labelize(draft.priorTherapy) : "Blank",
                  ],
                  ["Current medications", draft.currentMedications || "Blank"],
                  [
                    "Emergency contact",
                    `${draft.emergencyContactName || "Missing"} / ${draft.emergencyContactPhone || "Missing"} / ${draft.emergencyContactRelationship || "Missing"}`,
                  ],
                  [
                    "Therapist preferences",
                    `${labelize(draft.therapistGenderPreference)}, ${draft.preferredLanguages.join(", ") || "no language preference"}, ${draft.specialtyInterests.join(", ") || "no specialty interests selected"}`,
                  ],
                ].map(([label, value], index) => (
                  <div
                    key={label}
                    className="rounded-lg border border-border bg-background p-4"
                  >
                    <div className="mb-2 flex items-center justify-between gap-3">
                      <p className="font-medium">{label}</p>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setStep(Math.min(index, 3))}
                      >
                        Edit
                      </Button>
                    </div>
                    <p className="whitespace-pre-line text-muted-foreground">
                      {value}
                    </p>
                  </div>
                ))}
              </div>
            ) : null}

            <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:justify-between">
              <Button
                variant="outline"
                disabled={step === 0 || saving}
                onClick={() => setStep((current) => Math.max(0, current - 1))}
              >
                <ArrowLeft className="size-4" aria-hidden="true" />
                Back
              </Button>
              <div className="flex flex-col gap-3 sm:flex-row">
                <Button
                  variant="outline"
                  disabled={saving}
                  onClick={saveForLater}
                >
                  {saving ? (
                    <Loader2
                      className="size-4 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <Save className="size-4" aria-hidden="true" />
                  )}
                  Save and continue later
                </Button>
                <Button disabled={saving} onClick={continueNext}>
                  {saving ? (
                    <Loader2
                      className="size-4 animate-spin"
                      aria-hidden="true"
                    />
                  ) : step === steps.length - 1 ? (
                    <CheckCircle2 className="size-4" aria-hidden="true" />
                  ) : (
                    <ArrowRight className="size-4" aria-hidden="true" />
                  )}
                  {step === steps.length - 1 ? "Submit intake" : "Continue"}
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
