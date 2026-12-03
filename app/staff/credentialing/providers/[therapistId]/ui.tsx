"use client";

import { useMemo, useState } from "react";
import { useMutation } from "convex/react";
import { CheckCircle2, FileText, PlusCircle } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type Deadline = {
  _id: Id<"providerCredentialingDeadlines">;
  kind: string;
  title: string;
  dueAt: number;
  status: string;
  payerName?: string | null;
  stateCode?: string | null;
};

type PayerCredential = {
  _id: Id<"providerPayerCredentials">;
  payerName: string;
  status: string;
  stateCode?: string | null;
  effectiveAt?: number | null;
  expiresAt?: number | null;
};

const PAYER_STATUSES = [
  {
    value: "not_started",
    label: "Not started",
    description: "No payer application has been submitted yet.",
  },
  {
    value: "submitted",
    label: "Submitted",
    description: "Application was sent to the payer and is waiting for review.",
  },
  {
    value: "in_review",
    label: "In review",
    description: "Payer is reviewing the credentialing application.",
  },
  {
    value: "awaiting_documentation",
    label: "Awaiting documentation",
    description: "Payer requested missing or corrected documents.",
  },
  {
    value: "approved",
    label: "Approved",
    description: "Provider is approved for this payer. Billing Bot can clear this credential check.",
  },
  {
    value: "denied",
    label: "Denied",
    description: "Payer denied the credentialing application.",
  },
  {
    value: "expired",
    label: "Expired",
    description: "Credentialing approval expired and must be renewed.",
  },
] as const;

type PayerStatus = (typeof PAYER_STATUSES)[number]["value"];

function formatStatusLabel(status: string) {
  return (
    PAYER_STATUSES.find((item) => item.value === status)?.label ??
    status.replaceAll("_", " ")
  );
}

function fmtDate(ms: number) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "2-digit",
    year: "numeric",
  }).format(new Date(ms));
}

