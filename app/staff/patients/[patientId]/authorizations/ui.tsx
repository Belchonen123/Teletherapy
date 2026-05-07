"use client";

import { useMemo, useState, useTransition } from "react";
import { useMutation, useQuery } from "convex/react";
import { z } from "zod";
import {
  CheckCircle2,
  Plus,
  RefreshCw,
  ShieldAlert,
  XCircle,
} from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const formSchema = z.object({
  payerName: z.string().min(2).max(120),
  serviceTypes: z
    .array(z.enum(["initial", "individual", "family", "group"]))
    .min(1),
  status: z.enum([
    "draft",
    "requested",
    "submitted",
    "approved",
    "partial_approved",
    "denied",
    "expired",
    "cancelled",
  ]),
  authorizedUnits: z.number().int().min(0).max(9999),
  startDateIso: z.string().min(10),
  endDateIso: z.string().min(10),
  authorizationNumber: z.string().max(80).optional(),
  clinicalJustification: z.string().max(5000).optional(),
  denialReason: z.string().max(5000).optional(),
  partialApprovedUnits: z.number().int().min(0).max(9999).optional(),
});

type ServiceType = "initial" | "individual" | "family" | "group";
const allServiceTypes: ServiceType[] = [
  "initial",
  "individual",
  "family",
  "group",
];
type AuthStatus =
  | "draft"
  | "requested"
  | "submitted"
  | "approved"
  | "partial_approved"
  | "denied"
  | "expired"
  | "cancelled";

