"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation } from "convex/react";
import { CheckCircle2, Loader2 } from "lucide-react";

import { api } from "@/convex/_generated/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Statement = {
  _id: string;
  patientDisplayName: string;
  status: string;
  totalDueCents: number;
  dueDateIso?: string | null;
  createdAt: number;
};

function money(cents: number) {
  return `$${(cents / 100).toFixed(2)}`;
}

function formatWhen(ms: number) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "2-digit",
    year: "numeric",
  }).format(new Date(ms));
}

export function StatementsClient({
  clerkUserId,
  statements,
}: {
  clerkUserId: string;
  statements: Statement[];
}) {
  const router = useRouter();
  const generate = useMutation(api.claims.generatePatientStatements);
  const [minBalance, setMinBalance] = useState("1.00");
  const [dueDays, setDueDays] = useState("21");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    try {
      const parsedMin = Math.round(Number(minBalance || "0") * 100);
      const parsedDueDays = Math.round(Number(dueDays || "21"));
      const response = await generate({
        actorClerkUserId: clerkUserId,
        minBalanceCents: Number.isFinite(parsedMin) ? parsedMin : 100,
        dueDays: Number.isFinite(parsedDueDays) ? parsedDueDays : 21,
        limitPatients: 100,
      });
      setResult(
        `Created ${response.created.length}; skipped ${response.skipped.length}; scanned ${response.scannedPatients}.`,
      );
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[0.85fr_1.15fr]">
      <Card className="p-4">
        <p className="text-sm font-semibold">Generate statements</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Creates open statements for patient balances that have not been
          statemented in the last 30 days.
        </p>
        <div className="mt-4 grid gap-3">
          <div className="grid gap-2">
            <Label htmlFor="minBalance">Minimum balance</Label>
            <Input
              id="minBalance"
              inputMode="decimal"
              value={minBalance}
              onChange={(event) => setMinBalance(event.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="dueDays">Due in days</Label>
            <Input
              id="dueDays"
              inputMode="numeric"
              value={dueDays}
              onChange={(event) => setDueDays(event.target.value)}
            />
          </div>
          <Button onClick={run} disabled={busy}>
            {busy ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="size-4" aria-hidden="true" />
            )}
            Generate
          </Button>
          {result ? <p className="text-sm text-muted-foreground">{result}</p> : null}
        </div>
      </Card>

      <Card className="p-4">
        <p className="text-sm font-semibold">Recent open statements</p>
        <div className="mt-4 space-y-3">
          {statements.length === 0 ? (
            <p className="text-sm text-muted-foreground">No open statements.</p>
          ) : (
            statements.map((statement) => (
              <div key={statement._id} className="rounded-md border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="secondary">{statement.status}</Badge>
                    <span className="text-sm font-medium">
                      {statement.patientDisplayName}
                    </span>
                  </div>
                  <span className="text-sm font-semibold">
                    {money(statement.totalDueCents)}
                  </span>
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  Created {formatWhen(statement.createdAt)} | Due{" "}
                  {statement.dueDateIso ?? "-"}
                </p>
              </div>
            ))
          )}
        </div>
      </Card>
    </div>
  );
}
