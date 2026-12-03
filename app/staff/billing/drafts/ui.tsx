"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation } from "convex/react";
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  Eye,
  FileWarning,
  PauseCircle,
  ReceiptText,
  Search,
  Unlock,
} from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type DraftCharge = {
  _id: Id<"charges">;
  sessionId: Id<"sessions">;
  appointmentId: Id<"appointments">;
  patientId: Id<"patients">;
  therapistId: Id<"therapists">;
  status: string;
  cpt: string;
  icd10: string[];
  modifiers: string[];
  holdCodes?: string[] | null;
  placeOfService?: string | null;
  authorizationNumber?: string | null;
  expectedReimbursementCents?: number | null;
  dateOfServiceUtcMs: number;
  ageDays: number;
  patientDisplayName: string;
  therapistDisplayName: string;
  visitType?: string | null;
  modality?: string | null;
  startsAt?: number | null;
  endsAt?: number | null;
};

type AppRole = "patient" | "therapist" | "supervisor" | "admin";

type BillableVisit = {
  appointmentId: Id<"appointments">;
  sessionId?: Id<"sessions"> | null;
  chargeId?: Id<"charges"> | null;
  claimId?: Id<"claims"> | null;
  billingState: string;
  paymentType: string;
  payerName?: string | null;
  payerCategory?:
    | "medicaid"
    | "medicare"
    | "commercial"
    | "self_pay"
    | "unknown";
  patientId: Id<"patients">;
  patientDisplayName: string;
  therapistId: Id<"therapists">;
  therapistDisplayName: string;
  visitType: string;
  modality: string;
  startsAt: number;
  endsAt: number;
  durationMinutes: number;
  cpt?: string | null;
  icd10: string[];
  modifiers: string[];
  placeOfService?: string | null;
  expectedReimbursementCents?: number | null;
  patientOwesCents?: number | null;
  patientPaidCents?: number | null;
  authorizationNumber?: string | null;
  insuranceCoverageStatus?: string | null;
  claimStatus?: string | null;
};

type AuthorizationAlert = {
  authorizationId: Id<"authorizations">;
  patientId: Id<"patients">;
  patientDisplayName: string;
  payerName: string;
  authorizationNumber?: string | null;
  endDateIso: string;
  serviceTypes: string[];
  unitsAuthorized: number;
  unitsReserved: number;
  unitsRemaining: number;
  remainingPercent: number;
  daysToExpiration: number;
  reasons: {
    lowUnits: boolean;
    expiringSoon: boolean;
  };
};

function formatDate(ms: number) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "2-digit",
    year: "numeric",
  }).format(new Date(ms));
}

function formatMoney(cents?: number | null) {
  return typeof cents === "number" ? `$${(cents / 100).toFixed(2)}` : "-";
}

