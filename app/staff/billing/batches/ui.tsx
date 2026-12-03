"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation } from "convex/react";
import { CheckCircle2, Loader2, Lock } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

type Batch = {
  _id: Id<"paymentPostingBatches">;
  batchNumber: string;
  postedDateIso: string;
  status: "open" | "balanced" | "closed";
  totalReceivedCents: number;
  postedTotalCents: number;
  differenceCents: number;
  note?: string | null;
};

function centsFromDollars(value: string) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.round(parsed * 100));
}

function money(cents: number) {
  return `$${(cents / 100).toFixed(2)}`;
}

export function PostingBatchesClient({
  clerkUserId,
  batches,
}: {
  clerkUserId: string;
  batches: Batch[];
}) {
  const router = useRouter();
  const createBatch = useMutation(api.claims.createPostingBatch);
  const closeBatch = useMutation(api.claims.closePostingBatch);
  const [dateIso, setDateIso] = useState(new Date().toISOString().slice(0, 10));
  const [total, setTotal] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [closing, setClosing] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    try {
      await createBatch({
        actorClerkUserId: clerkUserId,
        postedDateIso: dateIso,
        totalReceivedCents: centsFromDollars(total),
        note: note.trim() || undefined,
      });
      setTotal("");
      setNote("");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function close(batchId: Id<"paymentPostingBatches">) {
    setClosing(String(batchId));
    try {
      await closeBatch({ actorClerkUserId: clerkUserId, batchId });
      router.refresh();
    } finally {
      setClosing(null);
    }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[0.8fr_1.2fr]">
      <Card className="p-4">
        <p className="text-sm font-semibold">Create batch</p>
        <div className="mt-4 grid gap-3">
          <div className="grid gap-2">
            <Label htmlFor="postedDate">Posting date</Label>
            <Input
              id="postedDate"
              type="date"
              value={dateIso}
              onChange={(event) => setDateIso(event.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="total">Total received</Label>
            <Input
              id="total"
              inputMode="decimal"
              value={total}
              onChange={(event) => setTotal(event.target.value)}
              placeholder="500.00"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="note">Note</Label>
            <Textarea
              id="note"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={3}
            />
          </div>
          <Button onClick={submit} disabled={busy || !total}>
            {busy ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="size-4" aria-hidden="true" />
            )}
            Create batch
          </Button>
        </div>
      </Card>

      <Card className="p-4">
        <p className="text-sm font-semibold">Posting batches</p>
        <div className="mt-4 space-y-3">
          {batches.length === 0 ? (
            <p className="text-sm text-muted-foreground">No batches yet.</p>
          ) : (
            batches.map((batch) => (
              <div key={String(batch._id)} className="rounded-md border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={batch.status === "closed" ? "outline" : "secondary"}>
                      {batch.status}
                    </Badge>
                    <span className="text-sm font-medium">{batch.batchNumber}</span>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={batch.differenceCents !== 0 || batch.status === "closed" || closing === String(batch._id)}
                    onClick={() => close(batch._id)}
                  >
                    <Lock className="size-4" aria-hidden="true" />
                    Close
                  </Button>
                </div>
                <div className="mt-3 grid gap-2 text-sm sm:grid-cols-4">
                  <span>Date: {batch.postedDateIso}</span>
                  <span>Received: {money(batch.totalReceivedCents)}</span>
                  <span>Posted: {money(batch.postedTotalCents)}</span>
                  <span>Diff: {money(batch.differenceCents)}</span>
                </div>
                {batch.note ? (
                  <p className="mt-2 text-xs text-muted-foreground">{batch.note}</p>
                ) : null}
              </div>
            ))
          )}
        </div>
      </Card>
    </div>
  );
}