export function AuthorizationsClient(props: {
  clerkUserId: string;
  patientId: Id<"patients">;
}) {
  const auths = useQuery(api.authorizations.listForPatient, {
    actorClerkUserId: props.clerkUserId,
    patientId: props.patientId,
  });

  const upsert = useMutation(api.authorizations.upsert);
  const startReauth = useMutation(api.authorizations.startReauth);

  const [editingId, setEditingId] = useState<Id<"authorizations"> | null>(null);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const editing = useMemo(() => {
    if (!auths) return null;
    return auths.find((a) => a._id === editingId) ?? null;
  }, [auths, editingId]);

  const [draft, setDraft] = useState({
    payerName: "",
    serviceTypes: ["individual"] as ServiceType[],
    status: "draft" as AuthStatus,
    authorizedUnits: 12,
    startDateIso: new Date().toISOString().slice(0, 10),
    endDateIso: new Date().toISOString().slice(0, 10),
    authorizationNumber: "",
    clinicalJustification: "",
    denialReason: "",
    partialApprovedUnits: "",
  });

  function loadFromEditing() {
    if (!editing) return;
    setDraft({
      payerName: editing.payerName ?? "",
      serviceTypes: (editing.serviceTypes as ServiceType[]) ?? ["individual"],
      status: editing.status,
      authorizedUnits: editing.authorizedUnits ?? 0,
      startDateIso: editing.startDateIso,
      endDateIso: editing.endDateIso,
      authorizationNumber: editing.authorizationNumber ?? "",
      clinicalJustification: editing.clinicalJustification ?? "",
      denialReason: editing.denialReason ?? "",
      partialApprovedUnits:
        typeof editing.partialApprovedUnits === "number"
          ? String(editing.partialApprovedUnits)
          : "",
    });
  }

  async function submit() {
    setError(null);
    const parsed = formSchema.safeParse({
      payerName: draft.payerName,
      serviceTypes: draft.serviceTypes,
      status: draft.status,
      authorizedUnits: Number(draft.authorizedUnits),
      startDateIso: draft.startDateIso,
      endDateIso: draft.endDateIso,
      authorizationNumber: draft.authorizationNumber.trim()
        ? draft.authorizationNumber.trim()
        : undefined,
      clinicalJustification: draft.clinicalJustification.trim()
        ? draft.clinicalJustification.trim()
        : undefined,
      denialReason: draft.denialReason.trim()
        ? draft.denialReason.trim()
        : undefined,
      partialApprovedUnits: draft.partialApprovedUnits.trim()
        ? Number(draft.partialApprovedUnits)
        : undefined,
    });
    if (!parsed.success) {
      setError("Please check the form fields.");
      return;
    }

    startTransition(() => {
      void (async () => {
        try {
          await upsert({
            actorClerkUserId: props.clerkUserId,
            authorizationId: editingId ?? undefined,
            patientId: props.patientId,
            ...parsed.data,
          });
          setEditingId(null);
          setError(null);
        } catch (e) {
          setError(
            e instanceof Error ? e.message : "Could not save authorization.",
          );
        }
      })();
    });
  }

  async function createNew() {
    setEditingId(null);
    setDraft({
      payerName: "",
      serviceTypes: ["individual"],
      status: "draft" as AuthStatus,
      authorizedUnits: 12,
      startDateIso: new Date().toISOString().slice(0, 10),
      endDateIso: new Date().toISOString().slice(0, 10),
      authorizationNumber: "",
      clinicalJustification: "",
      denialReason: "",
      partialApprovedUnits: "",
    });
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-1">
            <p className="text-sm font-semibold">Authorizations</p>
            <p className="text-xs text-muted-foreground">
              Active items appear first. Use re-auth to start a renewal
              workflow.
            </p>
          </div>
          <Button type="button" size="sm" onClick={createNew}>
            <Plus className="mr-2 size-4" aria-hidden="true" />
            New
          </Button>
        </div>

        <div className="mt-4 space-y-2">
          {!auths ? (
            <p className="text-sm text-muted-foreground">Loading...</p>
          ) : auths.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No prior authorizations yet.
            </p>
          ) : (
            auths.map((row) => {
              const active =
                row.status === "approved" || row.status === "partial_approved";
              const badge =
                row.status === "approved"
                  ? { variant: "outline" as const, icon: CheckCircle2 }
                  : row.status === "partial_approved"
                    ? { variant: "secondary" as const, icon: CheckCircle2 }
                    : row.status === "denied"
                      ? { variant: "destructive" as const, icon: XCircle }
                      : { variant: "secondary" as const, icon: ShieldAlert };
              const Icon = badge.icon;
              return (
                <button
                  key={row._id}
                  type="button"
                  onClick={() => {
                    setEditingId(row._id);
                    setTimeout(loadFromEditing, 0);
                  }}
                  className={[
                    "w-full rounded-md border p-3 text-left transition",
                    editingId === row._id
                      ? "border-primary bg-primary/5"
                      : "hover:bg-muted/30",
                  ].join(" ")}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={badge.variant}>
                      <Icon
                        className="mr-1 inline-block size-3"
                        aria-hidden="true"
                      />
                      {row.status.replaceAll("_", " ")}
                    </Badge>
                    <Badge variant="outline">{row.payerName}</Badge>
                    <span className="text-xs text-muted-foreground">
                      {row.startDateIso} - {row.endDateIso}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Service types: {(row.serviceTypes ?? []).join(", ")} |
                    Units: {row.authorizedUnits}
                    {row.status === "partial_approved" &&
                    typeof row.partialApprovedUnits === "number"
                      ? ` (partial: ${row.partialApprovedUnits})`
                      : ""}
                  </p>
                  {row.authorizationNumber ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Auth #: {row.authorizationNumber}
                    </p>
                  ) : null}
                  <div className="mt-2 flex flex-wrap gap-2">
                    {active ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setEditingId(row._id);
                          setTimeout(loadFromEditing, 0);
                        }}
                      >
                        Edit
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        startTransition(() => {
                          void (async () => {
                            await startReauth({
                              actorClerkUserId: props.clerkUserId,
                              authorizationId: row._id,
                            });
                          })();
                        });
                      }}
                    >
                      <RefreshCw className="mr-2 size-4" aria-hidden="true" />
                      Re-auth
                    </Button>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </Card>

      <Card className="p-4">
        <div className="space-y-1">
          <p className="text-sm font-semibold">
            {editingId ? "Edit authorization" : "Create authorization"}
          </p>
          <p className="text-xs text-muted-foreground">
            Keep clinical justification concise. Denial reasons can be
            payer-specific.
          </p>
        </div>

        <div className="mt-4 grid gap-3">
          {error ? <p className="text-sm text-destructive">{error}</p> : null}

          <div className="grid gap-1">
            <Label htmlFor="payerName">Payer</Label>
            <Input
              id="payerName"
              value={draft.payerName}
              onChange={(e) =>
                setDraft((d) => ({ ...d, payerName: e.target.value }))
              }
              placeholder="Medicaid plan name"
            />
          </div>

          <div className="grid gap-1">
            <Label>Service types</Label>
            <div className="flex flex-wrap gap-2">
              {allServiceTypes.map((st) => {
                const checked = draft.serviceTypes.includes(st);
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() =>
                      setDraft((d) => ({
                        ...d,
                        serviceTypes: checked
                          ? d.serviceTypes.filter((x) => x !== st)
                          : [...d.serviceTypes, st],
                      }))
                    }
                    className={[
                      "rounded-md border px-2 py-1 text-xs",
                      checked
                        ? "border-primary bg-primary/10"
                        : "hover:bg-muted/30",
                    ].join(" ")}
                  >
                    {st}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-1 sm:grid-cols-2">
            <div className="grid gap-1">
              <Label>Start date</Label>
              <Input
                type="date"
                value={draft.startDateIso}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, startDateIso: e.target.value }))
                }
              />
            </div>
            <div className="grid gap-1">
              <Label>End date</Label>
              <Input
                type="date"
                value={draft.endDateIso}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, endDateIso: e.target.value }))
                }
              />
            </div>
          </div>

          <div className="grid gap-1 sm:grid-cols-2">
            <div className="grid gap-1">
              <Label>Authorized units</Label>
              <Input
                type="number"
                min={0}
                value={draft.authorizedUnits}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    authorizedUnits: Number(e.target.value),
                  }))
                }
              />
            </div>
            <div className="grid gap-1">
              <Label>Status</Label>
              <Select
                value={draft.status}
                onValueChange={(v: AuthStatus) =>
                  setDraft((d) => ({ ...d, status: v }))
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[
                    "draft",
                    "requested",
                    "submitted",
                    "approved",
                    "partial_approved",
                    "denied",
                    "expired",
                    "cancelled",
                  ].map((s) => (
                    <SelectItem key={s} value={s}>
                      {s.replaceAll("_", " ")}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid gap-1">
            <Label>Authorization number</Label>
            <Input
              value={draft.authorizationNumber}
              onChange={(e) =>
                setDraft((d) => ({ ...d, authorizationNumber: e.target.value }))
              }
              placeholder="Optional until approved"
            />
          </div>

          {draft.status === "partial_approved" ? (
            <div className="grid gap-1">
              <Label>Partial approved units</Label>
              <Input
                type="number"
                min={0}
                value={draft.partialApprovedUnits}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    partialApprovedUnits: e.target.value,
                  }))
                }
              />
            </div>
          ) : null}

          <div className="grid gap-1">
            <Label>Clinical justification</Label>
            <Textarea
              value={draft.clinicalJustification}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  clinicalJustification: e.target.value,
                }))
              }
              rows={4}
              placeholder="Brief medical necessity narrative for payer."
            />
          </div>

          {draft.status === "denied" ? (
            <div className="grid gap-1">
              <Label>Denial reason</Label>
              <Textarea
                value={draft.denialReason}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, denialReason: e.target.value }))
                }
                rows={3}
                placeholder="Payer denial reason."
              />
            </div>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={submit} disabled={isPending}>
              Save
            </Button>
            {editingId ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setEditingId(null);
                  setError(null);
                }}
              >
                Cancel
              </Button>
            ) : null}
          </div>
        </div>
      </Card>
    </div>
  );
}
