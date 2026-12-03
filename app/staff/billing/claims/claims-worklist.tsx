"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  CheckCircle2,
  CreditCard,
  Eye,
  FileSearch,
  Plus,
  Search,
  ShieldAlert,
  XCircle,
} from "lucide-react";

import type { Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export type ClaimListRow = {
  _id: Id<"claims">;
  chargeIds: Id<"charges">[];
  status: string;
  clearinghouse: string;
  payerName?: string | null;
  payerCategory?: string | null;
  payerSequence?: string | null;
  submittedAt?: number | null;
  daysFromDosToSubmission?: number | null;
  rejectionReason?: string | null;
  externalClaimId?: string | null;
  patientId?: Id<"patients"> | null;
  patientDisplayName: string;
  therapistId?: Id<"therapists"> | null;
  therapistDisplayName: string;
  visitType?: string | null;
  modality?: string | null;
  earliestDosUtcMs?: number | null;
  latestDosUtcMs?: number | null;
  cpts: string[];
  modifiers: string[];
  placeOfService?: string | null;
  icd10: string[];
  expectedCents: number;
  paidCents: number;
  outstandingCents: number;
  chargeStatuses: string[];
};

function formatWhen(ms?: number | null) {
  if (!ms) return "-";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "2-digit",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(ms));
}

function formatDate(ms?: number | null) {
  if (!ms) return "-";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "2-digit",
    year: "numeric",
  }).format(new Date(ms));
}

function money(cents?: number | null) {
  return typeof cents === "number" ? `$${(cents / 100).toFixed(2)}` : "-";
}

function plain(value?: string | null) {
  return value?.replaceAll("_", " ") ?? "-";
}

function statusPresentation(status: string) {
  if (status.includes("rejected") || status === "denied") {
    return { Icon: XCircle, variant: "destructive" as const };
  }
  if (status.includes("accepted") || status === "paid") {
    return { Icon: CheckCircle2, variant: "outline" as const };
  }
  return { Icon: ShieldAlert, variant: "secondary" as const };
}

