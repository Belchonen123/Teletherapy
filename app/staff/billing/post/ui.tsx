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
  chargeIds: Id<"charges">[];
};

type PostingBatch = {
  _id: Id<"paymentPostingBatches">;
  batchNumber: string;
  status: "open" | "balanced" | "closed";
  totalReceivedCents: number;
  postedTotalCents: number;
  differenceCents: number;
};

function centsFromDollars(value: string) {
  if (!value.trim()) return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return undefined;
  return Math.max(0, Math.round(parsed * 100));
}

function money(cents?: number | null) {
  return typeof cents === "number" ? `$${(cents / 100).toFixed(2)}` : "-";
}

export function ManualPaymentPostClient({
  clerkUserId,
  claims,
  batches,
}: {
  clerkUserId: string;
  claims: ClaimOption[];
  batches: PostingBatch[];
}) {
  const router = useRouter();
  const postManualPayment = useMutation(api.claims.postManualPayment);
  const [claimId, setClaimId] = useState("");
  const [chargeId, setChargeId] = useState("");
  const [batchId, setBatchId] = useState("");
  const [paid, setPaid] = useState("");
  const [contractual, setContractual] = useState("");
  const [patientResp, setPatientResp] = useState("");
  const [writeOff, setWriteOff] = useState("");
  const [denialCodes, setDenialCodes] = useState("");
  const [denialReason, setDenialReason] = useState("");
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
    if (!claimId || !chargeId) return;
    setBusy(true);
    try {
      await postManualPayment({
        actorClerkUserId: clerkUserId,
        batchId: batchId ? (batchId as Id<"paymentPostingBatches">) : undefined,
        claimId: claimId as Id<"claims">,
        chargeId: chargeId as Id<"charges">,
        paidCents: centsFromDollars(paid) ?? 0,
        contractualAdjustmentCents: centsFromDollars(contractual),
        patientResponsibilityCents: centsFromDollars(patientResp),
        writeOffCents: centsFromDollars(writeOff),
        denialCodesJson: denialCodes.trim() || undefined,
        denialReasonText: denialReason.trim() || undefined,
        note: note.trim() || undefined,
      });
      setPaid("");
      setContractual("");
      setPatientResp("");
      setWriteOff("");
      setDenialCodes("");
      setDenialReason("");
      setNote("");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[0.9fr_1.1fr]">
      <Card className="p-4">
        <p className="text-sm font-semibold">Claim and charge</p>
        <div className="mt-4 grid gap-3">
          <div className="grid gap-2">
            <Label>Batch</Label>
            <Select value={batchId} onValueChange={setBatchId}>
              <SelectTrigger>
                <SelectValue placeholder="Optional cash batch" />
              </SelectTrigger>
              <SelectContent>
                {batches.map((batch) => (
                  <SelectItem key={String(batch._id)} value={String(batch._id)}>
                    {batch.batchNumber} | Remaining {money(batch.differenceCents)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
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
                CPT {selectedCharge.cpt} | ICD-10{" "}
                {selectedCharge.icd10.join(", ") || "-"} | Expected{" "}
                {money(selectedCharge.expectedReimbursementCents)}
              </p>
            </div>
          ) : null}
        </div>
      </Card>

      <Card className="p-4">
        <p className="text-sm font-semibold">Post payment</p>
        <div className="mt-4 grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="paid">Paid amount</Label>
              <Input id="paid" inputMode="decimal" value={paid} onChange={(e) => setPaid(e.target.value)} placeholder="92.50" />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="contractual">Contractual adjustment</Label>
              <Input id="contractual" inputMode="decimal" value={contractual} onChange={(e) => setContractual(e.target.value)} placeholder="12.00" />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="patientResp">Patient responsibility</Label>
              <Input id="patientResp" inputMode="decimal" value={patientResp} onChange={(e) => setPatientResp(e.target.value)} placeholder="20.00" />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="writeOff">Write-off</Label>
              <Input id="writeOff" inputMode="decimal" value={writeOff} onChange={(e) => setWriteOff(e.target.value)} placeholder="5.00" />
            </div>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="denialCodes">Denial CARC/RARC JSON</Label>
            <Textarea
              id="denialCodes"
              value={denialCodes}
              onChange={(event) => setDenialCodes(event.target.value)}
              rows={3}
              placeholder='[{"system":"CARC","code":"197","description":"Authorization absent"}]'
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="denialReason">Denial reason</Label>
            <Input id="denialReason" value={denialReason} onChange={(e) => setDenialReason(e.target.value)} placeholder="Denied by payer" />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="note">Posting note</Label>
            <Textarea id="note" value={note} onChange={(e) => setNote(e.target.value)} rows={3} />
          </div>
          <div className="flex justify-end">
            <Button onClick={submit} disabled={busy || !claimId || !chargeId}>
              {busy ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="size-4" aria-hidden="true" />
              )}
              Post payment
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
