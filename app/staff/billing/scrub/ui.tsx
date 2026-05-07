"use client";

import { useMemo, useState } from "react";
import { useMutation } from "convex/react";
import { AlertTriangle, Bot, CheckCircle2, ShieldAlert } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Card } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";

type ChargeRow = {
  _id: Id<"charges">;
  status: string;
  cpt: string;
  icd10: string[];
  modifiers: string[];
  placeOfService?: string | null;
  dateOfServiceUtcMs: number;
  expectedReimbursementCents?: number | null;
};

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

export function BillingScrubClient({
  clerkUserId,
  initialCharges,
  initialImpact,
}: {
  clerkUserId: string;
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
  const [submitClaimId, setSubmitClaimId] = useState<Id<"claims"> | null>(null);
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

  async function onRun() {
    setBusy(true);
    setSubmitClaimId(null);
    try {
      const resp = await runScrub({
        actorClerkUserId: clerkUserId,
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
        chargeIds: selectedIds,
        payerName: payerName.trim() ? payerName.trim() : undefined,
        payerCategory: "unknown",
        mode: "batch",
        mockResult: "accept",
        overrideScrubBlockers: overrideBlockers,
        overrideReason: overrideBlockers ? overrideReason.trim() : undefined,
      });
      setSubmitClaimId(resp.claimId);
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
              {initialImpact
                ? formatMoney(initialImpact.savedRevenueCents)
                : "—"}
            </span>
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Runs: {initialImpact?.totalRuns ?? "—"} | Blockers:{" "}
            {initialImpact?.totalBlockers ?? "—"} | Warnings:{" "}
            {initialImpact?.totalWarnings ?? "—"}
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
              {busy ? "Scrubbing…" : "Run scrub"}
            </Button>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            AI findings only appear when `ANTHROPIC_BAA_CONFIRMED=true` and
            `ANTHROPIC_API_KEY` are set. Deterministic checks always run.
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
                    DOS {formatDate(c.dateOfServiceUtcMs)} • CPT {c.cpt}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    ICD-10: {c.icd10?.length ? c.icd10.join(", ") : "—"} • POS:{" "}
                    {c.placeOfService ?? "—"} • Mod:{" "}
                    {c.modifiers?.length ? c.modifiers.join(", ") : "—"}
                  </div>
                </div>
                <Badge variant="secondary">{c.status}</Badge>
                <div className="text-xs text-muted-foreground">
                  Expected:{" "}
                  {typeof c.expectedReimbursementCents === "number"
                    ? formatMoney(c.expectedReimbursementCents)
                    : "—"}
                </div>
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
                {submitBusy ? "Submitting…" : "Submit mock claim"}
              </Button>
              {result.blockerCount > 0 ? (
                <p className="text-xs text-muted-foreground">
                  Blocked unless overridden.
                </p>
              ) : null}
              {submitClaimId ? (
                <Badge variant="outline">
                  Submitted claim: {String(submitClaimId)}
                </Badge>
              ) : null}
            </div>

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