export function ProviderCredentialingClient({
  clerkUserId,
  therapistId,
  initialDeadlines,
  initialPayerCredentials,
}: {
  clerkUserId: string;
  therapistId: Id<"therapists">;
  initialDeadlines: Deadline[];
  initialPayerCredentials: PayerCredential[];
}) {
  const upsertDeadline = useMutation(api.credentialing.upsertDeadline);
  const completeDeadline = useMutation(api.credentialing.completeDeadline);
  const createPacket = useMutation(api.credentialing.createPacketRequest);
  const upsertPayerCredential = useMutation(
    api.credentialing.upsertPayerCredential,
  );

  const [deadlines, setDeadlines] = useState<Deadline[]>(initialDeadlines);
  const [payerCredentials, setPayerCredentials] = useState<PayerCredential[]>(
    initialPayerCredentials,
  );
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<
    | "license_expiration"
    | "caqh_attestation"
    | "malpractice_renewal"
    | "medicaid_revalidation"
    | "panel_recredentialing"
    | "custom"
  >("license_expiration");
  const [dueIso, setDueIso] = useState("");
  const [payerName, setPayerName] = useState("");
  const [stateCode, setStateCode] = useState("");
  const [packetToken, setPacketToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [payerDraftName, setPayerDraftName] = useState("");
  const [payerDraftStatus, setPayerDraftStatus] =
    useState<PayerStatus>("not_started");
  const [payerDraftState, setPayerDraftState] = useState("");
  const currentPayerStatus = PAYER_STATUSES.find(
    (status) => status.value === payerDraftStatus,
  );

  const allowedKinds = useMemo(
    () =>
      new Set([
        "license_expiration",
        "caqh_attestation",
        "malpractice_renewal",
        "medicaid_revalidation",
        "panel_recredentialing",
        "custom",
      ]),
    [],
  );

  function onKindChange(next: string) {
    if (allowedKinds.has(next)) {
      setKind(next as typeof kind);
    }
  }

  const dueAt = useMemo(() => {
    const iso = dueIso.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
    const ms = Date.parse(`${iso}T00:00:00Z`);
    return Number.isFinite(ms) ? ms : null;
  }, [dueIso]);

  async function add() {
    if (!title.trim() || !dueAt) return;
    setBusy(true);
    try {
      const resp = await upsertDeadline({
        actorClerkUserId: clerkUserId,
        therapistId,
        kind,
        title: title.trim(),
        dueAt,
        payerName: payerName.trim() || undefined,
        stateCode: stateCode.trim() || undefined,
      });
      setDeadlines((prev) => [
        {
          _id: resp.deadlineId,
          kind,
          title: title.trim(),
          dueAt,
          status: "open",
          payerName: payerName.trim() || null,
          stateCode: stateCode.trim() || null,
        },
        ...prev,
      ]);
      setTitle("");
      setDueIso("");
      setPayerName("");
      setStateCode("");
    } finally {
      setBusy(false);
    }
  }

  async function complete(id: Id<"providerCredentialingDeadlines">) {
    setBusy(true);
    try {
      await completeDeadline({ actorClerkUserId: clerkUserId, deadlineId: id });
      setDeadlines((prev) => prev.filter((d) => d._id !== id));
    } finally {
      setBusy(false);
    }
  }

  async function generatePacket() {
    setBusy(true);
    try {
      const resp = await createPacket({
        actorClerkUserId: clerkUserId,
        therapistId,
      });
      setPacketToken(resp.token);
    } finally {
      setBusy(false);
    }
  }

  async function savePayerCredential() {
    const payerName = payerDraftName.trim();
    if (!payerName) return;
    setBusy(true);
    try {
      const resp = await upsertPayerCredential({
        actorClerkUserId: clerkUserId,
        therapistId,
        payerName,
        status: payerDraftStatus,
        stateCode: payerDraftState.trim() || undefined,
      });
      setPayerCredentials((prev) => {
        const existing = prev.find(
          (p) => p.payerName.toLowerCase() === payerName.toLowerCase(),
        );
        if (existing) {
          return prev
            .map((p) =>
              p._id === existing._id
                ? {
                    ...p,
                    payerName,
                    status: payerDraftStatus,
                    stateCode: payerDraftState.trim() || null,
                  }
                : p,
            )
            .sort((a, b) => a.payerName.localeCompare(b.payerName));
        }
        return prev
          .concat([
            {
              _id: resp.credentialId,
              payerName,
              status: payerDraftStatus,
              stateCode: payerDraftState.trim() || null,
            },
          ])
          .sort((a, b) => a.payerName.localeCompare(b.payerName));
      });
      setPayerDraftName("");
      setPayerDraftState("");
      setPayerDraftStatus("not_started");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-semibold">Re-credentialing packet</div>
          <Button onClick={generatePacket} disabled={busy} variant="outline">
            <FileText className="mr-2 size-4" aria-hidden={true} />
            Generate packet
          </Button>
        </div>
        {packetToken ? (
          <p className="mt-2 text-sm text-muted-foreground">
            Packet token created. Download endpoint will be available at:{" "}
            <span className="font-mono text-xs text-foreground">
              /api/credentialing/packet?token={packetToken}
            </span>
          </p>
        ) : (
          <p className="mt-2 text-xs text-muted-foreground">
            Includes CV, license, malpractice, NPI metadata, and W-9 when
            uploaded.
          </p>
        )}
      </Card>

      <Separator />

      <Card className="p-4">
        <div className="text-sm font-semibold">Payer credentialing status</div>
        <p className="mt-1 text-xs text-muted-foreground">
          Billing Bot will block claim submission when the provider is not
          approved for a selected payer.
        </p>
        <div className="mt-3 rounded-md border bg-muted/40 p-3 text-xs text-muted-foreground">
          Start by entering the payer name and state, then choose{" "}
          <span className="font-medium text-foreground">Submitted</span> once
          the payer application is sent. The scrubber only clears this blocker
          when the matching payer record is{" "}
          <span className="font-medium text-foreground">Approved</span>.
        </div>

        <div className="mt-3 grid gap-2 md:grid-cols-3">
          <div className="space-y-1 md:col-span-2">
            <label className="text-xs font-medium text-muted-foreground">
              Payer name
            </label>
            <Input
              value={payerDraftName}
              onChange={(e) => setPayerDraftName(e.target.value)}
              placeholder="NY Medicaid"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">
              State (optional)
            </label>
            <Input
              value={payerDraftState}
              onChange={(e) => setPayerDraftState(e.target.value)}
              placeholder="NY"
            />
          </div>
          <div className="space-y-1 md:col-span-3">
            <label className="text-xs font-medium text-muted-foreground">
              Status
            </label>
            <Select
              value={payerDraftStatus}
              onValueChange={(next) => setPayerDraftStatus(next as PayerStatus)}
            >
              <SelectTrigger className="h-8 w-full">
                <SelectValue placeholder="Choose status" />
              </SelectTrigger>
              <SelectContent>
                {PAYER_STATUSES.map((status) => (
                  <SelectItem key={status.value} value={status.value}>
                    {status.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {currentPayerStatus ? (
              <p className="text-xs text-muted-foreground">
                {currentPayerStatus.description}
              </p>
            ) : null}
          </div>
        </div>
        <div className="mt-3">
          <Button
            onClick={savePayerCredential}
            disabled={busy || !payerDraftName.trim()}
          >
            Save payer status
          </Button>
        </div>

        <div className="mt-4 space-y-2">
          {payerCredentials.length === 0 ? (
            <div className="text-sm text-muted-foreground">
              No payer credentialing records yet.
            </div>
          ) : (
            payerCredentials.map((p) => (
              <div
                key={`${p.payerName}-${p.status}-${String(p._id)}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3"
              >
                <div>
                  <div className="text-sm font-medium">{p.payerName}</div>
                  <div className="text-xs text-muted-foreground">
                    {p.stateCode ?? "-"}
                  </div>
                </div>
                <Badge
                  variant={
                    p.status === "approved"
                      ? "outline"
                      : p.status === "denied"
                        ? "destructive"
                        : "secondary"
                  }
                >
                  {formatStatusLabel(p.status)}
                </Badge>
              </div>
            ))
          )}
        </div>
      </Card>

      <Separator />

      <Card className="p-4">
        <div className="text-sm font-semibold">Add deadline</div>
        <div className="mt-3 grid gap-2 md:grid-cols-2">
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">
              Kind
            </label>
            <Input
              value={kind}
              onChange={(e) => onKindChange(e.target.value)}
              list="credentialKinds"
            />
            <datalist id="credentialKinds">
              <option value="license_expiration" />
              <option value="caqh_attestation" />
              <option value="malpractice_renewal" />
              <option value="medicaid_revalidation" />
              <option value="panel_recredentialing" />
              <option value="custom" />
            </datalist>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">
              Due date (YYYY-MM-DD)
            </label>
            <Input
              value={dueIso}
              onChange={(e) => setDueIso(e.target.value)}
              placeholder="2026-07-01"
            />
          </div>
          <div className="space-y-1 md:col-span-2">
            <label className="text-xs font-medium text-muted-foreground">
              Title
            </label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="NY license renewal"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">
              Payer (optional)
            </label>
            <Input
              value={payerName}
              onChange={(e) => setPayerName(e.target.value)}
              placeholder="NY Medicaid"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">
              State (optional)
            </label>
            <Input
              value={stateCode}
              onChange={(e) => setStateCode(e.target.value)}
              placeholder="NY"
            />
          </div>
        </div>
        <div className="mt-3">
          <Button onClick={add} disabled={busy || !title.trim() || !dueAt}>
            <PlusCircle className="mr-2 size-4" aria-hidden={true} />
            Add deadline
          </Button>
        </div>
      </Card>

      <Separator />

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="text-sm font-semibold">Open deadlines</div>
          <Badge variant="outline">{deadlines.length}</Badge>
        </div>
        {deadlines.length === 0 ? (
          <div className="text-sm text-muted-foreground">
            No open deadlines.
          </div>
        ) : (
          deadlines.map((d) => (
            <div key={String(d._id)} className="rounded-md border p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="secondary">{d.kind.replaceAll("_", " ")}</Badge>
                {d.payerName ? (
                  <Badge variant="outline">{d.payerName}</Badge>
                ) : null}
                {d.stateCode ? (
                  <Badge variant="outline">{d.stateCode}</Badge>
                ) : null}
                <span className="text-xs text-muted-foreground">
                  Due {fmtDate(d.dueAt)}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium">{d.title}</p>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => complete(d._id)}
                  disabled={busy}
                >
                  <CheckCircle2 className="mr-2 size-4" aria-hidden={true} />
                  Mark complete
                </Button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