export function ClaimsWorklist({ claims }: { claims: ClaimListRow[] }) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [payer, setPayer] = useState("all");
  const [provider, setProvider] = useState("all");

  const statuses = useMemo(
    () => Array.from(new Set(claims.map((claim) => claim.status))).sort(),
    [claims],
  );
  const payers = useMemo(
    () =>
      Array.from(new Set(claims.map((claim) => claim.payerName ?? "Unknown")))
        .filter(Boolean)
        .sort(),
    [claims],
  );
  const providers = useMemo(
    () =>
      Array.from(new Set(claims.map((claim) => claim.therapistDisplayName)))
        .filter(Boolean)
        .sort(),
    [claims],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return claims.filter((claim) => {
      const matchesStatus = status === "all" || claim.status === status;
      const matchesPayer =
        payer === "all" || (claim.payerName ?? "Unknown") === payer;
      const matchesProvider =
        provider === "all" || claim.therapistDisplayName === provider;
      const haystack = [
        claim.patientDisplayName,
        claim.therapistDisplayName,
        claim.payerName,
        claim.payerCategory,
        claim.payerSequence,
        claim.externalClaimId,
        claim.status,
        claim.visitType,
        claim.modality,
        claim.placeOfService,
        formatDate(claim.earliestDosUtcMs),
        ...claim.cpts,
        ...claim.modifiers,
        ...claim.icd10,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return (
        matchesStatus &&
        matchesPayer &&
        matchesProvider &&
        (!q || haystack.includes(q))
      );
    });
  }, [claims, payer, provider, query, status]);

  const totals = useMemo(
    () =>
      filtered.reduce(
        (acc, claim) => {
          acc.expected += claim.expectedCents;
          acc.paid += claim.paidCents;
          acc.open += claim.outstandingCents;
          if (
            claim.status.includes("rejected") ||
            claim.status === "denied" ||
            (claim.daysFromDosToSubmission ?? 0) > 30
          ) {
            acc.needsWork += 1;
          }
          return acc;
        },
        { expected: 0, paid: 0, open: 0, needsWork: 0 },
      ),
    [filtered],
  );

  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Visible claims</p>
          <p className="mt-1 text-2xl font-semibold">{filtered.length}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Expected</p>
          <p className="mt-1 text-2xl font-semibold">
            {money(totals.expected)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Open balance</p>
          <p className="mt-1 text-2xl font-semibold">{money(totals.open)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Needs work</p>
          <p className="mt-1 text-2xl font-semibold">{totals.needsWork}</p>
        </Card>
      </div>

      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold">Claim worklist</p>
            <p className="text-xs text-muted-foreground">
              Search by visit date, patient, provider, payer, CPT, modifier,
              ICD-10, POS, status, or external claim ID.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild>
              <Link href="/staff/billing/scrub">
                <FileSearch className="mr-2 size-4" aria-hidden="true" />
                Submit new claim
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff/billing/drafts">
                <Plus className="mr-2 size-4" aria-hidden="true" />
                Add bill
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff/billing/post">
                <CreditCard className="mr-2 size-4" aria-hidden="true" />
                Post payment
              </Link>
            </Button>
          </div>
        </div>

        <div className="mt-4 grid gap-3 lg:grid-cols-[1.4fr_0.8fr_0.8fr_0.8fr]">
          <label className="relative block">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search visit, patient, doctor, CPT, POS, payer..."
              className="h-10 w-full rounded-md border border-border bg-background pl-8 pr-3 text-sm outline-none focus:ring-2 focus:ring-primary/30"
            />
          </label>
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            className="h-10 rounded-md border border-border bg-background px-3 text-sm"
          >
            <option value="all">All statuses</option>
            {statuses.map((item) => (
              <option key={item} value={item}>
                {plain(item)}
              </option>
            ))}
          </select>
          <select
            value={provider}
            onChange={(event) => setProvider(event.target.value)}
            className="h-10 rounded-md border border-border bg-background px-3 text-sm"
          >
            <option value="all">All providers</option>
            {providers.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
          <select
            value={payer}
            onChange={(event) => setPayer(event.target.value)}
            className="h-10 rounded-md border border-border bg-background px-3 text-sm"
          >
            <option value="all">All payers</option>
            {payers.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </div>

        <div className="mt-4 overflow-auto">
          <table className="w-full min-w-[1180px] border-separate border-spacing-0 text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-normal text-muted-foreground">
                <th className="border-b px-3 py-2 font-medium">Claim</th>
                <th className="border-b px-3 py-2 font-medium">Patient</th>
                <th className="border-b px-3 py-2 font-medium">Doctor</th>
                <th className="border-b px-3 py-2 font-medium">Visit</th>
                <th className="border-b px-3 py-2 font-medium">Coding</th>
                <th className="border-b px-3 py-2 font-medium">Payer</th>
                <th className="border-b px-3 py-2 font-medium">Money</th>
                <th className="border-b px-3 py-2 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((claim) => {
                const { Icon, variant } = statusPresentation(claim.status);
                return (
                  <tr key={String(claim._id)} className="align-top">
                    <td className="border-b px-3 py-3">
                      <div className="space-y-2">
                        <Badge variant={variant}>
                          <Icon
                            className="mr-1 inline-block size-3"
                            aria-hidden="true"
                          />
                          {plain(claim.status)}
                        </Badge>
                        <p className="text-xs text-muted-foreground">
                          External: {claim.externalClaimId ?? "-"}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Submitted {formatWhen(claim.submittedAt)}
                        </p>
                      </div>
                    </td>
                    <td className="border-b px-3 py-3">
                      <p className="font-medium">{claim.patientDisplayName}</p>
                      {claim.patientId ? (
                        <Button
                          asChild
                          size="sm"
                          variant="outline"
                          className="mt-2"
                        >
                          <Link
                            href={`/staff/billing/patients/${claim.patientId}`}
                          >
                            Ledger
                          </Link>
                        </Button>
                      ) : null}
                    </td>
                    <td className="border-b px-3 py-3">
                      <p className="font-medium">
                        {claim.therapistDisplayName}
                      </p>
                    </td>
                    <td className="border-b px-3 py-3">
                      <p>{formatDate(claim.earliestDosUtcMs)}</p>
                      {claim.latestDosUtcMs &&
                      claim.latestDosUtcMs !== claim.earliestDosUtcMs ? (
                        <p className="text-xs text-muted-foreground">
                          to {formatDate(claim.latestDosUtcMs)}
                        </p>
                      ) : null}
                      <p className="text-xs text-muted-foreground">
                        {[claim.visitType, claim.modality]
                          .filter(Boolean)
                          .join(" / ") || "visit not linked"}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        DOS to submit: {claim.daysFromDosToSubmission ?? "-"}d
                      </p>
                    </td>
                    <td className="border-b px-3 py-3">
                      <p>CPT {claim.cpts.join(", ") || "-"}</p>
                      <p className="text-xs text-muted-foreground">
                        POS {claim.placeOfService ?? "-"} | Mods{" "}
                        {claim.modifiers.join(", ") || "-"}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        ICD-10 {claim.icd10.join(", ") || "-"}
                      </p>
                    </td>
                    <td className="border-b px-3 py-3">
                      <p className="font-medium">
                        {claim.payerName ?? "Unknown"}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {plain(claim.payerCategory)} |{" "}
                        {plain(claim.payerSequence)}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {claim.clearinghouse}
                      </p>
                    </td>
                    <td className="border-b px-3 py-3">
                      <p className="font-semibold">
                        {money(claim.outstandingCents)}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Expected {money(claim.expectedCents)}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Paid {money(claim.paidCents)}
                      </p>
                    </td>
                    <td className="border-b px-3 py-3">
                      <div className="flex flex-wrap gap-2">
                        <Button asChild size="sm" variant="outline">
                          <Link href={`/staff/billing/claims/${claim._id}`}>
                            <Eye className="mr-2 size-4" aria-hidden="true" />
                            Open
                          </Link>
                        </Button>
                        <Button asChild size="sm" variant="outline">
                          <Link href="/staff/billing/scrub">Submit</Link>
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {filtered.length === 0 ? (
            <p className="p-3 text-sm text-muted-foreground">
              No claims match the current search and filters.
            </p>
          ) : null}
        </div>
      </Card>
    </div>
  );
}
