"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation } from "convex/react";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Edit3,
  ExternalLink,
  ShieldAlert,
} from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";

type ChargeRow = {
  _id: Id<"charges">;
  status: string;
  therapistId: Id<"therapists">;
  therapistDisplayName?: string | null;
  therapistEmail?: string | null;
  cpt: string;
  icd10: string[];
  modifiers: string[];
  placeOfService?: string | null;
  dateOfServiceUtcMs: number;
  expectedReimbursementCents?: number | null;
};

type AppRole = "patient" | "therapist" | "supervisor" | "admin";

type ImpactReport = {
  windowDays: number;
  totalRuns: number;
  totalBlockers: number;
  totalWarnings: number;
  savedRevenueCents: number;
  byPayer: Record<
    string,
    {
      runs: number;
      blockers: number;
      warnings: number;
      savedRevenueCents: number;
    }
  >;
} | null;

type ScrubFinding = {
  severity: "blocker" | "warning";
  code: string;
  message: string;
  chargeId?: string;
};

function formatMoney(cents: number) {
  return `$${(cents / 100).toFixed(2)}`;
}

function formatDate(ms: number) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "2-digit",
    year: "numeric",
  }).format(new Date(ms));
}

function splitCodes(value: string) {
  return value
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

function chargeShortId(id: string) {
  return id.length > 10 ? `${id.slice(0, 6)}...${id.slice(-4)}` : id;
}

function ReviewEditDialog({
  charge,
  clerkUserId,
}: {
  charge: ChargeRow;
  clerkUserId: string;
}) {
  const router = useRouter();
  const editCharge = useMutation(api.claims.editDraftCharge);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cpt, setCpt] = useState(charge.cpt);
  const [modifiers, setModifiers] = useState(charge.modifiers.join(", "));
  const [placeOfService, setPlaceOfService] = useState(
    charge.placeOfService ?? "",
  );
  const [icd10, setIcd10] = useState(charge.icd10.join(", "));
  const [expectedDollars, setExpectedDollars] = useState(
    typeof charge.expectedReimbursementCents === "number"
      ? (charge.expectedReimbursementCents / 100).toFixed(2)
      : "",
  );

  async function onSave() {
    setBusy(true);
    try {
      const expected = expectedDollars.trim()
        ? Math.round(Number(expectedDollars) * 100)
        : undefined;
      await editCharge({
        actorClerkUserId: clerkUserId,
        chargeId: charge._id,
        cpt,
        modifiers: splitCodes(modifiers),
        placeOfService,
        icd10: splitCodes(icd10),
        expectedReimbursementCents: Number.isFinite(expected)
          ? expected
          : undefined,
      });
      setOpen(false);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          <Edit3 className="size-3.5" aria-hidden="true" />
          Human edit
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Human claim review</DialogTitle>
          <DialogDescription>
            Edit charge fields before the Billing Bot scrubs and submits.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-2">
            <Label htmlFor={`review-cpt-${charge._id}`}>CPT</Label>
            <Input
              id={`review-cpt-${charge._id}`}
              value={cpt}
              onChange={(event) => setCpt(event.target.value)}
            />
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor={`review-mod-${charge._id}`}>Modifiers</Label>
              <Input
                id={`review-mod-${charge._id}`}
                value={modifiers}
                onChange={(event) => setModifiers(event.target.value)}
                placeholder="95, GT"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor={`review-pos-${charge._id}`}>POS</Label>
              <Input
                id={`review-pos-${charge._id}`}
                value={placeOfService}
                onChange={(event) => setPlaceOfService(event.target.value)}
                placeholder="10"
              />
            </div>
          </div>
          <div className="grid gap-2">
            <Label htmlFor={`review-icd-${charge._id}`}>ICD-10</Label>
            <Input
              id={`review-icd-${charge._id}`}
              value={icd10}
              onChange={(event) => setIcd10(event.target.value)}
              placeholder="F41.1, F33.1"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor={`review-expected-${charge._id}`}>
              Expected dollars
            </Label>
            <Input
              id={`review-expected-${charge._id}`}
              value={expectedDollars}
              onChange={(event) => setExpectedDollars(event.target.value)}
              inputMode="decimal"
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button onClick={onSave} disabled={busy || !cpt.trim()}>
            {busy ? "Saving..." : "Save review edit"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function BillingScrubClient({
  clerkUserId,
  devRole,
  initialCharges,
  initialImpact,
}: {
  clerkUserId: string;
  devRole?: AppRole;
  initialCharges: ChargeRow[];
  initialImpact: ImpactReport;
}) {
  const runScrub = useMutation(api.billingBot.runScrub);
  const submitMock = useMutation(api.claims.submitApprovedChargesMock);

  const [payerName, setPayerName] = useState<string>("NY Medicaid");
  const [selected, setSelected] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(initialCharges.map((c) => [String(c._id), true])),
  );
  const [busy, setBusy] = useState(false);
  const [submitBusy, setSubmitBusy] = useState(false);
  const [submittedClaim, setSubmittedClaim] = useState<null | {
    claimId: Id<"claims">;
    status: string;
    clearinghouse: string;
    destinationLabel: string;
    payerName: string | null;
    externalClaimId: string;
    controlNumber: number;
    chargeCount: number;
    totalChargeCents: number;
    payloadHash: string;
    localValidationOk: boolean;
    mock277caStatus: string;
    productionSubmission: boolean;
    submittedAt: number;
  }>(null);
  const [overrideBlockers, setOverrideBlockers] = useState(false);
  const [overrideReason, setOverrideReason] = useState("");
  const [result, setResult] = useState<null | {
    runId: Id<"billingScrubRuns">;
    blockerCount: number;
    warningCount: number;
    savedRevenueCents: number;
    aiEnabled: boolean;
    aiModel: string | null;
    findings: ScrubFinding[];
  }>(null);

  const selectedIds = useMemo(
    () =>
      initialCharges.filter((c) => selected[String(c._id)]).map((c) => c._id),
    [initialCharges, selected],
  );
  const chargeById = useMemo(
    () => new Map(initialCharges.map((charge) => [String(charge._id), charge])),
    [initialCharges],
  );
  const providerCredentialBlockers = useMemo(() => {
    const rows =
      result?.findings.filter(
        (finding) => finding.code === "PROVIDER_NOT_CREDENTIALED",
      ) ?? [];
    const byTherapist = new Map<
      string,
      {
        therapistId: Id<"therapists">;
        displayName: string;
        chargeIds: string[];
      }
    >();

    for (const finding of rows) {
      if (!finding.chargeId) continue;
      const charge = chargeById.get(finding.chargeId);
      if (!charge) continue;
      const key = String(charge.therapistId);
      const existing = byTherapist.get(key);
      if (existing) {
        existing.chargeIds.push(String(charge._id));
      } else {
        byTherapist.set(key, {
          therapistId: charge.therapistId,
          displayName: charge.therapistDisplayName ?? "Unknown provider",
          chargeIds: [String(charge._id)],
        });
      }
    }

    return Array.from(byTherapist.values());
  }, [chargeById, result?.findings]);

  async function onRun() {
    setBusy(true);
    setSubmittedClaim(null);
    try {
      const resp = await runScrub({
        actorClerkUserId: clerkUserId,
        devRole,
        chargeIds: selectedIds,
        payerName: payerName.trim() ? payerName.trim() : undefined,
        payerCategory: "unknown",
        allowAi: true,
        overridden: overrideBlockers,
        overrideReason: overrideBlockers ? overrideReason.trim() : undefined,
      });
      setResult(resp);
    } finally {
      setBusy(false);
    }
  }

  async function onSubmit() {
    setSubmitBusy(true);
    try {
      const resp = await submitMock({
        actorClerkUserId: clerkUserId,
        devRole,
        chargeIds: selectedIds,
        payerName: payerName.trim() ? payerName.trim() : undefined,
        payerCategory: "unknown",
        mode: "batch",
        mockResult: "accept",
        overrideScrubBlockers: overrideBlockers,
        overrideReason: overrideBlockers ? overrideReason.trim() : undefined,
      });
      setSubmittedClaim(resp);
    } finally {
      setSubmitBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-3">
        <Card className="p-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Bot className="size-4 text-primary" aria-hidden="true" />
            7-day scrub impact
          </div>
          <p className="mt-2 text-sm text-muted-foreground">
            Saved revenue (heuristic):{" "}
            <span className="font-semibold text-foreground">
              {initialImpact ? formatMoney(initialImpact.savedRevenueCents) : "-"}
            </span>
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Runs: {initialImpact?.totalRuns ?? "-"} | Blockers:{" "}
            {initialImpact?.totalBlockers ?? "-"} | Warnings:{" "}
            {initialImpact?.totalWarnings ?? "-"}
          </p>
        </Card>

        <Card className="p-3 md:col-span-2">
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[220px] flex-1">
              <label className="text-xs font-medium text-muted-foreground">
                Payer name
              </label>
              <Input
                value={payerName}
                onChange={(e) => setPayerName(e.target.value)}
                placeholder="e.g. NY Medicaid"
              />
            </div>
            <Button onClick={onRun} disabled={busy || selectedIds.length === 0}>
              {busy ? "Scrubbing..." : "Run scrub"}
            </Button>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Human review edits are saved first. Autopilot always runs the
            deterministic scrubber before it submits. AI findings only appear
            when `ANTHROPIC_BAA_CONFIRMED=true` and `ANTHROPIC_API_KEY` are set.
          </p>
        </Card>
      </div>

      <Separator />

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="text-sm font-semibold">Approved charges</div>
          <Badge variant="outline">{selectedIds.length} selected</Badge>
        </div>

        <div className="grid gap-2">
          {initialCharges.length === 0 ? (
            <div className="text-sm text-muted-foreground">
              No approved charges yet.
            </div>
          ) : (
            initialCharges.map((c) => (
              <div
                key={String(c._id)}
                className="flex flex-wrap items-center gap-3 rounded-md border p-3 text-sm"
              >
                <Checkbox
                  checked={Boolean(selected[String(c._id)])}
                  onCheckedChange={(next) =>
                    setSelected((prev) => ({
                      ...prev,
                      [String(c._id)]: Boolean(next),
                    }))
                  }
                  aria-label="Select charge"
                />
                <div className="min-w-[180px] flex-1">
                  <div className="font-medium">
                    DOS {formatDate(c.dateOfServiceUtcMs)} - CPT {c.cpt}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Provider: {c.therapistDisplayName ?? "Unknown provider"} |
                    ICD-10: {c.icd10?.length ? c.icd10.join(", ") : "-"} |
                    POS: {c.placeOfService ?? "-"} | Mod:{" "}
                    {c.modifiers?.length ? c.modifiers.join(", ") : "-"}
                  </div>
                </div>
                <Badge variant="secondary">{c.status}</Badge>
                <div className="text-xs text-muted-foreground">
                  Expected:{" "}
                  {typeof c.expectedReimbursementCents === "number"
                    ? formatMoney(c.expectedReimbursementCents)
                    : "-"}
                </div>
                <ReviewEditDialog charge={c} clerkUserId={clerkUserId} />
              </div>
            ))
          )}
        </div>
      </div>

      {result ? (
        <>
          <Separator />
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              {result.blockerCount > 0 ? (
                <Badge variant="destructive">
                  <AlertTriangle
                    className="mr-1 inline-block size-3"
                    aria-hidden="true"
                  />
                  {result.blockerCount} blockers
                </Badge>
              ) : (
                <Badge variant="outline">
                  <CheckCircle2
                    className="mr-1 inline-block size-3 text-emerald-600"
                    aria-hidden="true"
                  />
                  No blockers
                </Badge>
              )}
              {result.warningCount > 0 ? (
                <Badge variant="secondary">
                  <ShieldAlert
                    className="mr-1 inline-block size-3"
                    aria-hidden="true"
                  />
                  {result.warningCount} warnings
                </Badge>
              ) : null}
              <Badge variant="outline">
                Saved revenue: {formatMoney(result.savedRevenueCents)}
              </Badge>
              <Badge variant="outline">
                {result.aiEnabled
                  ? `AI: ${result.aiModel ?? "enabled"}`
                  : "AI: off"}
              </Badge>
            </div>

            {providerCredentialBlockers.length > 0 ? (
              <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-amber-950">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-sm font-semibold">
                      <ShieldAlert className="size-4" aria-hidden="true" />
                      Provider credentialing required before submission
                    </div>
                    <p className="max-w-3xl text-sm">
                      The scrubber blocked these charges because the selected
                      provider does not have an approved payer credential record
                      for <span className="font-semibold">{payerName}</span>.
                      This is a billing safety stop, not a CSS failure.
                    </p>
                  </div>
                  <Button asChild size="sm" variant="outline">
                    <Link href="/staff/credentialing">
                      Credentialing
                      <ExternalLink className="size-3.5" aria-hidden="true" />
                    </Link>
                  </Button>
                </div>
                <div className="mt-3 grid gap-2 md:grid-cols-2">
                  {providerCredentialBlockers.map((provider) => (
                    <div
                      key={String(provider.therapistId)}
                      className="rounded-md border border-amber-200 bg-white/70 p-3 text-sm"
                    >
                      <div className="font-medium">{provider.displayName}</div>
                      <div className="mt-1 text-xs">
                        {provider.chargeIds.length} blocked charge
                        {provider.chargeIds.length === 1 ? "" : "s"}:{" "}
                        {provider.chargeIds.map(chargeShortId).join(", ")}
                      </div>
                      <Button
                        asChild
                        className="mt-2"
                        size="sm"
                        variant="outline"
                      >
                        <Link
                          href={`/staff/credentialing/providers/${provider.therapistId}`}
                        >
                          Open provider credentialing
                        </Link>
                      </Button>
                    </div>
                  ))}
                </div>
                <p className="mt-3 text-xs">
                  To clear this safely, add or approve the provider-payer
                  credential record, choose the correct payer for the selected
                  charges, or use an override only with documented payer or
                  internal policy confirmation.
                </p>
              </div>
            ) : null}

            <div className="space-y-2">
              {result.findings.length === 0 ? (
                <div className="text-sm text-muted-foreground">
                  No findings.
                </div>
              ) : (
                result.findings.map((f, idx) => (
                  <div
                    key={`${f.code}-${idx}`}
                    className="rounded-md border p-3"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        variant={
                          f.severity === "blocker" ? "destructive" : "secondary"
                        }
                      >
                        {f.severity}
                      </Badge>
                      <Badge variant="outline">{f.code}</Badge>
                      {f.chargeId ? (
                        <span className="text-xs text-muted-foreground">
                          Charge {f.chargeId}
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-2 text-sm">{f.message}</p>
                  </div>
                ))
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                onClick={onSubmit}
                disabled={
                  submitBusy ||
                  selectedIds.length === 0 ||
                  (result.blockerCount > 0 &&
                    (!overrideBlockers || overrideReason.trim().length < 8))
                }
              >
                {submitBusy ? "Autopilot running..." : "Autopilot scrub + submit"}
              </Button>
              {result.blockerCount > 0 ? (
                <p className="text-xs text-muted-foreground">
                  Blocked unless overridden.
                </p>
              ) : null}
            </div>

            {submittedClaim ? (
              <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-emerald-950">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold">
                      Claim submitted to mock clearinghouse
                    </div>
                    <p className="mt-1 text-sm">
                      Destination:{" "}
                      <span className="font-medium">
                        {submittedClaim.destinationLabel}
                      </span>{" "}
                      ({submittedClaim.clearinghouse}). No external payer or
                      production clearinghouse was called.
                    </p>
                  </div>
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/staff/billing/claims/${submittedClaim.claimId}`}>
                      Open claim
                      <ExternalLink className="size-3.5" aria-hidden="true" />
                    </Link>
                  </Button>
                </div>
                <div className="mt-3 grid gap-2 text-sm md:grid-cols-2">
                  <div>
                    <span className="text-xs text-muted-foreground">
                      Claim ID
                    </span>
                    <div className="break-all font-mono text-xs">
                      {String(submittedClaim.claimId)}
                    </div>
                  </div>
                  <div>
                    <span className="text-xs text-muted-foreground">
                      External claim ID
                    </span>
                    <div className="font-mono text-xs">
                      {submittedClaim.externalClaimId}
                    </div>
                  </div>
                  <div>
                    <span className="text-xs text-muted-foreground">
                      Claim status
                    </span>
                    <div className="font-medium">
                      {submittedClaim.status.replaceAll("_", " ")}
                    </div>
                  </div>
                  <div>
                    <span className="text-xs text-muted-foreground">
                      277CA status
                    </span>
                    <div className="font-medium">
                      {submittedClaim.mock277caStatus}
                    </div>
                  </div>
                  <div>
                    <span className="text-xs text-muted-foreground">Payer</span>
                    <div>{submittedClaim.payerName ?? "Not specified"}</div>
                  </div>
                  <div>
                    <span className="text-xs text-muted-foreground">
                      Charges / amount
                    </span>
                    <div>
                      {submittedClaim.chargeCount} charges -{" "}
                      {formatMoney(submittedClaim.totalChargeCents)}
                    </div>
                  </div>
                  <div>
                    <span className="text-xs text-muted-foreground">
                      Control number
                    </span>
                    <div className="font-mono text-xs">
                      {submittedClaim.controlNumber}
                    </div>
                  </div>
                  <div>
                    <span className="text-xs text-muted-foreground">
                      Local 837P validation
                    </span>
                    <div>
                      {submittedClaim.localValidationOk ? "Passed" : "Failed"}
                    </div>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button asChild size="sm" variant="outline">
                    <Link href="/staff/billing/claims">Claims queue</Link>
                  </Button>
                  <Button asChild size="sm" variant="outline">
                    <Link href="/staff/billing/replay-lab">Replay Lab</Link>
                  </Button>
                </div>
              </div>
            ) : null}

            {result.blockerCount > 0 ? (
              <div className="rounded-md border bg-muted/40 p-3">
                <div className="flex items-start gap-3">
                  <Checkbox
                    checked={overrideBlockers}
                    onCheckedChange={(next) =>
                      setOverrideBlockers(Boolean(next))
                    }
                    aria-label="Override blockers"
                  />
                  <div className="flex-1 space-y-2">
                    <div className="text-sm font-medium">Override blockers</div>
                    <Textarea
                      value={overrideReason}
                      onChange={(e) => setOverrideReason(e.target.value)}
                      placeholder="Required. Example: Payer confirmed modifier not needed for this plan as of 2026-05-07."
                      className="min-h-[80px]"
                    />
                    <p className="text-xs text-muted-foreground">
                      Overrides are logged. Use only when you have payer
                      confirmation or internal policy guidance.
                    </p>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}
