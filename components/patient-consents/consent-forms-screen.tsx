"use client";

import {
  ArrowRight,
  CheckCircle2,
  FileSignature,
  Loader2,
  Mail,
  PenLine,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  type ConsentFormDefinition,
  type ConsentFormType,
} from "@/lib/consent-forms";

type ConsentStatus = {
  formType: ConsentFormType;
  status: "signed" | "skipped";
  formVersion: string;
  emailDeliveryStatus: "pending" | "sent" | "skipped" | "failed";
};

type LoadResponse = {
  forms: ConsentFormDefinition[];
  signedName: string;
  email: string;
  consents: ConsentStatus[];
};

type ActionState = {
  loading: boolean;
  error?: string;
  success?: string;
};

function formStatus(consents: ConsentStatus[], form: ConsentFormDefinition) {
  const consent = consents.find((item) => item.formType === form.type);

  if (!consent) {
    return "needs_signature";
  }

  if (consent.formVersion !== form.version) {
    return "updated_form";
  }

  return consent.status;
}

function statusLabel(status: string) {
  if (status === "signed") {
    return "Signed";
  }
  if (status === "skipped") {
    return "Sign later";
  }
  if (status === "updated_form") {
    return "Updated form";
  }
  return "Needs signature";
}

export function ConsentFormsScreen() {
  const signatureRef = useRef<SignatureCanvas | null>(null);
  const [forms, setForms] = useState<ConsentFormDefinition[]>([]);
  const [consents, setConsents] = useState<ConsentStatus[]>([]);
  const [activeType, setActiveType] = useState<ConsentFormType>(
    "hipaa_acknowledgment",
  );
  const [signedName, setSignedName] = useState("");
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(true);
  const [state, setState] = useState<ActionState>({ loading: false });

  const activeForm = useMemo(
    () => forms.find((form) => form.type === activeType) ?? forms[0],
    [activeType, forms],
  );
  const activeStatus = activeForm
    ? formStatus(consents, activeForm)
    : "needs_signature";
  const signedCount = consents.filter(
    (consent) => consent.status === "signed",
  ).length;
  const allFormsSigned = forms.length > 0 && signedCount === forms.length;

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const response = await fetch("/api/patient-consents");
        const body = (await response.json()) as LoadResponse & {
          error?: string;
        };

        if (!response.ok) {
          throw new Error(body.error ?? "Could not load consent forms.");
        }

        if (!cancelled) {
          setForms(body.forms);
          setSignedName(body.signedName);
          setEmail(body.email);
          setConsents(body.consents ?? []);
          setActiveType(body.forms[0]?.type ?? "hipaa_acknowledgment");
        }
      } catch (error) {
        if (!cancelled) {
          setState({
            loading: false,
            error:
              error instanceof Error
                ? error.message
                : "Could not load consent forms.",
          });
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void load();

    return () => {
      cancelled = true;
    };
  }, []);

  async function refreshConsents() {
    const response = await fetch("/api/patient-consents");
    const body = (await response.json()) as LoadResponse;
    setConsents(body.consents ?? []);
  }

  async function signCurrent() {
    if (!activeForm) {
      return;
    }

    if (!signedName.trim()) {
      setState({
        loading: false,
        error: "Enter your name before signing.",
      });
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
      const response = await fetch("/api/patient-consents/sign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          formType: activeForm.type,
          signedName,
          signatureDataUrl: signatureRef.current
            .getTrimmedCanvas()
            .toDataURL("image/png"),
        }),
      });
      const body = (await response.json()) as {
        error?: string;
        emailDeliveryStatus?: string;
      };

      if (!response.ok) {
        throw new Error(body.error ?? "Could not sign this consent.");
      }

      signatureRef.current.clear();
      await refreshConsents();
      setState({
        loading: false,
        success:
          body.emailDeliveryStatus === "sent"
            ? "Signed PDF saved and emailed to you."
            : "Signed PDF saved. Email delivery is not configured in this environment.",
      });
    } catch (error) {
      setState({
        loading: false,
        error:
          error instanceof Error
            ? error.message
            : "Could not sign this consent.",
      });
    }
  }

  async function skipCurrent() {
    if (!activeForm) {
      return;
    }

    setState({ loading: true });

    try {
      const response = await fetch("/api/patient-consents/skip", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ formType: activeForm.type }),
      });
      const body = (await response.json()) as { error?: string };

      if (!response.ok) {
        throw new Error(body.error ?? "Could not skip this consent.");
      }

      await refreshConsents();
      setState({
        loading: false,
        success:
          "Marked to sign later. Your chart is flagged so the clinic can follow up.",
      });
    } catch (error) {
      setState({
        loading: false,
        error:
          error instanceof Error
            ? error.message
            : "Could not skip this consent.",
      });
    }
  }

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background px-4 text-foreground">
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading consent forms...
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
              Intake consents
            </Badge>
            <h1 className="text-3xl font-semibold tracking-normal">
              Consent forms
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
              Please read each form before signing. You can sign now or skip and
              sign later so intake can keep moving.
            </p>
          </div>
          <Card className="lg:w-80">
            <CardContent className="flex items-center gap-3 p-4">
              <div className="flex size-10 items-center justify-center rounded-md bg-accent text-accent-foreground">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-medium">
                  {signedCount} of {forms.length} signed
                </p>
                <p className="text-xs text-muted-foreground">
                  PDFs are stored with the patient record.
                </p>
              </div>
            </CardContent>
          </Card>
        </header>

        {allFormsSigned ? (
          <Alert aria-live="polite">
            <CheckCircle2 className="h-4 w-4" />
            <AlertTitle>Consent packet complete</AlertTitle>
            <AlertDescription>
              All required consent forms are signed. You can return to the app
              home while the clinic reviews the intake packet.
            </AlertDescription>
          </Alert>
        ) : null}

        {state.error || state.success ? (
          <Alert
            variant={state.error ? "destructive" : "default"}
            aria-live="polite"
          >
            <CheckCircle2 className="h-4 w-4" />
            <AlertTitle>{state.error ? "Needs attention" : "Saved"}</AlertTitle>
            <AlertDescription>{state.error ?? state.success}</AlertDescription>
          </Alert>
        ) : null}

        <Tabs
          value={activeForm?.type}
          onValueChange={(value) => setActiveType(value as ConsentFormType)}
          className="gap-6 lg:grid lg:grid-cols-[320px_minmax(0,1fr)]"
        >
          <TabsList className="flex h-auto w-full justify-start gap-2 overflow-x-auto rounded-lg bg-muted/60 p-2 lg:sticky lg:top-6 lg:grid lg:grid-cols-1 lg:overflow-visible">
            {forms.map((form) => {
              const status = formStatus(consents, form);
              return (
                <TabsTrigger
                  key={form.type}
                  value={form.type}
                  className="h-auto min-h-11 min-w-64 shrink-0 justify-between gap-3 whitespace-normal px-3 py-2 text-left leading-snug lg:min-w-0"
                >
                  <span className="min-w-0 flex-1 truncate">
                    {form.shortTitle}
                  </span>
                  <Badge
                    variant={status === "signed" ? "default" : "outline"}
                    className="shrink-0"
                  >
                    {statusLabel(status)}
                  </Badge>
                </TabsTrigger>
              );
            })}
          </TabsList>

          {forms.map((form) => (
            <TabsContent key={form.type} value={form.type} className="mt-0">
              <Card>
                <CardHeader>
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <CardTitle>{form.title}</CardTitle>
                      <CardDescription>
                        Version {form.version}
                        {form.stateSpecific ? " | state-specific" : ""}
                      </CardDescription>
                    </div>
                    <FileSignature className="h-5 w-5 text-muted-foreground" />
                  </div>
                </CardHeader>
                <CardContent className="space-y-6">
                  <div className="max-h-[46vh] space-y-4 overflow-auto rounded-lg border border-border bg-background p-4 text-sm leading-6 sm:max-h-[52vh]">
                    {form.body.map((paragraph) => (
                      <p key={paragraph}>{paragraph}</p>
                    ))}
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="grid gap-2">
                      <Label htmlFor="signed-name">Printed name</Label>
                      <Input
                        id="signed-name"
                        value={signedName}
                        onChange={(event) => setSignedName(event.target.value)}
                      />
                    </div>
                    <div className="grid gap-2">
                      <Label>Email copy destination</Label>
                      <Input value={email} disabled />
                    </div>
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
                      Use your finger, stylus, or mouse. Turn your phone
                      sideways if you want more room.
                    </p>
                  </div>

                  {activeStatus === "signed" ? (
                    <div className="rounded-lg border border-border bg-muted/40 p-4">
                      <div className="flex items-start gap-3">
                        <CheckCircle2 className="mt-0.5 h-5 w-5 text-primary" />
                        <div>
                          <p className="text-sm font-medium">
                            This consent is signed
                          </p>
                          <p className="mt-1 text-sm leading-6 text-muted-foreground">
                            {allFormsSigned
                              ? "Your consent packet is complete. Continue back to the app home."
                              : "Choose the next unsigned consent from the list to keep going."}
                          </p>
                        </div>
                      </div>
                      <div className="mt-4 flex flex-col gap-3 sm:flex-row">
                        <Button variant="outline" asChild>
                          <Link href="/account">Back to app home</Link>
                        </Button>
                        {!allFormsSigned ? (
                          <Button
                            type="button"
                            onClick={() => {
                              const nextForm = forms.find(
                                (candidate) =>
                                  formStatus(consents, candidate) !== "signed",
                              );

                              if (nextForm) {
                                setActiveType(nextForm.type);
                              }
                            }}
                          >
                            Next unsigned form
                            <ArrowRight className="h-4 w-4" />
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
                      <Button
                        variant="outline"
                        disabled={state.loading}
                        onClick={skipCurrent}
                      >
                        Skip and sign later
                      </Button>
                      <Button disabled={state.loading} onClick={signCurrent}>
                        {state.loading ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <PenLine className="h-4 w-4" />
                        )}
                        Sign and save PDF
                      </Button>
                    </div>
                  )}

                  <Alert>
                    <Mail className="h-4 w-4" />
                    <AlertTitle>Copy for your records</AlertTitle>
                    <AlertDescription>
                      After signing, we generate a PDF with your signature,
                      printed name, date, IP address, and form version, then
                      email you a copy when email is configured.
                    </AlertDescription>
                  </Alert>
                </CardContent>
              </Card>
            </TabsContent>
          ))}
        </Tabs>
      </section>
    </main>
  );
}
