"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useAction, useMutation } from "convex/react";
import { FileText, RotateCcw, SendHorizontal } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

type PayerStatus =
  | "accepted_by_payer"
  | "rejected_by_payer"
  | "paid"
  | "denied";
type DenialCategory =
  | "eligibility"
  | "auth"
  | "coding"
  | "documentation"
  | "medical_necessity"
  | "timely_filing"
  | "other";

export function ClaimActions({
  clerkUserId,
  claimId,
  canResubmit,
  canStartAppeal,
}: {
  clerkUserId: string;
  claimId: Id<"claims">;
  canResubmit: boolean;
  canStartAppeal: boolean;
}) {
  const router = useRouter();
  const setPayerResponse = useMutation(api.claims.setClaimPayerResponse);
  const resubmitClaim = useMutation(api.claims.resubmitClaim);
  const upsertAppeal = useMutation(api.appeals.upsertForDeniedClaim);
  const generateAppealDraft = useAction(api.appeals.generateAppealDraft);
  const [responseOpen, setResponseOpen] = useState(false);
  const [resubmitOpen, setResubmitOpen] = useState(false);
  const [status, setStatus] = useState<PayerStatus>("accepted_by_payer");
  const [reasonText, setReasonText] = useState("");
  const [denialCategory, setDenialCategory] =
    useState<DenialCategory>("other");
  const [busy, setBusy] = useState(false);

  async function saveResponse() {
    setBusy(true);
    try {
      await setPayerResponse({
        actorClerkUserId: clerkUserId,
        claimId,
        status,
        reasonText: reasonText.trim() || undefined,
        denialCategory: status === "denied" ? denialCategory : undefined,
      });
      setResponseOpen(false);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function submitReplacement() {
    setBusy(true);
    try {
      await resubmitClaim({
        actorClerkUserId: clerkUserId,
        claimId,
        reason: reasonText.trim() || undefined,
      });
      setResubmitOpen(false);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function startAppeal() {
    setBusy(true);
    try {
      const result = await upsertAppeal({
        actorClerkUserId: clerkUserId,
        claimId,
      });
      await generateAppealDraft({
        actorClerkUserId: clerkUserId,
        appealId: result.appealId,
      });
      router.push(`/staff/billing/denials/${claimId}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {canStartAppeal ? (
        <Button type="button" variant="secondary" onClick={startAppeal} disabled={busy}>
          <FileText className="size-4" aria-hidden="true" />
          {busy ? "Starting..." : "Start appeal"}
        </Button>
      ) : null}

      <Dialog open={responseOpen} onOpenChange={setResponseOpen}>
        <DialogTrigger asChild>
          <Button>
            <SendHorizontal className="size-4" aria-hidden="true" />
            Payer response
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Manual payer response</DialogTitle>
            <DialogDescription>
              Record a payer-side status when no ERA is available.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid gap-2">
              <Label>Status</Label>
              <Select
                value={status}
                onValueChange={(value) => setStatus(value as PayerStatus)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="accepted_by_payer">Accepted by payer</SelectItem>
                  <SelectItem value="rejected_by_payer">Rejected by payer</SelectItem>
                  <SelectItem value="paid">Paid</SelectItem>
                  <SelectItem value="denied">Denied</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {status === "denied" ? (
              <div className="grid gap-2">
                <Label>Denial category</Label>
                <Select
                  value={denialCategory}
                  onValueChange={(value) =>
                    setDenialCategory(value as DenialCategory)
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="eligibility">Eligibility</SelectItem>
                    <SelectItem value="auth">Authorization</SelectItem>
                    <SelectItem value="coding">Coding</SelectItem>
                    <SelectItem value="documentation">Documentation</SelectItem>
                    <SelectItem value="medical_necessity">Medical necessity</SelectItem>
                    <SelectItem value="timely_filing">Timely filing</SelectItem>
                    <SelectItem value="other">Other</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            ) : null}
            <div className="grid gap-2">
              <Label htmlFor="payer-response-reason">Reason or notes</Label>
              <Textarea
                id="payer-response-reason"
                value={reasonText}
                onChange={(event) => setReasonText(event.target.value)}
                rows={4}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setResponseOpen(false)}>
              Cancel
            </Button>
            <Button onClick={saveResponse} disabled={busy}>
              Save response
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={resubmitOpen} onOpenChange={setResubmitOpen}>
        <DialogTrigger asChild>
          <Button variant="outline" disabled={!canResubmit}>
            <RotateCcw className="size-4" aria-hidden="true" />
            Resubmit
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Submit corrected claim</DialogTitle>
            <DialogDescription>
              Voids the current claim and creates a replacement 837P with
              frequency code 7 and REF F8.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="resubmit-reason">Correction reason</Label>
            <Textarea
              id="resubmit-reason"
              value={reasonText}
              onChange={(event) => setReasonText(event.target.value)}
              rows={4}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setResubmitOpen(false)}>
              Cancel
            </Button>
            <Button onClick={submitReplacement} disabled={busy}>
              Create replacement
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
