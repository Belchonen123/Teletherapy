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
import { useEffect, useMemo, useState } from "react";
import { z } from "zod";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  emptyPatientRegistration,
  patientRegistrationSchema,
  usStates,
  type PatientRegistrationDraft,
} from "@/lib/patient-registration";

const steps = [
  {
    key: "state",
    title: "Where are you right now?",
    description:
      "Your state comes first because therapy licensure and Medicaid rules depend on it.",
    encouragement:
      "You are in the right place. This first answer guides the rest.",
  },
  {
    key: "identity",
    title: "Tell us who you are",
    description:
      "Use your legal name for clinic records. Preferred name helps your care team greet you well.",
    encouragement: "Almost there, just a few more details.",
  },
  {
    key: "contact",
    title: "How should the clinic reach you?",
    description:
      "We use this for scheduling and care coordination. We will keep it protected.",
    encouragement: "Nice and steady. Your progress is being saved.",
  },
  {
    key: "address",
    title: "Home address",
    description:
      "Address helps with eligibility, Medicaid rules, and matching you to appropriate services.",
    encouragement: "Last set of details. You are almost done.",
  },
  {
    key: "fees",
    title: "Self-pay fee options (optional)",
    description:
      "If you are self-pay or requesting a sliding scale, this helps the clinic apply the right fee.",
    encouragement: "Optional, but it can make billing simpler later.",
  },
] as const;

const stepSchemas = [
  patientRegistrationSchema.pick({ stateOfResidence: true }),
  patientRegistrationSchema.pick({
    firstName: true,
    lastName: true,
    preferredName: true,
    dateOfBirth: true,
  }),
  patientRegistrationSchema.pick({ email: true, phone: true }),
  patientRegistrationSchema.pick({
    addressLine1: true,
    addressLine2: true,
    city: true,
    stateOfResidence: true,
    postalCode: true,
  }),
  patientRegistrationSchema.pick({
    householdSize: true,
    annualIncomeDollars: true,
  }),
];

type FieldErrors = Partial<Record<keyof PatientRegistrationDraft, string>>;
type UploadState = { loading: boolean; error?: string; storageIds: string[] };

function textValue(value: string | undefined) {
  return value ?? "";
}

function ErrorText({ message }: { message?: string }) {
  if (!message) {
    return null;
  }

  return (
    <p className="mt-1 text-xs text-destructive" role="alert">
      {message}
    </p>
  );
}

function Field({
  label,
  name,
  type = "text",
  value,
  error,
  onChange,
  autoComplete,
}: {
  label: string;
  name: keyof PatientRegistrationDraft;
  type?: string;
  value: string | undefined;
  error?: string;
  onChange: (name: keyof PatientRegistrationDraft, value: string) => void;
  autoComplete?: string;
}) {
  const id = `patient-registration-${name}`;

  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type={type}
        value={textValue(value)}
        autoComplete={autoComplete}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(event) => onChange(name, event.target.value)}
      />
      <div id={`${id}-error`}>
        <ErrorText message={error} />
      </div>
    </div>
  );
}

