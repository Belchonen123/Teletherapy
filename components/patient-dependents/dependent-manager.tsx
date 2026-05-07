"use client";

import { CheckCircle2, Copy, Loader2, ShieldCheck, Users } from "lucide-react";
import Link from "next/link";
import { type FormEvent, useEffect, useMemo, useState } from "react";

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
import { Checkbox } from "@/components/ui/checkbox";
import { usStates } from "@/lib/patient-registration";

type GuardianFormData = {
  guardianName: string;
  guardianEmail: string;
  guardianPhone: string;
  guardianRelationship: string;
  canMakeMedicalDecisions: boolean;
  canMakeFinancialDecisions: boolean;
  canReceiveClinicalCopy: boolean;
};

type GuardianSubmitData = {
  guardianName: string;
  guardianEmail?: string;
  guardianPhone?: string;
  guardianRelationship?: string;
  guardianRole: "primary" | "secondary";
  canMakeMedicalDecisions: boolean;
  canMakeFinancialDecisions: boolean;
  canReceiveClinicalCopy: boolean;
  sharedCustody?: boolean;
};

type DependentDraft = {
  firstName: string;
  lastName: string;
  preferredName: string;
  dateOfBirth: string;
  stateOfResidence: string;
  financialDecisionAuthority: "guardian" | "shared" | "patient";
  claimsEarlyFromAge: string;
  clinicianConfidentialityNotes: string;
  includeSecondaryGuardian: boolean;
  sharedCustody: boolean;
  primaryGuardian: GuardianFormData;
  secondaryGuardian: GuardianFormData;
};

type DependentRecord = {
  _id: string;
  displayName: string;
  dateOfBirth?: string;
  minorConfidentialityAge?: number;
  minorCanClaimFromAge?: number;
  minorStateCode?: string;
  guardianRelationship?:
    | "primary"
    | "secondary"
    | "financial_authority"
    | "shared";
  isGuardianManagedMinor?: boolean;
  financialDecisionAuthority?: "guardian" | "shared" | "patient";
  guardianConsentState?: string;
};

type LoadState = {
  dependents: DependentRecord[];
  error?: string;
};

const roleOptions: Array<{
  value: "guardian" | "shared" | "patient";
  label: string;
}> = [
  { value: "guardian", label: "Guardian directs treatment" },
  { value: "shared", label: "Shared with patient and guardian" },
  { value: "patient", label: "Patient has direct treatment authority" },
];

const blankState: DependentDraft = {
  firstName: "",
  lastName: "",
  preferredName: "",
  dateOfBirth: "",
  stateOfResidence: "",
  financialDecisionAuthority: "guardian",
  claimsEarlyFromAge: "",
  clinicianConfidentialityNotes: "",
  includeSecondaryGuardian: false,
  sharedCustody: false,
  primaryGuardian: {
    guardianName: "",
    guardianEmail: "",
    guardianPhone: "",
    guardianRelationship: "",
    canMakeMedicalDecisions: true,
    canMakeFinancialDecisions: true,
    canReceiveClinicalCopy: true,
  },
  secondaryGuardian: {
    guardianName: "",
    guardianEmail: "",
    guardianPhone: "",
    guardianRelationship: "",
    canMakeMedicalDecisions: false,
    canMakeFinancialDecisions: false,
    canReceiveClinicalCopy: true,
  },
};

function fieldErrorMessage(error: unknown, fallback: string) {
  if (error instanceof Error) {
    return error.message || fallback;
  }

  return fallback;
}

function parseAge(value: string) {
  const age = Number.parseInt(value, 10);
  return Number.isNaN(age) ? undefined : age;
}