function splitCodes(value: string) {
  return value
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

function plain(value?: string | null) {
  return value?.replaceAll("_", " ") ?? "-";
}

function matchesChargeSearch(charge: DraftCharge, query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const haystack = [
    charge.patientDisplayName,
    charge.therapistDisplayName,
    charge.status,
    charge.cpt,
    charge.placeOfService,
    charge.authorizationNumber,
    charge.visitType,
    charge.modality,
    formatDate(charge.dateOfServiceUtcMs),
    ...charge.icd10,
    ...charge.modifiers,
    ...(charge.holdCodes ?? []),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return haystack.includes(q);
}

function matchesVisitSearch(visit: BillableVisit, query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const haystack = [
    visit.patientDisplayName,
    visit.therapistDisplayName,
    visit.billingState,
    visit.paymentType,
    visit.payerName,
    visit.payerCategory,
    visit.visitType,
    visit.modality,
    visit.cpt,
    visit.placeOfService,
    visit.authorizationNumber,
    visit.insuranceCoverageStatus,
    visit.claimStatus,
    formatDate(visit.startsAt),
    ...visit.icd10,
    ...visit.modifiers,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return haystack.includes(q);
}

function EditDraftDialog({
  charge,
  clerkUserId,
}: {
  charge: DraftCharge;
  clerkUserId: string;
}) {
  const router = useRouter();
  const editDraftCharge = useMutation(api.claims.editDraftCharge);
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
      const parsedExpected = expectedDollars.trim()
        ? Math.round(Number(expectedDollars) * 100)
        : undefined;
      await editDraftCharge({
        actorClerkUserId: clerkUserId,
        chargeId: charge._id,
        cpt,
        modifiers: splitCodes(modifiers),
        placeOfService,
        icd10: splitCodes(icd10),
        expectedReimbursementCents: Number.isFinite(parsedExpected)
          ? parsedExpected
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
        <Button variant="outline" size="sm">
          <Edit3 className="size-3.5" aria-hidden="true" />
          Edit
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit draft charge</DialogTitle>
          <DialogDescription>
            Adjust codes before approval. Changes are audited.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3">
          <div className="grid gap-2">
            <Label htmlFor={`cpt-${charge._id}`}>CPT</Label>
            <Input
              id={`cpt-${charge._id}`}
              value={cpt}
              onChange={(e) => setCpt(e.target.value)}
            />
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor={`modifiers-${charge._id}`}>Modifiers</Label>
              <Input
                id={`modifiers-${charge._id}`}
                value={modifiers}
                onChange={(e) => setModifiers(e.target.value)}
                placeholder="95, GT"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor={`pos-${charge._id}`}>POS</Label>
              <Input
                id={`pos-${charge._id}`}
                value={placeOfService}
                onChange={(e) => setPlaceOfService(e.target.value)}
                placeholder="10"
              />
            </div>
          </div>
          <div className="grid gap-2">
            <Label htmlFor={`icd10-${charge._id}`}>ICD-10</Label>
            <Input
              id={`icd10-${charge._id}`}
              value={icd10}
              onChange={(e) => setIcd10(e.target.value)}
              placeholder="F41.1, F33.1"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor={`expected-${charge._id}`}>Expected dollars</Label>
            <Input
              id={`expected-${charge._id}`}
              value={expectedDollars}
              onChange={(e) => setExpectedDollars(e.target.value)}
              inputMode="decimal"
              placeholder="92.50"
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button onClick={onSave} disabled={busy || !cpt.trim()}>
            {busy ? "Saving..." : "Save changes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function HoldChargeDialog({
  charge,
  clerkUserId,
}: {
  charge: DraftCharge;
  clerkUserId: string;
}) {
  const router = useRouter();
  const setChargeHold = useMutation(api.claims.setChargeHold);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("pending_auth");
  const [busy, setBusy] = useState(false);

  async function saveHold() {
    setBusy(true);
    try {
      await setChargeHold({
        actorClerkUserId: clerkUserId,
        chargeId: charge._id,
        holdCodes: [reason as "pending_auth"],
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
        <Button variant="outline" size="sm">
          <PauseCircle className="size-3.5" aria-hidden="true" />
          Hold
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Hold draft charge</DialogTitle>
          <DialogDescription>
            Held charges stay out of the ready-for-approval queue.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          <Label>Hold reason</Label>
          <Select value={reason} onValueChange={setReason}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="pending_auth">
                Pending authorization
              </SelectItem>
              <SelectItem value="pending_docs">Pending documents</SelectItem>
              <SelectItem value="pending_eligibility">
                Pending eligibility
              </SelectItem>
              <SelectItem value="manual">Manual review</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button onClick={saveHold} disabled={busy}>
            Hold charge
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function BillableVisitsWorklist({
  clerkUserId,
  devRole,
  visits,
}: {
  clerkUserId: string;
  devRole?: AppRole;
  visits: BillableVisit[];
}) {
  const router = useRouter();
  const createDraftCharge = useMutation(
    api.claims.createDraftChargeFromAppointment,
  );
  const approveCharge = useMutation(api.claims.approveCharge);
  const submitClaim = useMutation(api.claims.submitApprovedChargesMock);
  const [query, setQuery] = useState("");
  const [paymentType, setPaymentType] = useState("all");
  const [billingState, setBillingState] = useState("all");
  const [creating, setCreating] = useState<string | null>(null);
  const [approving, setApproving] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const filtered = useMemo(
    () =>
      visits.filter((visit) => {
        const matchesPayment =
          paymentType === "all" || visit.paymentType === paymentType;
        const matchesState =
          billingState === "all" || visit.billingState === billingState;
        return (
          matchesPayment && matchesState && matchesVisitSearch(visit, query)
        );
      }),
    [billingState, paymentType, query, visits],
  );
  const states = useMemo(
    () => Array.from(new Set(visits.map((visit) => visit.billingState))).sort(),
    [visits],
  );
  const paymentTypes = useMemo(
    () => Array.from(new Set(visits.map((visit) => visit.paymentType))).sort(),
    [visits],
  );
  const totals = useMemo(
    () =>
      filtered.reduce(
        (acc, visit) => {
          if (!visit.chargeId) acc.notCharged += 1;
          if (visit.paymentType === "self_pay") acc.selfPay += 1;
          if (visit.paymentType === "sliding_scale") acc.slidingScale += 1;
          if (visit.paymentType === "insurance") acc.insurance += 1;
          acc.expected += visit.expectedReimbursementCents ?? 0;
          return acc;
        },
        {
          expected: 0,
          insurance: 0,
          notCharged: 0,
          selfPay: 0,
          slidingScale: 0,
        },
      ),
    [filtered],
  );

  async function onCreateBill(appointmentId: Id<"appointments">) {
    setActionError(null);
    setCreating(String(appointmentId));
    try {
      await createDraftCharge({
        actorClerkUserId: clerkUserId,
        devRole,
        appointmentId,
      });
      router.refresh();
    } finally {
      setCreating(null);
    }
  }

  async function onApprove(chargeId: Id<"charges">) {
    setActionError(null);
    setApproving(String(chargeId));
    try {
      await approveCharge({ actorClerkUserId: clerkUserId, devRole, chargeId });
      router.refresh();
    } finally {
      setApproving(null);
    }
  }

  async function onSubmit(visit: BillableVisit) {
    if (!visit.chargeId) return;
    setActionError(null);
    setSubmitting(String(visit.chargeId));
    try {
      await submitClaim({
        actorClerkUserId: clerkUserId,
        devRole,
        chargeIds: [visit.chargeId],
        payerName: visit.payerName ?? undefined,
        payerCategory: visit.payerCategory ?? "unknown",
        mode: "single",
        mockResult: "accept",
      });
      router.refresh();
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : "Submission failed. Run scrub and review blockers.",
      );
    } finally {
      setSubmitting(null);
    }
  }

  function readiness(visit: BillableVisit) {
    const blockers: string[] = [];
    if (!visit.chargeId) blockers.push("Create bill");
    if (visit.chargeId && visit.billingState === "draft")
      blockers.push("Approve");
    if (!visit.cpt) blockers.push("CPT");
    if (!visit.icd10.length) blockers.push("ICD-10");
    if (visit.modality === "telehealth") {
      if (visit.placeOfService !== "10" && visit.placeOfService !== "02")
        blockers.push("POS 10/02");
      if (!visit.modifiers.includes("95")) blockers.push("Modifier 95");
    }
    if (visit.billingState === "approved" && blockers.length === 0) {
      return { label: "Ready to submit", blockers };
    }
    if (visit.claimId) return { label: "Submitted", blockers: [] };
    return {
      label: blockers.length ? "Needs work" : "Ready for scrub",
      blockers,
    };
  }

  return (
    <div className="rounded-md border p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold">
            All billable teletherapy visits
          </p>
          <p className="text-xs text-muted-foreground">
            Every completed teletherapy visit appears here whether it is
            uncharged, draft, approved, submitted, insurance, self-pay, or
            sliding scale.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge variant="secondary">{filtered.length} visible</Badge>
          <Badge variant="outline">{totals.notCharged} not charged</Badge>
          <Badge variant="outline">
            Expected {formatMoney(totals.expected)}
          </Badge>
        </div>
      </div>

      <div className="mt-4 grid gap-3 lg:grid-cols-[1.5fr_0.7fr_0.7fr]">
        <label className="relative block">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search visit, patient, doctor, charge status, CPT, payer type..."
            className="pl-8"
          />
        </label>
        <select
          value={paymentType}
          onChange={(event) => setPaymentType(event.target.value)}
          className="h-10 rounded-md border border-border bg-background px-3 text-sm"
        >
          <option value="all">All payer types</option>
          {paymentTypes.map((type) => (
            <option key={type} value={type}>
              {plain(type)}
            </option>
          ))}
        </select>
        <select
          value={billingState}
          onChange={(event) => setBillingState(event.target.value)}
          className="h-10 rounded-md border border-border bg-background px-3 text-sm"
        >
          <option value="all">All billing states</option>
          {states.map((state) => (
            <option key={state} value={state}>
              {plain(state)}
            </option>
          ))}
        </select>
      </div>

      <div className="mt-3 flex flex-wrap gap-2 text-xs text-muted-foreground">
        <span>{totals.insurance} insurance</span>
        <span>{totals.selfPay} self-pay</span>
        <span>{totals.slidingScale} sliding scale</span>
      </div>
      {actionError ? (
        <div className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
          {actionError}
        </div>
      ) : null}

      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[1180px] border-separate border-spacing-0 text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-normal text-muted-foreground">
              <th className="border-b px-3 py-2 font-medium">Visit</th>
              <th className="border-b px-3 py-2 font-medium">Patient</th>
              <th className="border-b px-3 py-2 font-medium">Doctor</th>
              <th className="border-b px-3 py-2 font-medium">Payer type</th>
              <th className="border-b px-3 py-2 font-medium">Bill status</th>
              <th className="border-b px-3 py-2 font-medium">
                Submit readiness
              </th>
              <th className="border-b px-3 py-2 font-medium">Coding</th>
              <th className="border-b px-3 py-2 font-medium">Money</th>
              <th className="border-b px-3 py-2 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((visit) => (
              <tr key={String(visit.appointmentId)} className="align-top">
                <td className="border-b px-3 py-3">
                  <p className="font-medium">{formatDate(visit.startsAt)}</p>
                  <p className="text-xs text-muted-foreground">
                    {plain(visit.visitType)} / {plain(visit.modality)} /{" "}
                    {visit.durationMinutes} min
                  </p>
                </td>
                <td className="border-b px-3 py-3">
                  <p className="font-medium">{visit.patientDisplayName}</p>
                  <Button asChild size="sm" variant="outline" className="mt-2">
                    <Link href={`/staff/billing/patients/${visit.patientId}`}>
                      Ledger
                    </Link>
                  </Button>
                </td>
                <td className="border-b px-3 py-3">
                  {visit.therapistDisplayName}
                </td>
                <td className="border-b px-3 py-3">
                  <Badge variant="outline">{plain(visit.paymentType)}</Badge>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {visit.payerName ?? "No payer"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Coverage {plain(visit.insuranceCoverageStatus)}
                  </p>
                </td>
                <td className="border-b px-3 py-3">
                  <Badge variant={visit.chargeId ? "secondary" : "destructive"}>
                    {plain(visit.billingState)}
                  </Badge>
                  {visit.claimStatus ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Claim {plain(visit.claimStatus)}
                    </p>
                  ) : null}
                </td>
                <td className="border-b px-3 py-3">
                  {(() => {
                    const state = readiness(visit);
                    return (
                      <div>
                        <Badge
                          variant={
                            state.label === "Ready to submit"
                              ? "outline"
                              : state.label === "Submitted"
                                ? "secondary"
                                : "destructive"
                          }
                        >
                          {state.label}
                        </Badge>
                        {state.blockers.length ? (
                          <p className="mt-1 text-xs text-muted-foreground">
                            Missing: {state.blockers.join(", ")}
                          </p>
                        ) : (
                          <p className="mt-1 text-xs text-muted-foreground">
                            Scrub will run before clearinghouse send.
                          </p>
                        )}
                      </div>
                    );
                  })()}
                </td>
                <td className="border-b px-3 py-3">
                  <p>CPT {visit.cpt ?? "not selected"}</p>
                  <p className="text-xs text-muted-foreground">
                    POS {visit.placeOfService ?? "-"} | Mods{" "}
                    {visit.modifiers.join(", ") || "-"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    ICD-10 {visit.icd10.join(", ") || "-"}
                  </p>
                  {visit.authorizationNumber ? (
                    <p className="text-xs text-muted-foreground">
                      Auth {visit.authorizationNumber}
                    </p>
                  ) : null}
                </td>
                <td className="border-b px-3 py-3">
                  <p className="font-medium">
                    {formatMoney(visit.expectedReimbursementCents)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Patient owes {formatMoney(visit.patientOwesCents)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Patient paid {formatMoney(visit.patientPaidCents)}
                  </p>
                </td>
                <td className="border-b px-3 py-3">
                  <div className="flex flex-wrap gap-2">
                    {visit.claimId ? (
                      <Button asChild size="sm" variant="outline">
                        <Link href={`/staff/billing/claims/${visit.claimId}`}>
                          Open claim
                        </Link>
                      </Button>
                    ) : visit.chargeId && visit.billingState === "approved" ? (
                      <Button
                        size="sm"
                        onClick={() => onSubmit(visit)}
                        disabled={submitting === String(visit.chargeId)}
                      >
                        {submitting === String(visit.chargeId)
                          ? "Submitting..."
                          : "Send claim"}
                      </Button>
                    ) : visit.chargeId ? (
                      <Button
                        size="sm"
                        onClick={() => onApprove(visit.chargeId!)}
                        disabled={approving === String(visit.chargeId)}
                      >
                        {approving === String(visit.chargeId)
                          ? "Approving..."
                          : "Approve"}
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        onClick={() => onCreateBill(visit.appointmentId)}
                        disabled={creating === String(visit.appointmentId)}
                      >
                        {creating === String(visit.appointmentId)
                          ? "Creating..."
                          : "Create bill"}
                      </Button>
                    )}
                    <Button asChild size="sm" variant="outline">
                      <Link href={`/staff/billing/patients/${visit.patientId}`}>
                        Open
                      </Link>
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {filtered.length === 0 ? (
          <p className="p-3 text-sm text-muted-foreground">
            No completed teletherapy visits match the current filters.
          </p>
        ) : null}
      </div>
    </div>
  );
}

export function DraftChargesClient({
  clerkUserId,
  initialDrafts,
  initialHeld,
  initialBillableVisits,
  authorizationAlerts,
  devRole,
}: {
  clerkUserId: string;
  initialDrafts: DraftCharge[];
  initialHeld: DraftCharge[];
  initialBillableVisits: BillableVisit[];
  authorizationAlerts: AuthorizationAlert[];
  devRole?: AppRole;
}) {
  const router = useRouter();
  const approveCharge = useMutation(api.claims.approveCharge);
  const setChargeHold = useMutation(api.claims.setChargeHold);
  const bulkApproveCharges = useMutation(api.claims.bulkApproveCharges);
  const bulkSetChargeHold = useMutation(api.claims.bulkSetChargeHold);
  const [approving, setApproving] = useState<string | null>(null);
  const [releasing, setReleasing] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [readySelected, setReadySelected] = useState<Record<string, boolean>>(
    {},
  );
  const [heldSelected, setHeldSelected] = useState<Record<string, boolean>>({});
  const [readySearch, setReadySearch] = useState("");
  const [heldSearch, setHeldSearch] = useState("");

  const totalExpected = useMemo(
    () =>
      initialDrafts.reduce(
        (sum, charge) => sum + (charge.expectedReimbursementCents ?? 0),
        0,
      ),
    [initialDrafts],
  );
  const filteredDrafts = useMemo(
    () =>
      initialDrafts.filter((charge) =>
        matchesChargeSearch(charge, readySearch),
      ),
    [initialDrafts, readySearch],
  );
  const filteredHeld = useMemo(
    () =>
      initialHeld.filter((charge) => matchesChargeSearch(charge, heldSearch)),
    [heldSearch, initialHeld],
  );
  const readySelectedIds = useMemo(
    () =>
      filteredDrafts
        .filter((charge) => readySelected[String(charge._id)])
        .map((charge) => charge._id),
    [filteredDrafts, readySelected],
  );
  const heldSelectedIds = useMemo(
    () =>
      filteredHeld
        .filter((charge) => heldSelected[String(charge._id)])
        .map((charge) => charge._id),
    [filteredHeld, heldSelected],
  );

  async function onApprove(chargeId: Id<"charges">) {
    setApproving(String(chargeId));
    try {
      await approveCharge({ actorClerkUserId: clerkUserId, chargeId });
      router.refresh();
    } finally {
      setApproving(null);
    }
  }

  async function onRelease(chargeId: Id<"charges">) {
    setReleasing(String(chargeId));
    try {
      await setChargeHold({
        actorClerkUserId: clerkUserId,
        chargeId,
        holdCodes: [],
      });
      router.refresh();
    } finally {
      setReleasing(null);
    }
  }

  async function onBulkApprove() {
    setBulkBusy(true);
    try {
      await bulkApproveCharges({
        actorClerkUserId: clerkUserId,
        chargeIds: readySelectedIds,
      });
      setReadySelected({});
      router.refresh();
    } finally {
      setBulkBusy(false);
    }
  }

  async function onBulkHold() {
    setBulkBusy(true);
    try {
      await bulkSetChargeHold({
        actorClerkUserId: clerkUserId,
        chargeIds: readySelectedIds,
        holdCodes: ["manual"],
      });
      setReadySelected({});
      router.refresh();
    } finally {
      setBulkBusy(false);
    }
  }

  async function onBulkRelease() {
    setBulkBusy(true);
    try {
      await bulkSetChargeHold({
        actorClerkUserId: clerkUserId,
        chargeIds: heldSelectedIds,
        holdCodes: [],
      });
      setHeldSelected({});
      router.refresh();
    } finally {
      setBulkBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="secondary">{initialDrafts.length} drafts</Badge>
        <Badge variant="outline">{initialHeld.length} held</Badge>
        <Badge variant="outline">
          Expected total: {formatMoney(totalExpected)}
        </Badge>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <div className="rounded-md border p-3">
          <p className="text-sm font-medium">1. Review session coding</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Search by patient, doctor, DOS, CPT, POS, modifier, diagnosis, or
            authorization before approving.
          </p>
        </div>
        <div className="rounded-md border p-3">
          <p className="text-sm font-medium">2. Open patient context</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Use Ledger on any row to see billing history, balances, insurance,
            and patient-level claim activity.
          </p>
        </div>
        <div className="rounded-md border p-3">
          <p className="text-sm font-medium">3. Submit clean claims</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Approved charges move to Billing Bot for scrub, CMS-1500 review, and
            clearinghouse submission.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button asChild>
          <Link href="/staff/billing/scrub">
            <ReceiptText className="mr-2 size-4" aria-hidden="true" />
            Submit approved charges
          </Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/staff/billing/claims">
            <Eye className="mr-2 size-4" aria-hidden="true" />
            Open claims worklist
          </Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/staff/billing/ar">Open A/R</Link>
        </Button>
      </div>

      <BillableVisitsWorklist
        clerkUserId={clerkUserId}
        devRole={devRole}
        visits={initialBillableVisits}
      />

      {authorizationAlerts.length > 0 ? (
        <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-amber-950">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex gap-2">
              <AlertTriangle
                className="mt-0.5 size-4 shrink-0 text-amber-700"
                aria-hidden="true"
              />
              <div className="space-y-1">
                <p className="text-sm font-medium">
                  Authorization burn-down alerts
                </p>
                <p className="text-xs text-amber-900">
                  {authorizationAlerts.length} active authorization
                  {authorizationAlerts.length === 1 ? "" : "s"} under 20% units
                  remaining or expiring within 14 days.
                </p>
              </div>
            </div>
            <Button asChild size="sm" variant="outline">
              <Link href="/staff/billing/authorizations">
                Review authorizations
              </Link>
            </Button>
          </div>
          <div className="mt-3 grid gap-2 lg:grid-cols-2">
            {authorizationAlerts.slice(0, 4).map((alert) => (
              <div
                key={String(alert.authorizationId)}
                className="rounded-md border border-amber-200 bg-background p-2 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">
                    {alert.patientDisplayName}
                  </span>
                  <Badge variant="outline">{alert.payerName}</Badge>
                  {alert.reasons.lowUnits ? (
                    <Badge variant="secondary">
                      {Math.round(alert.remainingPercent * 100)}% left
                    </Badge>
                  ) : null}
                  {alert.reasons.expiringSoon ? (
                    <Badge variant="secondary">
                      {alert.daysToExpiration}d to expire
                    </Badge>
                  ) : null}
                </div>
                <div className="mt-1 text-muted-foreground">
                  {alert.unitsRemaining}/{alert.unitsAuthorized} units left |
                  Ends {alert.endDateIso} | {alert.serviceTypes.join(", ")}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <Separator />

      <Tabs defaultValue="ready">
        <TabsList>
          <TabsTrigger value="ready">Ready</TabsTrigger>
          <TabsTrigger value="held">Held</TabsTrigger>
        </TabsList>

        <TabsContent value="ready">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Checkbox
                checked={
                  filteredDrafts.length > 0 &&
                  readySelectedIds.length === filteredDrafts.length
                }
                onCheckedChange={(checked) =>
                  setReadySelected(
                    checked
                      ? Object.fromEntries(
                          filteredDrafts.map((charge) => [
                            String(charge._id),
                            true,
                          ]),
                        )
                      : {},
                  )
                }
                aria-label="Select all ready charges"
              />
              <span>{readySelectedIds.length} selected</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                onClick={onBulkApprove}
                disabled={bulkBusy || readySelectedIds.length === 0}
              >
                Bulk approve
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={onBulkHold}
                disabled={bulkBusy || readySelectedIds.length === 0}
              >
                Bulk hold
              </Button>
            </div>
          </div>
          <label className="relative mb-3 block">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              value={readySearch}
              onChange={(event) => setReadySearch(event.target.value)}
              placeholder="Search ready charges by patient, doctor, DOS, CPT, POS, ICD, auth..."
              className="pl-8"
            />
          </label>
          {filteredDrafts.length === 0 ? (
            <div className="flex items-center gap-2 rounded-md border border-dashed p-6 text-sm text-muted-foreground">
              <CheckCircle2
                className="size-4 text-emerald-600"
                aria-hidden="true"
              />
              {initialDrafts.length === 0
                ? "No draft charges are waiting for review."
                : "No ready charges match the current search."}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[980px] border-separate border-spacing-0 text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-normal text-muted-foreground">
                    <th className="border-b px-3 py-2 font-medium">Select</th>
                    <th className="border-b px-3 py-2 font-medium">DOS</th>
                    <th className="border-b px-3 py-2 font-medium">Patient</th>
                    <th className="border-b px-3 py-2 font-medium">
                      Therapist
                    </th>
                    <th className="border-b px-3 py-2 font-medium">CPT</th>
                    <th className="border-b px-3 py-2 font-medium">
                      Modifiers
                    </th>
                    <th className="border-b px-3 py-2 font-medium">POS</th>
                    <th className="border-b px-3 py-2 font-medium">ICD-10</th>
                    <th className="border-b px-3 py-2 font-medium">Expected</th>
                    <th className="border-b px-3 py-2 font-medium">Age</th>
                    <th className="border-b px-3 py-2 font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredDrafts.map((charge) => (
                    <tr key={String(charge._id)} className="align-top">
                      <td className="border-b px-3 py-3">
                        <Checkbox
                          checked={Boolean(readySelected[String(charge._id)])}
                          onCheckedChange={(checked) =>
                            setReadySelected((current) => ({
                              ...current,
                              [String(charge._id)]: Boolean(checked),
                            }))
                          }
                          aria-label="Select draft charge"
                        />
                      </td>
                      <td className="border-b px-3 py-3">
                        <div className="font-medium">
                          {formatDate(charge.dateOfServiceUtcMs)}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {[charge.visitType, charge.modality]
                            .filter(Boolean)
                            .join(" / ") || "-"}
                        </div>
                      </td>
                      <td className="border-b px-3 py-3">
                        <div className="font-medium">
                          {charge.patientDisplayName}
                        </div>
                        <div className="mt-2 flex flex-wrap gap-2">
                          <Button asChild size="sm" variant="outline">
                            <Link
                              href={`/staff/billing/patients/${charge.patientId}`}
                            >
                              Ledger
                            </Link>
                          </Button>
                        </div>
                      </td>
                      <td className="border-b px-3 py-3">
                        {charge.therapistDisplayName}
                      </td>
                      <td className="border-b px-3 py-3 font-medium">
                        {charge.cpt}
                      </td>
                      <td className="border-b px-3 py-3">
                        {charge.modifiers.length
                          ? charge.modifiers.join(", ")
                          : "-"}
                      </td>
                      <td className="border-b px-3 py-3">
                        {charge.placeOfService ?? "-"}
                      </td>
                      <td className="border-b px-3 py-3">
                        {charge.icd10.length ? (
                          charge.icd10.join(", ")
                        ) : (
                          <span className="inline-flex items-center gap-1 text-amber-700">
                            <FileWarning
                              className="size-3.5"
                              aria-hidden="true"
                            />
                            Missing
                          </span>
                        )}
                        {charge.authorizationNumber ? (
                          <div className="mt-1 text-xs text-muted-foreground">
                            Auth {charge.authorizationNumber}
                          </div>
                        ) : null}
                      </td>
                      <td className="border-b px-3 py-3">
                        {formatMoney(charge.expectedReimbursementCents)}
                      </td>
                      <td className="border-b px-3 py-3">{charge.ageDays}d</td>
                      <td className="border-b px-3 py-3">
                        <div className="flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            onClick={() => onApprove(charge._id)}
                            disabled={approving === String(charge._id)}
                          >
                            <CheckCircle2
                              className="size-3.5"
                              aria-hidden="true"
                            />
                            {approving === String(charge._id)
                              ? "Approving..."
                              : "Approve"}
                          </Button>
                          <Button asChild size="sm" variant="outline">
                            <Link
                              href={`/staff/billing/patients/${charge.patientId}`}
                            >
                              <Eye className="size-3.5" aria-hidden="true" />
                              Open
                            </Link>
                          </Button>
                          <EditDraftDialog
                            charge={charge}
                            clerkUserId={clerkUserId}
                          />
                          <HoldChargeDialog
                            charge={charge}
                            clerkUserId={clerkUserId}
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </TabsContent>

        <TabsContent value="held">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Checkbox
                checked={
                  filteredHeld.length > 0 &&
                  heldSelectedIds.length === filteredHeld.length
                }
                onCheckedChange={(checked) =>
                  setHeldSelected(
                    checked
                      ? Object.fromEntries(
                          filteredHeld.map((charge) => [
                            String(charge._id),
                            true,
                          ]),
                        )
                      : {},
                  )
                }
                aria-label="Select all held charges"
              />
              <span>{heldSelectedIds.length} selected</span>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={onBulkRelease}
              disabled={bulkBusy || heldSelectedIds.length === 0}
            >
              Bulk release
            </Button>
          </div>
          <label className="relative mb-3 block">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              value={heldSearch}
              onChange={(event) => setHeldSearch(event.target.value)}
              placeholder="Search held charges by patient, doctor, reason, CPT, auth..."
              className="pl-8"
            />
          </label>
          {filteredHeld.length === 0 ? (
            <div className="flex items-center gap-2 rounded-md border border-dashed p-6 text-sm text-muted-foreground">
              <CheckCircle2
                className="size-4 text-emerald-600"
                aria-hidden="true"
              />
              {initialHeld.length === 0
                ? "No held draft charges."
                : "No held charges match the current search."}
            </div>
          ) : (
            <div className="space-y-3">
              {filteredHeld.map((charge) => (
                <div key={String(charge._id)} className="rounded-md border p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex gap-3">
                      <Checkbox
                        checked={Boolean(heldSelected[String(charge._id)])}
                        onCheckedChange={(checked) =>
                          setHeldSelected((current) => ({
                            ...current,
                            [String(charge._id)]: Boolean(checked),
                          }))
                        }
                        aria-label="Select held charge"
                      />
                      <div>
                        <p className="text-sm font-medium">
                          {charge.patientDisplayName} | {charge.cpt}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {formatDate(charge.dateOfServiceUtcMs)} |{" "}
                          {(charge.holdCodes ?? []).map(plain).join(", ")}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {charge.therapistDisplayName} | POS{" "}
                          {charge.placeOfService ?? "-"} | ICD-10{" "}
                          {charge.icd10.join(", ") || "-"}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button asChild size="sm" variant="outline">
                        <Link
                          href={`/staff/billing/patients/${charge.patientId}`}
                        >
                          <Eye className="size-3.5" aria-hidden="true" />
                          Open
                        </Link>
                      </Button>
                      <EditDraftDialog
                        charge={charge}
                        clerkUserId={clerkUserId}
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => onRelease(charge._id)}
                        disabled={releasing === String(charge._id)}
                      >
                        <Unlock className="size-3.5" aria-hidden="true" />
                        {releasing === String(charge._id)
                          ? "Releasing..."
                          : "Release"}
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
