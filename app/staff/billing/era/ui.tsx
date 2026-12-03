"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation } from "convex/react";
import { CheckCircle2, FileUp, Link2, Loader2 } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

type ClaimOption = {
  _id: Id<"claims">;
  status: string;
  payerName?: string | null;
  externalClaimId?: string | null;
  chargeIds: Id<"charges">[];
};

type EraPayment = {
  _id: Id<"eraClaimPayments">;
  payerName?: string | null;
  claimControlNumber?: string | null;
  clearinghouseClaimId?: string | null;
  matched: boolean;
  matchNote?: string | null;
  status: string;
  totalPaidCents: number;
  patientResponsibilityCents?: number | null;
  createdAt: number;
};

type EraFile = {
  _id: Id<"eraFiles">;
  payerName?: string | null;
  receivedAt: number;
  parsedOk: boolean;
  parseError?: string | null;
  totalClaimPayments?: number | null;
  totalPaidCents?: number | null;
};

function money(cents?: number | null) {
  return typeof cents === "number" ? `$${(cents / 100).toFixed(2)}` : "-";
}

function formatWhen(ms: number) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "2-digit",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(ms));
}

export function EraProcessingClient({
  clerkUserId,
  recentFiles,
  recentPayments,
  unmatched,
  claimOptions,
}: {
  clerkUserId: string;
  recentFiles: EraFile[];
  recentPayments: EraPayment[];
  unmatched: EraPayment[];
  claimOptions: ClaimOption[];
}) {
  const router = useRouter();
  const ingest835 = useMutation(api.era.ingest835);
  const manualMatch = useMutation(api.era.manualMatchClaimPayment);
  const [raw835, setRaw835] = useState("");
  const [busy, setBusy] = useState(false);
  const [matchBusy, setMatchBusy] = useState<string | null>(null);
  const [selectedClaims, setSelectedClaims] = useState<Record<string, string>>({});
  const totals = useMemo(
    () => ({
      paid: recentPayments.reduce((sum, row) => sum + row.totalPaidCents, 0),
      matched: recentPayments.filter((row) => row.matched).length,
    }),
    [recentPayments],
  );

  async function onFile(file: File | null) {
    if (!file) return;
    setRaw835(await file.text());
  }

  async function onIngest() {
    setBusy(true);
    try {
      await ingest835({ actorClerkUserId: clerkUserId, raw835 });
      setRaw835("");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function onMatch(paymentId: Id<"eraClaimPayments">) {
    const claimId = selectedClaims[String(paymentId)];
    if (!claimId) return;
    setMatchBusy(String(paymentId));
    try {
      await manualMatch({
        actorClerkUserId: clerkUserId,
        eraClaimPaymentId: paymentId,
        claimId: claimId as Id<"claims">,
      });
      router.refresh();
    } finally {
      setMatchBusy(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="grid gap-3 md:grid-cols-3">
        <Card className="p-4">
          <p className="text-sm font-medium">Recent claim payments</p>
          <p className="mt-2 text-2xl font-semibold">{recentPayments.length}</p>
        </Card>
        <Card className="p-4">
          <p className="text-sm font-medium">Matched</p>
          <p className="mt-2 text-2xl font-semibold">{totals.matched}</p>
        </Card>
        <Card className="p-4">
          <p className="text-sm font-medium">Posted paid</p>
          <p className="mt-2 text-2xl font-semibold">{money(totals.paid)}</p>
        </Card>
      </div>

      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold">Upload 835 ERA</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Upload or paste an 835. Processing parses, matches, and posts in
              one audited action.
            </p>
          </div>
          <Label className="inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm">
            <FileUp className="size-4" aria-hidden="true" />
            Choose file
            <input
              type="file"
              accept=".835,.edi,.txt"
              className="sr-only"
              onChange={(event) => void onFile(event.target.files?.[0] ?? null)}
            />
          </Label>
        </div>
        <Textarea
          value={raw835}
          onChange={(event) => setRaw835(event.target.value)}
          rows={9}
          className="mt-4 font-mono text-xs"
          placeholder="ISA*00*...~GS*HP*...~CLP*..."
        />
        <div className="mt-3 flex justify-end">
          <Button onClick={onIngest} disabled={busy || !raw835.trim()}>
            {busy ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="size-4" aria-hidden="true" />
            )}
            Parse and post
          </Button>
        </div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-[1.15fr_0.85fr]">
        <Card className="p-4">
          <p className="text-sm font-semibold">Manual match queue</p>
          <div className="mt-4 space-y-3">
            {unmatched.length === 0 ? (
              <p className="text-sm text-muted-foreground">No unmatched ERAs.</p>
            ) : (
              unmatched.map((row) => (
                <div key={String(row._id)} className="rounded-md border p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="secondary">{row.status}</Badge>
                    <Badge variant="outline">{row.payerName ?? "Unknown payer"}</Badge>
                    <span className="text-xs text-muted-foreground">
                      {formatWhen(row.createdAt)}
                    </span>
                  </div>
                  <p className="mt-2 text-sm">
                    Paid {money(row.totalPaidCents)} | Patient resp{" "}
                    {money(row.patientResponsibilityCents)}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    CLP01 {row.claimControlNumber ?? "-"} | CLP07{" "}
                    {row.clearinghouseClaimId ?? "-"}
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <Select
                      value={selectedClaims[String(row._id)] ?? ""}
                      onValueChange={(value) =>
                        setSelectedClaims((current) => ({
                          ...current,
                          [String(row._id)]: value,
                        }))
                      }
                    >
                      <SelectTrigger className="w-full sm:w-[360px]">
                        <SelectValue placeholder="Choose claim" />
                      </SelectTrigger>
                      <SelectContent>
                        {claimOptions.map((claim) => (
                          <SelectItem key={String(claim._id)} value={String(claim._id)}>
                            {claim.externalClaimId ?? String(claim._id)} |{" "}
                            {claim.payerName ?? "Unknown payer"} | {claim.status}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button
                      size="sm"
                      onClick={() => onMatch(row._id)}
                      disabled={
                        matchBusy === String(row._id) ||
                        !selectedClaims[String(row._id)]
                      }
                    >
                      <Link2 className="size-4" aria-hidden="true" />
                      Match
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>

        <Card className="p-4">
          <p className="text-sm font-semibold">Recent ERA files</p>
          <div className="mt-4 space-y-3">
            {recentFiles.length === 0 ? (
              <p className="text-sm text-muted-foreground">No ERA files imported yet.</p>
            ) : (
              recentFiles.map((file) => (
                <div key={String(file._id)} className="rounded-md border p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={file.parsedOk ? "outline" : "destructive"}>
                      {file.parsedOk ? "parsed" : "failed"}
                    </Badge>
                    <span className="text-xs text-muted-foreground">
                      {formatWhen(file.receivedAt)}
                    </span>
                  </div>
                  <p className="mt-2 text-sm font-medium">
                    {file.payerName ?? "Unknown payer"}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {file.totalClaimPayments ?? 0} claim payments |{" "}
                    {money(file.totalPaidCents)}
                  </p>
                  {file.parseError ? (
                    <p className="mt-1 text-xs text-destructive">
                      {file.parseError}
                    </p>
                  ) : null}
                </div>
              ))
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
