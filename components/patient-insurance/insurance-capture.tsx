"use client";

import posthog from "posthog-js";
import {
  ArrowRight,
  Camera,
  CheckCircle2,
  CreditCard,
  FileImage,
  Loader2,
  Plus,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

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
import {
  defaultInsuranceDraft,
  type CoverageStatus,
  type InsuranceCardDraft,
  type PatientInsuranceDraft,
} from "@/lib/patient-insurance";

type Side = "front" | "back";
type SaveState = {
  loading: boolean;
  error?: string;
  success?: string;
};

const coverageOptions: Array<{
  value: CoverageStatus;
  title: string;
  description: string;
}> = [
  {
    value: "insured",
    title: "I have insurance",
    description: "Upload your card and confirm the billing details.",
  },
  {
    value: "self_pay",
    title: "Self-pay",
    description: "Continue without insurance so the clinic can discuss rates.",
  },
  {
    value: "sliding_scale",
    title: "Sliding scale",
    description: "Ask the clinic to review reduced-fee options.",
  },
  {
    value: "no_insurance",
    title: "No insurance",
    description: "Continue intake without losing your place.",
  },
];

function blankSecondary(): InsuranceCardDraft {
  return {
    coverageOrder: "secondary",
    memberId: "",
    groupNumber: "",
    planName: "",
    payer: "",
  };
}

function revokePreview(url: string | undefined) {
  if (url?.startsWith("blob:")) {
    URL.revokeObjectURL(url);
  }
}

async function compressImage(file: File) {
  const bitmap = await createImageBitmap(file);
  const maxSide = 1600;
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext("2d");

  if (!context) {
    throw new Error("Your browser could not prepare this image.");
  }

  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error("Your browser could not compress this image."));
        }
      },
      "image/jpeg",
      0.78,
    );
  });
}