export function PatientRegistrationWizard() {
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<PatientRegistrationDraft>(
    emptyPatientRegistration(),
  );
  const [errors, setErrors] = useState<FieldErrors>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [completed, setCompleted] = useState(false);
  const [incomeUpload, setIncomeUpload] = useState<UploadState>({
    loading: false,
    storageIds: [],
  });

  const progress = useMemo(
    () => Math.round(((step + 1) / steps.length) * 100),
    [step],
  );
  const currentStep = steps[step];

  useEffect(() => {
    let cancelled = false;

    async function loadDraft() {
      try {
        const response = await fetch("/api/patient-registration");
        const body = (await response.json()) as {
          data?: PatientRegistrationDraft;
          registrationStep?: number;
          completed?: boolean;
          error?: string;
        };

        if (!response.ok) {
          throw new Error(body.error ?? "We could not load your saved intake.");
        }

        if (!cancelled) {
          setDraft({ ...emptyPatientRegistration(), ...body.data });
          setStep(Math.min(body.registrationStep ?? 0, steps.length - 1));
          setCompleted(Boolean(body.completed));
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

  function updateField(name: keyof PatientRegistrationDraft, value: string) {
    setDraft((current) => ({ ...current, [name]: value }));
    setErrors((current) => ({ ...current, [name]: undefined }));
  }

  function validateStep(index: number) {
    const parsed = stepSchemas[index].safeParse(draft);

    if (parsed.success) {
      setErrors({});
      return true;
    }

    setErrors(flattenErrors(parsed.error));
    return false;
  }

  function flattenErrors(error: z.ZodError) {
    return Object.fromEntries(
      error.issues.map((issue) => [
        issue.path[0] as keyof PatientRegistrationDraft,
        issue.message,
      ]),
    );
  }

  async function save(options: {
    nextStep: number;
    completed?: boolean;
    savedForLater?: boolean;
  }) {
    if (saving) {
      return;
    }

    setSaving(true);
    setStatus(null);

    try {
      const response = await fetch("/api/patient-registration", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          data: draft,
          registrationStep: options.nextStep,
          completed: Boolean(options.completed),
          savedForLater: Boolean(options.savedForLater),
        }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        data?: PatientRegistrationDraft;
        error?: string;
        issues?: FieldErrors;
        completed?: boolean;
      };

      if (!response.ok) {
        if (body.issues) {
          setErrors(body.issues);
        }
        throw new Error(body.error ?? "We could not save this step.");
      }

      setDraft({ ...draft, ...body.data });
      setCompleted(Boolean(body.completed));
      setStatus({
        type: "success",
        message: options.savedForLater
          ? "Saved. You can come back and continue whenever you are ready."
          : options.completed
            ? "Registration complete. Your clinic can continue intake from here."
            : "Saved. Almost there, just a few more details.",
      });

      posthog.capture("patient_registration_step_completed", {
        step: steps[step].key,
        stepIndex: step,
        nextStep: options.nextStep,
        completed: Boolean(options.completed),
        savedForLater: Boolean(options.savedForLater),
      });
    } catch (error) {
      setStatus({
        type: "error",
        message:
          error instanceof Error
            ? error.message
            : "We could not save this step.",
      });
    } finally {
      setSaving(false);
    }
  }

  async function continueNext() {
    if (saving) {
      return;
    }

    if (!validateStep(step)) {
      return;
    }

    if (step === steps.length - 1) {
      const parsed = patientRegistrationSchema.safeParse(draft);

      if (!parsed.success) {
        setErrors(flattenErrors(parsed.error));
        return;
      }

      await save({ nextStep: step, completed: true });

      // If the patient provided self-pay income info, store it in the sliding-scale profile.
      // This is optional and used only when coverage is self-pay/sliding-scale.
      if (
        typeof draft.householdSize === "number" ||
        typeof draft.annualIncomeDollars === "number" ||
        incomeUpload.storageIds.length > 0
      ) {
        try {
          await fetch("/api/sliding-scale", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              householdSize:
                typeof draft.householdSize === "number"
                  ? draft.householdSize
                  : 1,
              annualIncomeDollars:
                typeof draft.annualIncomeDollars === "number"
                  ? draft.annualIncomeDollars
                  : 0,
              incomeDocStorageIds: incomeUpload.storageIds,
            }),
          });
        } catch {
          // Do not block registration completion on optional billing intake.
        }
      }
      return;
    }

    const nextStep = step + 1;
    await save({ nextStep });
    setStep(nextStep);
  }

  async function saveForLater() {
    if (saving) {
      return;
    }

    await save({ nextStep: step, savedForLater: true });
  }

  async function uploadIncomeDoc(file: File) {
    setIncomeUpload((s) => ({ ...s, loading: true, error: undefined }));
    try {
      const uploadUrlResponse = await fetch("/api/sliding-scale/upload-url", {
        method: "POST",
      });
      const uploadUrlBody = (await uploadUrlResponse.json()) as {
        uploadUrl?: string;
        error?: string;
      };
      if (!uploadUrlResponse.ok || !uploadUrlBody.uploadUrl) {
        throw new Error(uploadUrlBody.error ?? "Could not prepare upload.");
      }

      const uploadResponse = await fetch(uploadUrlBody.uploadUrl, {
        method: "POST",
        headers: { "Content-Type": file.type || "application/octet-stream" },
        body: file,
      });
      const uploadBody = (await uploadResponse.json()) as {
        storageId?: string;
      };
      const storageId = uploadBody.storageId;
      if (!uploadResponse.ok || !storageId) {
        throw new Error("Upload failed.");
      }

      setIncomeUpload((s) => ({
        ...s,
        loading: false,
        error: undefined,
        storageIds: [...s.storageIds, storageId].slice(0, 5),
      }));
    } catch (e) {
      setIncomeUpload((s) => ({
        ...s,
        loading: false,
        error: e instanceof Error ? e.message : "Upload failed.",
      }));
    }
  }

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background px-4 text-foreground">
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading your saved intake...
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-background px-4 py-6 text-foreground sm:px-6">
      <section className="mx-auto grid max-w-5xl gap-6 lg:grid-cols-[0.8fr_1.2fr]">
        <div className="space-y-5">
          <div className="flex size-12 items-center justify-center rounded-lg bg-accent text-accent-foreground">
            <HeartHandshake className="h-6 w-6" />
          </div>
          <div>
            <p className="text-sm font-medium text-primary">
              Patient self-registration
            </p>
            <h1 className="mt-2 text-3xl font-semibold tracking-normal sm:text-4xl">
              Start intake at your pace.
            </h1>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">
              Therapy intake can feel heavy. This is split into small steps, and
              you can save and continue later at any point.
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
            <CardTitle>{currentStep.title}</CardTitle>
            <CardDescription>{currentStep.description}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <p className="rounded-lg bg-muted px-4 py-3 text-sm text-muted-foreground">
              {currentStep.encouragement}
            </p>

            {status ? (
              <Alert
                variant={status.type === "error" ? "destructive" : "default"}
                aria-live="polite"
              >
                <CheckCircle2 className="h-4 w-4" />
                <AlertTitle>
                  {status.type === "error" ? "Needs attention" : "Saved"}
                </AlertTitle>
                <AlertDescription>{status.message}</AlertDescription>
              </Alert>
            ) : null}

            {completed ? (
              <Alert aria-live="polite">
                <CheckCircle2 className="h-4 w-4" />
                <AlertTitle>Registration complete</AlertTitle>
                <AlertDescription>
                  Your patient registration is saved. Continue to insurance or
                  return to your app home.
                </AlertDescription>
              </Alert>
            ) : null}

            {step === 0 ? (
              <div className="grid gap-2">
                <Label htmlFor="patient-registration-state">
                  State of residence
                </Label>
                <select
                  id="patient-registration-state"
                  value={draft.stateOfResidence ?? ""}
                  aria-invalid={Boolean(errors.stateOfResidence)}
                  aria-describedby={
                    errors.stateOfResidence
                      ? "patient-registration-state-error"
                      : undefined
                  }
                  className="h-10 rounded-md border border-input bg-background px-3 text-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring"
                  onChange={(event) =>
                    updateField("stateOfResidence", event.target.value)
                  }
                >
                  <option value="">Choose a state</option>
                  {usStates.map((state) => (
                    <option key={state} value={state}>
                      {state}
                    </option>
                  ))}
                </select>
                <div id="patient-registration-state-error">
                  <ErrorText message={errors.stateOfResidence} />
                </div>
              </div>
            ) : null}

            {step === 1 ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  label="First name"
                  name="firstName"
                  value={draft.firstName}
                  error={errors.firstName}
                  autoComplete="given-name"
                  onChange={updateField}
                />
                <Field
                  label="Last name"
                  name="lastName"
                  value={draft.lastName}
                  error={errors.lastName}
                  autoComplete="family-name"
                  onChange={updateField}
                />
                <Field
                  label="Preferred name"
                  name="preferredName"
                  value={draft.preferredName}
                  error={errors.preferredName}
                  onChange={updateField}
                />
                <Field
                  label="Date of birth"
                  name="dateOfBirth"
                  type="date"
                  value={draft.dateOfBirth}
                  error={errors.dateOfBirth}
                  autoComplete="bday"
                  onChange={updateField}
                />
              </div>
            ) : null}

            {step === 2 ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  label="Email"
                  name="email"
                  type="email"
                  value={draft.email}
                  error={errors.email}
                  autoComplete="email"
                  onChange={updateField}
                />
                <Field
                  label="Phone"
                  name="phone"
                  type="tel"
                  value={draft.phone}
                  error={errors.phone}
                  autoComplete="tel"
                  onChange={updateField}
                />
              </div>
            ) : null}

            {step === 3 ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <Field
                    label="Address"
                    name="addressLine1"
                    value={draft.addressLine1}
                    error={errors.addressLine1}
                    autoComplete="address-line1"
                    onChange={updateField}
                  />
                </div>
                <div className="sm:col-span-2">
                  <Field
                    label="Apartment, suite, or unit"
                    name="addressLine2"
                    value={draft.addressLine2}
                    error={errors.addressLine2}
                    autoComplete="address-line2"
                    onChange={updateField}
                  />
                </div>
                <Field
                  label="City"
                  name="city"
                  value={draft.city}
                  error={errors.city}
                  autoComplete="address-level2"
                  onChange={updateField}
                />
                <Field
                  label="ZIP code"
                  name="postalCode"
                  value={draft.postalCode}
                  error={errors.postalCode}
                  autoComplete="postal-code"
                  onChange={updateField}
                />
              </div>
            ) : null}

            {step === 4 ? (
              <div className="grid gap-4">
                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="grid gap-2">
                    <Label htmlFor="patient-registration-household">
                      Household size
                    </Label>
                    <Input
                      id="patient-registration-household"
                      type="number"
                      min={1}
                      max={12}
                      value={draft.householdSize ?? ""}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          householdSize: e.target.value
                            ? Number(e.target.value)
                            : undefined,
                        }))
                      }
                    />
                    <p className="text-xs text-muted-foreground">
                      Optional. Used only for sliding scale fee tiers.
                    </p>
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="patient-registration-income">
                      Annual household income (USD)
                    </Label>
                    <Input
                      id="patient-registration-income"
                      type="number"
                      min={0}
                      step={1000}
                      value={draft.annualIncomeDollars ?? ""}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          annualIncomeDollars: e.target.value
                            ? Number(e.target.value)
                            : undefined,
                        }))
                      }
                    />
                    <p className="text-xs text-muted-foreground">
                      Optional. You can leave this blank.
                    </p>
                  </div>
                </div>

                <div className="rounded-lg border border-border bg-muted/20 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-medium">
                        Upload income documentation (optional)
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Paystub, W-2, or tax return. Only used to confirm
                        sliding scale eligibility.
                      </p>
                    </div>
                    {incomeUpload.storageIds.length ? (
                      <Badge variant="secondary">
                        {incomeUpload.storageIds.length} uploaded
                      </Badge>
                    ) : null}
                  </div>

                  <div className="mt-3 grid gap-2">
                    <input
                      type="file"
                      accept="application/pdf,image/*"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void uploadIncomeDoc(file);
                        e.target.value = "";
                      }}
                    />
                    {incomeUpload.loading ? (
                      <p className="flex items-center gap-2 text-xs text-muted-foreground">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        Uploading...
                      </p>
                    ) : null}
                    {incomeUpload.error ? (
                      <p className="text-xs text-destructive" role="alert">
                        {incomeUpload.error}
                      </p>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : null}

            <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:justify-between">
              <Button
                type="button"
                variant="outline"
                disabled={step === 0 || saving}
                onClick={() => setStep((current) => Math.max(0, current - 1))}
              >
                <ArrowLeft className="h-4 w-4" />
                Back
              </Button>
              {completed ? (
                <div className="flex flex-col gap-3 sm:flex-row">
                  <Button variant="outline" asChild>
                    <a href="/account">Back to app home</a>
                  </Button>
                  <Button asChild>
                    <a href="/patient/insurance">
                      Continue to insurance
                      <ArrowRight className="h-4 w-4" />
                    </a>
                  </Button>
                </div>
              ) : (
                <div className="flex flex-col gap-3 sm:flex-row">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={saving}
                    onClick={saveForLater}
                  >
                    {saving ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Save className="h-4 w-4" />
                    )}
                    Save and continue later
                  </Button>
                  <Button
                    type="button"
                    disabled={saving}
                    onClick={continueNext}
                  >
                    {saving ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : step === steps.length - 1 ? (
                      <CheckCircle2 className="h-4 w-4" />
                    ) : (
                      <ArrowRight className="h-4 w-4" />
                    )}
                    {step === steps.length - 1
                      ? "Finish registration"
                      : "Continue"}
                  </Button>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
