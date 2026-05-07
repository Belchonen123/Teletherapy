"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { CheckCircle2, Loader2 } from "lucide-react";
import { useId, useState } from "react";
import { useForm } from "react-hook-form";

import { Button } from "@/components/ui/button";
import {
  demoRequestSchema,
  type DemoRequestFormInput,
  type DemoRequestFormValues,
} from "@/lib/demo-request-schema";

declare global {
  interface Window {
    posthog?: {
      capture: (
        eventName: string,
        properties?: Record<string, unknown>,
      ) => void;
    };
  }
}

const defaultValues: DemoRequestFormInput = {
  clinicName: "",
  contactName: "",
  email: "",
  phone: "",
  numberOfTherapists: 1,
  currentEhr: "",
  biggestPainPoint: "",
  website: "",
};

function FieldError({ message }: { message?: string }) {
  if (!message) {
    return null;
  }

  return (
    <p className="mt-1 text-sm text-destructive" role="alert">
      {message}
    </p>
  );
}

export function DemoRequestForm() {
  const [submitState, setSubmitState] = useState<{
    ok: boolean;
    emailSent?: boolean;
    emailSkipped?: boolean;
  } | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const formId = useId();
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
    reset,
  } = useForm<DemoRequestFormInput, unknown, DemoRequestFormValues>({
    resolver: zodResolver(demoRequestSchema),
    defaultValues,
    mode: "onBlur",
  });

  async function onSubmit(values: DemoRequestFormValues) {
    setServerError(null);

    const response = await fetch("/api/demo-request", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(values),
    });
    const result = await response.json();

    if (!response.ok) {
      setServerError(
        typeof result.error === "string"
          ? result.error
          : "We could not send the request. Please try again.",
      );
      return;
    }

    window.posthog?.capture("demo_request_submitted", {
      clinicName: values.clinicName,
      numberOfTherapists: values.numberOfTherapists,
      currentEhr: values.currentEhr,
      emailSent: Boolean(result.emailSent),
      emailSkipped: Boolean(result.emailSkipped),
    });

    setSubmitState({
      ok: true,
      emailSent: Boolean(result.emailSent),
      emailSkipped: Boolean(result.emailSkipped),
    });
    reset(defaultValues);
  }

  if (submitState?.ok) {
    return (
      <div
        className="rounded-lg border border-border bg-card p-6 shadow-sm"
        aria-live="polite"
      >
        <div className="mb-4 flex size-11 items-center justify-center rounded-md bg-accent text-accent-foreground">
          <CheckCircle2 className="size-5" aria-hidden="true" />
        </div>
        <h2 className="text-2xl font-semibold tracking-normal">
          Thank you. We received your demo request.
        </h2>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          A member of the Teletherapy team will review your clinic details and
          follow up with a focused walkthrough. We&apos;ll come prepared to talk
          about Medicaid intake, notes, billing workflows, and where admin time
          is leaking today.
        </p>
        {submitState.emailSkipped ? (
          <p className="mt-3 text-xs text-muted-foreground">
            Admin email notifications are not configured in this environment,
            but the request was saved.
          </p>
        ) : null}
        <Button
          className="mt-6"
          variant="outline"
          onClick={() => setSubmitState(null)}
        >
          Submit another request
        </Button>
      </div>
    );
  }

  return (
    <form
      className="rounded-lg border border-border bg-card p-5 shadow-sm sm:p-6"
      onSubmit={handleSubmit(onSubmit)}
      noValidate
      aria-describedby={`${formId}-description ${formId}-status`}
    >
      <div className="mb-6">
        <h2 className="text-2xl font-semibold tracking-normal">Book a Demo</h2>
        <p
          id={`${formId}-description`}
          className="mt-2 text-sm leading-6 text-muted-foreground"
        >
          Tell us a bit about your clinic. We&apos;ll tailor the walkthrough to
          your intake, documentation, and billing reality.
        </p>
      </div>

      <div className="hidden" aria-hidden="true">
        <label htmlFor={`${formId}-website`}>Website</label>
        <input
          id={`${formId}-website`}
          tabIndex={-1}
          autoComplete="off"
          {...register("website")}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="text-sm font-medium" htmlFor={`${formId}-clinic`}>
            Clinic name
          </label>
          <input
            id={`${formId}-clinic`}
            className="mt-2 h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring"
            aria-invalid={Boolean(errors.clinicName)}
            aria-describedby={
              errors.clinicName ? `${formId}-clinic-error` : undefined
            }
            {...register("clinicName")}
          />
          <div id={`${formId}-clinic-error`}>
            <FieldError message={errors.clinicName?.message} />
          </div>
        </div>

        <div>
          <label className="text-sm font-medium" htmlFor={`${formId}-contact`}>
            Contact name
          </label>
          <input
            id={`${formId}-contact`}
            className="mt-2 h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring"
            aria-invalid={Boolean(errors.contactName)}
            aria-describedby={
              errors.contactName ? `${formId}-contact-error` : undefined
            }
            {...register("contactName")}
          />
          <div id={`${formId}-contact-error`}>
            <FieldError message={errors.contactName?.message} />
          </div>
        </div>

        <div>
          <label className="text-sm font-medium" htmlFor={`${formId}-email`}>
            Email
          </label>
          <input
            id={`${formId}-email`}
            type="email"
            className="mt-2 h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring"
            aria-invalid={Boolean(errors.email)}
            aria-describedby={
              errors.email ? `${formId}-email-error` : undefined
            }
            {...register("email")}
          />
          <div id={`${formId}-email-error`}>
            <FieldError message={errors.email?.message} />
          </div>
        </div>

        <div>
          <label className="text-sm font-medium" htmlFor={`${formId}-phone`}>
            Phone
          </label>
          <input
            id={`${formId}-phone`}
            type="tel"
            className="mt-2 h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring"
            aria-invalid={Boolean(errors.phone)}
            aria-describedby={
              errors.phone ? `${formId}-phone-error` : undefined
            }
            {...register("phone")}
          />
          <div id={`${formId}-phone-error`}>
            <FieldError message={errors.phone?.message} />
          </div>
        </div>

        <div>
          <label
            className="text-sm font-medium"
            htmlFor={`${formId}-therapists`}
          >
            Number of therapists
          </label>
          <input
            id={`${formId}-therapists`}
            type="number"
            min={1}
            className="mt-2 h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring"
            aria-invalid={Boolean(errors.numberOfTherapists)}
            aria-describedby={
              errors.numberOfTherapists
                ? `${formId}-therapists-error`
                : undefined
            }
            {...register("numberOfTherapists")}
          />
          <div id={`${formId}-therapists-error`}>
            <FieldError message={errors.numberOfTherapists?.message} />
          </div>
        </div>

        <div>
          <label className="text-sm font-medium" htmlFor={`${formId}-ehr`}>
            Current EHR
          </label>
          <input
            id={`${formId}-ehr`}
            className="mt-2 h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring"
            aria-invalid={Boolean(errors.currentEhr)}
            aria-describedby={
              errors.currentEhr ? `${formId}-ehr-error` : undefined
            }
            placeholder="SimplePractice, TherapyNotes, none..."
            {...register("currentEhr")}
          />
          <div id={`${formId}-ehr-error`}>
            <FieldError message={errors.currentEhr?.message} />
          </div>
        </div>
      </div>

      <div className="mt-4">
        <label className="text-sm font-medium" htmlFor={`${formId}-pain`}>
          Biggest pain point
        </label>
        <textarea
          id={`${formId}-pain`}
          rows={5}
          className="mt-2 w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring"
          aria-invalid={Boolean(errors.biggestPainPoint)}
          aria-describedby={
            errors.biggestPainPoint ? `${formId}-pain-error` : undefined
          }
          placeholder="What is hardest right now: getting intakes complete, closing notes, claims cleanup, therapist capacity..."
          {...register("biggestPainPoint")}
        />
        <div id={`${formId}-pain-error`}>
          <FieldError message={errors.biggestPainPoint?.message} />
        </div>
      </div>

      <div id={`${formId}-status`} className="mt-4" aria-live="polite">
        {serverError ? (
          <p className="text-sm text-destructive" role="alert">
            {serverError}
          </p>
        ) : null}
      </div>

      <Button
        type="submit"
        className="mt-5 w-full sm:w-auto"
        disabled={isSubmitting}
      >
        {isSubmitting ? (
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
        ) : null}
        {isSubmitting ? "Sending request..." : "Book a Demo"}
      </Button>
    </form>
  );
}