function extractInsuranceFields(text: string) {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const member =
    text.match(
      /(?:member|subscriber|id|member id)[:#\s-]*([A-Z0-9-]{5,})/i,
    )?.[1] ?? "";
  const group = text.match(/(?:group|grp)[:#\s-]*([A-Z0-9-]{3,})/i)?.[1] ?? "";
  const planHint = lines.find((line) =>
    /medicaid|medicare|blue|aetna|cigna|united|molina|priority|anthem|health/i.test(
      line,
    ),
  );

  return {
    memberId: member,
    groupNumber: group,
    planName: planHint ?? "",
    payer: planHint ?? "",
  };
}

function Field({
  label,
  value,
  onChange,
  autoComplete,
}: {
  label: string;
  value: string | undefined;
  onChange: (value: string) => void;
  autoComplete?: string;
}) {
  return (
    <div className="grid gap-2">
      <Label>{label}</Label>
      <Input
        value={value ?? ""}
        autoComplete={autoComplete}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

function CardImageUpload({
  card,
  side,
  onUpload,
}: {
  card: InsuranceCardDraft;
  side: Side;
  onUpload: (side: Side, file: File) => void;
}) {
  const preview = side === "front" ? card.frontPreviewUrl : card.backPreviewUrl;
  const uploading = side === "front" ? card.frontUploading : card.backUploading;
  const error = side === "front" ? card.frontError : card.backError;
  const storageId = side === "front" ? card.frontStorageId : card.backStorageId;
  const id = `${card.coverageOrder}-${side}-card`;

  return (
    <div className="rounded-lg border border-border bg-background p-3">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <Label htmlFor={id} className="capitalize">
            {side} of card
          </Label>
          <p className="mt-1 text-xs text-muted-foreground">
            Camera or photo upload, compressed before sending.
          </p>
        </div>
        {storageId ? <Badge variant="secondary">Uploaded</Badge> : null}
      </div>
      <label
        htmlFor={id}
        className="flex min-h-40 cursor-pointer items-center justify-center overflow-hidden rounded-md border border-dashed border-border bg-muted/40 text-center"
      >
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={preview}
            alt={`${card.coverageOrder} insurance ${side}`}
            className="h-full max-h-52 w-full object-contain"
          />
        ) : (
          <span className="flex flex-col items-center gap-2 p-6 text-sm text-muted-foreground">
            <Camera className="h-5 w-5" />
            Tap to capture or choose photo
          </span>
        )}
      </label>
      <input
        id={id}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) {
            onUpload(side, file);
          }
          event.target.value = "";
        }}
      />
      {uploading ? (
        <p className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="h-3 w-3 animate-spin" />
          Compressing and uploading...
        </p>
      ) : null}
      {error ? (
        <p className="mt-2 text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function InsuranceCapture() {
  const [draft, setDraft] = useState<PatientInsuranceDraft>(
    defaultInsuranceDraft(),
  );
  const [loading, setLoading] = useState(true);
  const [saveState, setSaveState] = useState<SaveState>({ loading: false });
  const [confirming, setConfirming] = useState(false);

  const insured = draft.coverageStatus === "insured";
  const activeCards = useMemo(
    () =>
      insured
        ? draft.cards.filter(
            (card) =>
              card.coverageOrder === "primary" ||
              (draft.includeSecondary && card.coverageOrder === "secondary"),
          )
        : [],
    [draft.cards, draft.includeSecondary, insured],
  );

  useEffect(() => {
    let cancelled = false;

    async function loadInsurance() {
      try {
        const response = await fetch("/api/patient-insurance");
        const body = (await response.json()) as PatientInsuranceDraft & {
          error?: string;
        };

        if (!response.ok) {
          throw new Error(body.error ?? "We could not load insurance details.");
        }

        if (!cancelled) {
          const loaded = {
            ...defaultInsuranceDraft(),
            ...body,
            cards: body.cards?.length
              ? body.cards
              : defaultInsuranceDraft().cards,
          };
          setDraft(loaded);
        }
      } catch (error) {
        if (!cancelled) {
          setSaveState({
            loading: false,
            error:
              error instanceof Error
                ? error.message
                : "We could not load insurance details.",
          });
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadInsurance();

    return () => {
      cancelled = true;
    };
  }, []);

  function setCoverageStatus(value: CoverageStatus) {
    setDraft((current) => ({
      ...current,
      coverageStatus: value,
      includeSecondary: value === "insured" ? current.includeSecondary : false,
    }));
  }

  function updateCard(
    order: "primary" | "secondary",
    patch: Partial<InsuranceCardDraft>,
  ) {
    setDraft((current) => ({
      ...current,
      cards: current.cards.map((card) =>
        card.coverageOrder === order ? { ...card, ...patch } : card,
      ),
    }));
  }

  function ensureSecondary() {
    setDraft((current) => {
      const hasSecondary = current.cards.some(
        (card) => card.coverageOrder === "secondary",
      );

      return {
        ...current,
        includeSecondary: true,
        cards: hasSecondary
          ? current.cards
          : [...current.cards, blankSecondary()],
      };
    });
  }

  function removeSecondary() {
    setDraft((current) => ({
      ...current,
      includeSecondary: false,
      cards: current.cards.filter((card) => card.coverageOrder !== "secondary"),
    }));
  }

  async function runOcr(blob: Blob, order: "primary" | "secondary") {
    try {
      const { recognize } = await import("tesseract.js");
      const result = await recognize(blob, "eng");
      const text = result.data.text.slice(0, 1200);
      const extracted = extractInsuranceFields(text);

      updateCard(order, {
        ocrTextPreview: text,
        memberId: extracted.memberId || undefined,
        groupNumber: extracted.groupNumber || undefined,
        planName: extracted.planName || undefined,
        payer: extracted.payer || undefined,
      });

      posthog.capture("patient_insurance_ocr_completed", {
        coverageOrder: order,
        foundMemberId: Boolean(extracted.memberId),
        foundGroupNumber: Boolean(extracted.groupNumber),
      });
    } catch {
      updateCard(order, {
        ocrTextPreview:
          "OCR could not confidently read this image. Please enter the card details manually.",
      });
    }
  }

  async function uploadImage(
    order: "primary" | "secondary",
    side: Side,
    file: File,
  ) {
    const uploadingKey = side === "front" ? "frontUploading" : "backUploading";
    const errorKey = side === "front" ? "frontError" : "backError";
    const previewKey = side === "front" ? "frontPreviewUrl" : "backPreviewUrl";
    const storageKey = side === "front" ? "frontStorageId" : "backStorageId";
    const existing = draft.cards.find((card) => card.coverageOrder === order);

    revokePreview(existing?.[previewKey]);
    updateCard(order, { [uploadingKey]: true, [errorKey]: undefined });

    try {
      const compressed = await compressImage(file);
      const previewUrl = URL.createObjectURL(compressed);
      const uploadUrlResponse = await fetch(
        "/api/patient-insurance/upload-url",
        {
          method: "POST",
        },
      );
      const uploadUrlBody = (await uploadUrlResponse.json()) as {
        uploadUrl?: string;
        error?: string;
      };

      if (!uploadUrlResponse.ok || !uploadUrlBody.uploadUrl) {
        throw new Error(uploadUrlBody.error ?? "Could not prepare upload.");
      }

      const uploadResponse = await fetch(uploadUrlBody.uploadUrl, {
        method: "POST",
        headers: { "Content-Type": "image/jpeg" },
        body: compressed,
      });
      const uploadBody = (await uploadResponse.json()) as {
        storageId?: string;
      };

      if (!uploadResponse.ok || !uploadBody.storageId) {
        throw new Error("The card image did not upload.");
      }

      updateCard(order, {
        [previewKey]: previewUrl,
        [storageKey]: uploadBody.storageId,
        [uploadingKey]: false,
      });

      if (side === "front") {
        void runOcr(compressed, order);
      }

      posthog.capture("patient_insurance_card_uploaded", {
        coverageOrder: order,
        side,
        originalBytes: file.size,
        compressedBytes: compressed.size,
      });
    } catch (error) {
      updateCard(order, {
        [uploadingKey]: false,
        [errorKey]:
          error instanceof Error
            ? error.message
            : "The card image did not upload.",
      });
    }
  }

  async function saveInsurance(confirmed: boolean) {
    setSaveState({ loading: true });

    try {
      const response = await fetch("/api/patient-insurance", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          coverageStatus: draft.coverageStatus,
          confirmed,
          cards: activeCards.map((card) => ({
            coverageOrder: card.coverageOrder,
            memberId: card.memberId,
            groupNumber: card.groupNumber,
            planName: card.planName,
            payer: card.payer,
            frontStorageId: card.frontStorageId,
            backStorageId: card.backStorageId,
            ocrTextPreview: card.ocrTextPreview,
          })),
        }),
      });
      const body = (await response.json()) as { error?: string };

      if (!response.ok) {
        throw new Error(body.error ?? "We could not save insurance details.");
      }

      setSaveState({
        loading: false,
        success: confirmed
          ? "Insurance details confirmed. Eligibility checks can be added next."
          : "Insurance details saved.",
      });
      setConfirming(confirmed);
      posthog.capture("patient_insurance_saved", {
        coverageStatus: draft.coverageStatus,
        cardCount: activeCards.length,
        confirmed,
      });
    } catch (error) {
      setSaveState({
        loading: false,
        error:
          error instanceof Error
            ? error.message
            : "We could not save insurance details.",
      });
    }
  }

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background px-4 text-foreground">
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading insurance capture...
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-background px-4 py-6 text-foreground sm:px-6">
      <section className="mx-auto max-w-6xl space-y-6">
        <header className="grid gap-4 lg:grid-cols-[1fr_auto] lg:items-end">
          <div>
            <Badge variant="secondary" className="mb-3">
              Billing intake
            </Badge>
            <h1 className="text-3xl font-semibold tracking-normal">
              Insurance information
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
              Upload card photos or choose a no-insurance path. Your card is
              encrypted and only used for billing, eligibility, and payer
              workflows.
            </p>
          </div>
          <Alert className="lg:max-w-sm">
            <ShieldCheck className="h-4 w-4" />
            <AlertTitle>Encrypted billing use only</AlertTitle>
            <AlertDescription>
              Card images are stored in Convex file storage and retained under
              the billing records retention policy.
            </AlertDescription>
          </Alert>
        </header>

        {saveState.error || saveState.success ? (
          <Alert
            variant={saveState.error ? "destructive" : "default"}
            aria-live="polite"
          >
            <CheckCircle2 className="h-4 w-4" />
            <AlertTitle>
              {saveState.error ? "Needs attention" : "Saved"}
            </AlertTitle>
            <AlertDescription>
              {saveState.error ?? saveState.success}
            </AlertDescription>
          </Alert>
        ) : null}

        <Card>
          <CardHeader>
            <CardTitle>Coverage path</CardTitle>
            <CardDescription>
              Choose what fits today. We do not want uninsured patients to get
              stuck here.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {coverageOptions.map((option) => (
              <button
                key={option.value}
                type="button"
                className={`rounded-lg border p-4 text-left transition ${
                  draft.coverageStatus === option.value
                    ? "border-primary bg-primary/10"
                    : "border-border bg-background hover:border-primary/50"
                }`}
                onClick={() => setCoverageStatus(option.value)}
              >
                <span className="text-sm font-medium">{option.title}</span>
                <span className="mt-2 block text-xs leading-5 text-muted-foreground">
                  {option.description}
                </span>
              </button>
            ))}
          </CardContent>
        </Card>

        {insured ? (
          <div className="grid gap-5">
            {activeCards.map((card) => (
              <Card key={card.coverageOrder}>
                <CardHeader>
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <CardTitle className="capitalize">
                        {card.coverageOrder} insurance
                      </CardTitle>
                      <CardDescription>
                        Capture both sides and correct any OCR guesses before
                        confirmation.
                      </CardDescription>
                    </div>
                    <CreditCard className="h-5 w-5 text-muted-foreground" />
                  </div>
                </CardHeader>
                <CardContent className="grid gap-5">
                  <div className="grid gap-4 lg:grid-cols-2">
                    <CardImageUpload
                      card={card}
                      side="front"
                      onUpload={(side, file) =>
                        uploadImage(card.coverageOrder, side, file)
                      }
                    />
                    <CardImageUpload
                      card={card}
                      side="back"
                      onUpload={(side, file) =>
                        uploadImage(card.coverageOrder, side, file)
                      }
                    />
                  </div>

                  {card.ocrTextPreview ? (
                    <Alert>
                      <FileImage className="h-4 w-4" />
                      <AlertTitle>OCR draft</AlertTitle>
                      <AlertDescription>
                        We tried to read the front of the card on this device.
                        Please correct anything that looks off before
                        confirming.
                      </AlertDescription>
                    </Alert>
                  ) : null}

                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field
                      label="Member ID"
                      value={card.memberId}
                      onChange={(value) =>
                        updateCard(card.coverageOrder, { memberId: value })
                      }
                    />
                    <Field
                      label="Group number"
                      value={card.groupNumber}
                      onChange={(value) =>
                        updateCard(card.coverageOrder, { groupNumber: value })
                      }
                    />
                    <Field
                      label="Plan name"
                      value={card.planName}
                      onChange={(value) =>
                        updateCard(card.coverageOrder, { planName: value })
                      }
                    />
                    <Field
                      label="Payer"
                      value={card.payer}
                      onChange={(value) =>
                        updateCard(card.coverageOrder, { payer: value })
                      }
                    />
                  </div>
                </CardContent>
              </Card>
            ))}

            <div className="flex flex-col gap-3 sm:flex-row">
              {!draft.includeSecondary ? (
                <Button variant="outline" onClick={ensureSecondary}>
                  <Plus className="h-4 w-4" />
                  Add secondary insurance
                </Button>
              ) : (
                <Button variant="outline" onClick={removeSecondary}>
                  <Trash2 className="h-4 w-4" />
                  Remove secondary insurance
                </Button>
              )}
            </div>
          </div>
        ) : (
          <Card>
            <CardHeader>
              <CardTitle>Continue without insurance</CardTitle>
              <CardDescription>
                The clinic can review self-pay or sliding-scale options before
                scheduling.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Alert>
                <ShieldCheck className="h-4 w-4" />
                <AlertTitle>No card needed right now</AlertTitle>
                <AlertDescription>
                  We will save this choice so intake can continue without making
                  you upload insurance you do not have.
                </AlertDescription>
              </Alert>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle>Confirm before eligibility</CardTitle>
            <CardDescription>
              We will not call eligibility APIs yet. This confirms what should
              be used when that step is added.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {insured ? (
              <div className="grid gap-3 md:grid-cols-2">
                {activeCards.map((card) => (
                  <div
                    key={card.coverageOrder}
                    className="rounded-lg border border-border bg-background p-4"
                  >
                    <p className="mb-3 text-sm font-medium capitalize">
                      {card.coverageOrder}
                    </p>
                    <dl className="grid gap-2 text-sm">
                      <div className="flex justify-between gap-4">
                        <dt className="text-muted-foreground">Payer</dt>
                        <dd>{card.payer || "Not entered"}</dd>
                      </div>
                      <div className="flex justify-between gap-4">
                        <dt className="text-muted-foreground">Plan</dt>
                        <dd>{card.planName || "Not entered"}</dd>
                      </div>
                      <div className="flex justify-between gap-4">
                        <dt className="text-muted-foreground">Member ID</dt>
                        <dd>{card.memberId || "Not entered"}</dd>
                      </div>
                      <div className="flex justify-between gap-4">
                        <dt className="text-muted-foreground">Images</dt>
                        <dd>
                          {card.frontStorageId && card.backStorageId
                            ? "Front and back"
                            : card.frontStorageId || card.backStorageId
                              ? "Partial"
                              : "Not uploaded"}
                        </dd>
                      </div>
                    </dl>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                Selected path:{" "}
                <span className="font-medium text-foreground">
                  {
                    coverageOptions.find(
                      (option) => option.value === draft.coverageStatus,
                    )?.title
                  }
                </span>
              </p>
            )}

            {confirming ? (
              <div className="rounded-lg border border-border bg-muted/40 p-4">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 text-primary" />
                  <div>
                    <p className="text-sm font-medium">
                      Insurance choice confirmed
                    </p>
                    <p className="mt-1 text-sm leading-6 text-muted-foreground">
                      Your billing intake is saved. Continue to consents, or
                      return to the app home.
                    </p>
                  </div>
                </div>
                <div className="mt-4 flex flex-col gap-3 sm:flex-row">
                  <Button variant="outline" asChild>
                    <Link href="/account">Back to app home</Link>
                  </Button>
                  <Button asChild>
                    <Link href="/patient/consents">
                      Continue to consents
                      <ArrowRight className="h-4 w-4" />
                    </Link>
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-3 sm:flex-row sm:justify-end">
                <Button
                  variant="outline"
                  disabled={saveState.loading}
                  onClick={() => saveInsurance(false)}
                >
                  {saveState.loading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : null}
                  Save for later
                </Button>
                <Button
                  disabled={saveState.loading}
                  onClick={() => saveInsurance(true)}
                >
                  {saveState.loading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" />
                  )}
                  Confirm details
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