export function PatientDependentManager() {
  const [loading, setLoading] = useState(true);
  const [list, setList] = useState<DependentRecord[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [form, setForm] = useState<DependentDraft>({ ...blankState });
  const [showForm, setShowForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [copiedPatientId, setCopiedPatientId] = useState<string | null>(null);

  const claimAgeHint = useMemo(() => {
    return parseAge(form.claimsEarlyFromAge);
  }, [form.claimsEarlyFromAge]);

  useEffect(() => {
    let cancelled = false;

    async function loadDependents() {
      try {
        const response = await fetch("/api/patient-dependents");
        const body = (await response.json()) as LoadState;

        if (!response.ok || !Array.isArray(body.dependents)) {
          throw new Error(body.error ?? "Unable to load dependents.");
        }

        if (!cancelled) {
          setList(body.dependents);
        }
      } catch (error) {
        if (!cancelled) {
          setStatus(fieldErrorMessage(error, "Unable to load dependents."));
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadDependents();

    return () => {
      cancelled = true;
    };
  }, []);

  function updatePrimary<K extends keyof GuardianFormData>(
    key: K,
    value: string | boolean,
  ) {
    setForm((current) => ({
      ...current,
      primaryGuardian: {
        ...current.primaryGuardian,
        [key]: value,
      },
    }));
  }

  function updateSecondary<K extends keyof GuardianFormData>(
    key: K,
    value: string | boolean,
  ) {
    setForm((current) => ({
      ...current,
      secondaryGuardian: {
        ...current.secondaryGuardian,
        [key]: value,
      },
    }));
  }

  async function refresh() {
    setLoading(true);
    setStatus(null);

    try {
      const response = await fetch("/api/patient-dependents");
      const body = (await response.json()) as LoadState;

      if (!response.ok || !Array.isArray(body.dependents)) {
        throw new Error(body.error ?? "Could not load dependents.");
      }

      setList(body.dependents);
    } catch (error) {
      setStatus(fieldErrorMessage(error, "Could not load dependents."));
    } finally {
      setLoading(false);
    }
  }

  function resetForm() {
    setForm({ ...blankState });
    setShowForm(false);
  }

  async function createDependent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setStatus(null);

    try {
      const claimsEarlyFromAge = parseAge(form.claimsEarlyFromAge);

      const guardians: GuardianSubmitData[] = [
        {
          guardianName: form.primaryGuardian.guardianName.trim(),
          guardianEmail: form.primaryGuardian.guardianEmail.trim() || undefined,
          guardianPhone: form.primaryGuardian.guardianPhone.trim() || undefined,
          guardianRelationship:
            form.primaryGuardian.guardianRelationship.trim() || undefined,
          guardianRole: "primary" as const,
          canMakeMedicalDecisions: form.primaryGuardian.canMakeMedicalDecisions,
          canMakeFinancialDecisions:
            form.primaryGuardian.canMakeFinancialDecisions,
          canReceiveClinicalCopy: form.primaryGuardian.canReceiveClinicalCopy,
          sharedCustody: form.sharedCustody || undefined,
        },
      ];

      if (
        form.includeSecondaryGuardian &&
        form.secondaryGuardian.guardianName.trim()
      ) {
        guardians.push({
          guardianName: form.secondaryGuardian.guardianName.trim(),
          guardianEmail:
            form.secondaryGuardian.guardianEmail.trim() || undefined,
          guardianPhone:
            form.secondaryGuardian.guardianPhone.trim() || undefined,
          guardianRelationship:
            form.secondaryGuardian.guardianRelationship.trim() || undefined,
          guardianRole: "secondary" as const,
          canMakeMedicalDecisions:
            form.secondaryGuardian.canMakeMedicalDecisions,
          canMakeFinancialDecisions:
            form.secondaryGuardian.canMakeFinancialDecisions,
          canReceiveClinicalCopy: form.secondaryGuardian.canReceiveClinicalCopy,
          sharedCustody: form.sharedCustody || undefined,
        });
      }

      const response = await fetch("/api/patient-dependents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          firstName: form.firstName,
          lastName: form.lastName,
          preferredName: form.preferredName,
          dateOfBirth: form.dateOfBirth,
          stateOfResidence: form.stateOfResidence,
          financialDecisionAuthority: form.financialDecisionAuthority,
          clinicianConfidentialityNotes: form.clinicianConfidentialityNotes,
          claimsEarlyFromAge,
          guardians,
        }),
      });

      const body = (await response.json()) as
        | { patientId?: string; error?: string }
        | undefined;
      if (!response.ok) {
        throw new Error(body?.error ?? "Could not create dependent.");
      }

      setStatus(
        `Minor account created. ${body?.patientId ? "The dependent profile is now ready for intake." : ""}`,
      );
      resetForm();
      await refresh();
    } catch (error) {
      setStatus(fieldErrorMessage(error, "Could not create dependent."));
    } finally {
      setSubmitting(false);
    }
  }

  async function switchTo(patientId: string) {
    setStatus(null);

    try {
      const response = await fetch("/api/patient-context", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "switch", patientId }),
      });

      if (!response.ok) {
        throw new Error("Could not switch to this child chart.");
      }

      setStatus("Switching to dependent intake...");
      window.location.href = "/patient/register";
    } catch (error) {
      setStatus(fieldErrorMessage(error, "Could not switch to child chart."));
    }
  }

  async function issueClaimLink(patientId: string) {
    setStatus("Creating child claim link...");
    setCopiedPatientId(patientId);

    try {
      const response = await fetch("/api/patient-dependents/claim-token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patientId }),
      });
      const body = (await response.json()) as
        | { token?: string; expiresAt?: number; error?: string }
        | undefined;

      if (!response.ok || !body?.token) {
        throw new Error(body?.error ?? "Could not create claim token.");
      }

      const url = `${window.location.origin}/patient/claim-minor?token=${body.token}`;
      await navigator.clipboard.writeText(url);
      setStatus(`Copy this claim URL and share with the teen: ${url}`);
    } catch (error) {
      setStatus(fieldErrorMessage(error, "Could not create claim link."));
    } finally {
      setCopiedPatientId(null);
    }
  }

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background px-4 text-foreground">
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading dependent care list...
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-background px-4 py-6 text-foreground sm:px-6">
      <section className="mx-auto max-w-6xl space-y-6">
        <header className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <Badge variant="secondary" className="mb-3">
              Dependent management
            </Badge>
            <h1 className="text-3xl font-semibold tracking-normal">
              Guardians: create and manage minor accounts
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
              Open one child profile at a time, manage intake on their behalf,
              and then hand off access when they age into independent access.
            </p>
          </div>
          <Button
            variant="outline"
            onClick={() => setShowForm((current) => !current)}
          >
            {showForm ? "Cancel create" : "Create minor account"}
          </Button>
        </header>

        {status ? (
          <Alert
            variant={status.includes("Could not") ? "destructive" : "default"}
            aria-live="polite"
          >
            <CheckCircle2 className="h-4 w-4" />
            <AlertTitle>Status</AlertTitle>
            <AlertDescription>{status}</AlertDescription>
          </Alert>
        ) : null}

        <Card>
          <CardHeader>
            <CardTitle>Claim settings and confidentiality settings</CardTitle>
            <CardDescription>
              Confidentiality thresholds are stored per minor and visible to the
              clinic when the dependent is active.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {list.length === 0 ? (
              <p className="rounded-md border border-dashed border-border bg-muted/30 p-4 text-sm text-muted-foreground">
                No minor dependents yet. Add one so you can start intake on
                their behalf.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-sm">
                  <thead>
                    <tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                      <th className="pb-3 pr-4 font-medium">Minor</th>
                      <th className="px-4 py-3 font-medium">State</th>
                      <th className="px-4 py-3 font-medium">
                        Minor claim rule
                      </th>
                      <th className="px-4 py-3 font-medium">Authority</th>
                      <th className="px-4 py-3 font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((child) => (
                      <tr key={child._id} className="border-b border-border/70">
                        <td className="py-4 pr-4">
                          <p className="font-medium">{child.displayName}</p>
                          <p className="text-xs text-muted-foreground">
                            {child.isGuardianManagedMinor
                              ? "Minor profile"
                              : "Adult"}
                          </p>
                        </td>
                        <td className="px-4 py-4 font-mono text-xs text-muted-foreground">
                          {child.minorStateCode ?? "Unknown"}
                        </td>
                        <td className="px-4 py-4">
                          <Badge variant="outline">
                            until age{" "}
                            {child.minorCanClaimFromAge ??
                              child.minorConfidentialityAge ??
                              "18"}
                          </Badge>
                        </td>
                        <td className="px-4 py-4">
                          <Badge variant="secondary" className="capitalize">
                            {child.financialDecisionAuthority ?? "guardian"}
                          </Badge>
                        </td>
                        <td className="px-4 py-4">
                          <div className="flex flex-wrap gap-2">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => switchTo(child._id)}
                            >
                              <Users className="h-4 w-4" />
                              Manage intake
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => issueClaimLink(child._id)}
                              disabled={copiedPatientId === child._id}
                            >
                              <Copy className="h-4 w-4" />
                              {copiedPatientId === child._id
                                ? "Copying link..."
                                : "Create claim link"}
                            </Button>
                            <Button size="sm" asChild>
                              <Link
                                href={`/patient/intake/presenting-concerns`}
                              >
                                <ShieldCheck className="h-4 w-4" />
                                Child chart
                              </Link>
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        {showForm ? (
          <form onSubmit={createDependent} className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Create a dependent profile</CardTitle>
                <CardDescription>
                  We will keep this chart separate from other dependents and the
                  parent account.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-6">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Label htmlFor="minor-first">Minor first name</Label>
                  <Label htmlFor="minor-last">Minor last name</Label>
                  <Input
                    id="minor-first"
                    value={form.firstName}
                    required
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        firstName: event.target.value,
                      }))
                    }
                  />
                  <Input
                    id="minor-last"
                    value={form.lastName}
                    required
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        lastName: event.target.value,
                      }))
                    }
                  />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="grid gap-2">
                    <Label htmlFor="minor-preferred">Preferred name</Label>
                    <Input
                      id="minor-preferred"
                      value={form.preferredName}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          preferredName: event.target.value,
                        }))
                      }
                    />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="minor-dob">Date of birth</Label>
                    <Input
                      id="minor-dob"
                      type="date"
                      required
                      value={form.dateOfBirth}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          dateOfBirth: event.target.value,
                        }))
                      }
                    />
                  </div>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="grid gap-2">
                    <Label htmlFor="minor-state">State of residence</Label>
                    <select
                      id="minor-state"
                      required
                      value={form.stateOfResidence}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          stateOfResidence: event.target.value,
                        }))
                      }
                      className="h-10 rounded-md border border-input bg-background px-3 text-sm"
                    >
                      <option value="">Choose state</option>
                      {usStates.map((state) => (
                        <option key={state} value={state}>
                          {state}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="minor-authority">Treatment authority</Label>
                    <select
                      id="minor-authority"
                      value={form.financialDecisionAuthority}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          financialDecisionAuthority: event.target.value as
                            | "guardian"
                            | "shared"
                            | "patient",
                        }))
                      }
                      className="h-10 rounded-md border border-input bg-background px-3 text-sm"
                    >
                      {roleOptions.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="grid gap-2">
                    <Label htmlFor="minor-claim-age">
                      Claim age (optional)
                    </Label>
                    <Input
                      id="minor-claim-age"
                      type="number"
                      min={12}
                      max={18}
                      placeholder="18"
                      value={form.claimsEarlyFromAge}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          claimsEarlyFromAge: event.target.value,
                        }))
                      }
                    />
                    <p className="text-xs text-muted-foreground">
                      If blank, this defaults to state confidentiality
                      threshold.
                      {typeof claimAgeHint === "number"
                        ? ` Suggested default: ${claimAgeHint}.`
                        : ""}
                    </p>
                  </div>
                  <div className="grid gap-2">
                    <Label>Primary guardian</Label>
                    <Input
                      placeholder="Guardian name"
                      value={form.primaryGuardian.guardianName}
                      required
                      onChange={(event) =>
                        updatePrimary("guardianName", event.target.value)
                      }
                    />
                  </div>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="minor-privacy-note">
                    Clinician confidentiality notes
                  </Label>
                  <Input
                    id="minor-privacy-note"
                    value={form.clinicianConfidentialityNotes}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        clinicianConfidentialityNotes: event.target.value,
                      }))
                    }
                  />
                </div>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">
                      Primary guardian legal authority
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Set medical, financial, and communication permissions for
                      this minor chart.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="grid gap-3 sm:grid-cols-3">
                    <label className="flex items-center gap-2">
                      <Checkbox
                        checked={form.primaryGuardian.canMakeMedicalDecisions}
                        onCheckedChange={(value) =>
                          updatePrimary(
                            "canMakeMedicalDecisions",
                            Boolean(value),
                          )
                        }
                      />
                      Can make medical treatment decisions
                    </label>
                    <label className="flex items-center gap-2">
                      <Checkbox
                        checked={form.primaryGuardian.canMakeFinancialDecisions}
                        onCheckedChange={(value) =>
                          updatePrimary(
                            "canMakeFinancialDecisions",
                            Boolean(value),
                          )
                        }
                      />
                      Financial responsibility
                    </label>
                    <label className="flex items-center gap-2">
                      <Checkbox
                        checked={form.primaryGuardian.canReceiveClinicalCopy}
                        onCheckedChange={(value) =>
                          updatePrimary(
                            "canReceiveClinicalCopy",
                            Boolean(value),
                          )
                        }
                      />
                      Receive clinical updates
                    </label>
                  </CardContent>
                </Card>

                <div className="grid gap-4">
                  <label className="flex items-center gap-2">
                    <Checkbox
                      checked={form.sharedCustody}
                      onCheckedChange={(value) =>
                        setForm((current) => ({
                          ...current,
                          sharedCustody: Boolean(value),
                          includeSecondaryGuardian: Boolean(value)
                            ? current.includeSecondaryGuardian || true
                            : current.includeSecondaryGuardian,
                        }))
                      }
                    />
                    This child has shared-custody coordination
                  </label>
                  <label className="flex items-center gap-2">
                    <Checkbox
                      checked={form.includeSecondaryGuardian}
                      onCheckedChange={(value) =>
                        setForm((current) => ({
                          ...current,
                          includeSecondaryGuardian: Boolean(value),
                        }))
                      }
                    />
                    Add a second parent/guardian now
                  </label>
                </div>

                {form.includeSecondaryGuardian ? (
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-base">
                        Secondary guardian
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="grid gap-3">
                      <Input
                        placeholder="Guardian name"
                        value={form.secondaryGuardian.guardianName}
                        onChange={(event) =>
                          updateSecondary("guardianName", event.target.value)
                        }
                      />
                      <div className="grid gap-3 sm:grid-cols-2">
                        <Input
                          placeholder="Email"
                          value={form.secondaryGuardian.guardianEmail}
                          onChange={(event) =>
                            updateSecondary("guardianEmail", event.target.value)
                          }
                        />
                        <Input
                          placeholder="Phone"
                          value={form.secondaryGuardian.guardianPhone}
                          onChange={(event) =>
                            updateSecondary("guardianPhone", event.target.value)
                          }
                        />
                      </div>
                      <div className="grid gap-3 sm:grid-cols-3">
                        <Input
                          placeholder="Relationship"
                          value={form.secondaryGuardian.guardianRelationship}
                          onChange={(event) =>
                            updateSecondary(
                              "guardianRelationship",
                              event.target.value,
                            )
                          }
                        />
                        <label className="flex items-center gap-2">
                          <Checkbox
                            checked={
                              form.secondaryGuardian.canMakeMedicalDecisions
                            }
                            onCheckedChange={(value) =>
                              updateSecondary(
                                "canMakeMedicalDecisions",
                                Boolean(value),
                              )
                            }
                          />
                          Medical decisions
                        </label>
                        <label className="flex items-center gap-2">
                          <Checkbox
                            checked={
                              form.secondaryGuardian.canMakeFinancialDecisions
                            }
                            onCheckedChange={(value) =>
                              updateSecondary(
                                "canMakeFinancialDecisions",
                                Boolean(value),
                              )
                            }
                          />
                          Financial decisions
                        </label>
                      </div>
                    </CardContent>
                  </Card>
                ) : null}

                <div className="flex gap-3">
                  <Button type="submit" disabled={submitting}>
                    {submitting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : null}
                    Save and start minor intake
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={resetForm}
                    disabled={submitting}
                  >
                    Cancel
                  </Button>
                </div>
              </CardContent>
            </Card>
          </form>
        ) : null}
      </section>
    </main>
  );
}
