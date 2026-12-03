"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery } from "convex/react";
import { CheckCircle2, Loader2 } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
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
};

type AdjustmentReason =
  | "contractual"
  | "bad_debt"
  | "small_balance"
  | "provider_error"
  | "payer_error"
  | "timely_filing_lost";

function centsFromDollars(value: string) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.round(parsed * 100));
}

function money(cents?: number | null) {
  return typeof cents === "number" ? `$${(cents / 100).toFixed(2)}` : "-";
}

export function AdjustmentClient({
  clerkUserId,
  claims,
}: {
  clerkUserId: string;
  claims: ClaimOption[];
}) {
  const router = useRouter();
  const adjustCharge = useMutation(api.claims.adjustCharge);
  const [claimId, setClaimId] = useState("");
  const [chargeId, setChargeId] = useState("");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState<AdjustmentReason>("contractual");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const detail = useQuery(
    api.claims.getClaimDetailForStaff,
    claimId
      ? {
          actorClerkUserId: clerkUserId,
          claimId: claimId as Id<"claims">,
        }
      : "skip",
  );
  const charges = detail?.charges ?? [];
  const selectedCharge = useMemo(
    () => charges.find((charge) => String(charge._id) === chargeId),
    [charges, chargeId],
  );

  async function submit() {
    if (!chargeId) return;
    setBusy(true);
    try {
      await adjustCharge({
        actorClerkUserId: clerkUserId,
        chargeId: chargeId as Id<"charges">,
        adjustmentCents: centsFromDollars(amount),
        reason,
        note: note.trim() || undefined,
      });
      setAmount("");
      setNote("");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[0.9fr_1.1fr]">
      <Card className="p-4">
        <p className="text-sm font-semibold">Charge</p>
        <div className="mt-4 grid gap-3">
          <div className="grid gap-2">
            <Label>Claim</Label>
            <Select
              value={claimId}
              onValueChange={(value) => {
                setClaimId(value);
                setChargeId("");
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder="Choose claim" />
              </SelectTrigger>
              <SelectContent>
                {claims.map((claim) => (
                  <SelectItem key={String(claim._id)} value={String(claim._id)}>
                    {claim.externalClaimId ?? String(claim._id)} |{" "}
                    {claim.payerName ?? "Unknown payer"} | {claim.status}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label>Charge</Label>
            <Select value={chargeId} onValueChange={setChargeId} disabled={!charges.length}>
              <SelectTrigger>
                <SelectValue placeholder="Choose charge" />
              </SelectTrigger>
              <SelectContent>
                {charges.map((charge) => (
                  <SelectItem key={String(charge._id)} value={String(charge._id)}>
                    {charge.cpt} | {charge.patientDisplayName} |{" "}
                    {money(charge.expectedReimbursementCents)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {selectedCharge ? (
            <div className="rounded-md border p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="secondary">{selectedCharge.status}</Badge>
                <span>{selectedCharge.patientDisplayName}</span>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Expected {money(selectedCharge.expectedReimbursementCents)} |
                Current write-off {money(selectedCharge.patientWriteOffCents)}
              </p>
            </div>
          ) : null}
        </div>
      </Card>

      <Card className="p-4">
        <p className="text-sm font-semibold">Adjustment</p>
        <div className="mt-4 grid gap-3">
          <div className="grid gap-2">
            <Label htmlFor="amount">Adjustment amount</Label>
            <Input
              id="amount"
              inputMode="decimal"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder="12.00"
            />
          </div>
          <div className="grid gap-2">
            <Label>Reason</Label>
            <Select
              value={reason}
              onValueChange={(value) => setReason(value as AdjustmentReason)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="contractual">Contractual</SelectItem>
                <SelectItem value="bad_debt">Bad debt</SelectItem>
                <SelectItem value="small_balance">Small balance</SelectItem>
                <SelectItem value="provider_error">Provider error</SelectItem>
                <SelectItem value="payer_error">Payer error</SelectItem>
                <SelectItem value="timely_filing_lost">Timely filing lost</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="note">Note</Label>
            <Textarea
              id="note"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={4}
            />
          </div>
          <div className="flex justify-end">
            <Button onClick={submit} disabled={busy || !chargeId || !amount}>
              {busy ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="size-4" aria-hidden="true" />
              )}
              Post adjustment
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
