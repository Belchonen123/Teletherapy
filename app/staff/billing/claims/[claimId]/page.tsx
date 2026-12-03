import Link from "next/link";
import { currentUser } from "@clerk/nextjs/server";
import { notFound, redirect } from "next/navigation";
import {
  CalendarClock,
  CheckCircle2,
  FileCode2,
  History,
  ReceiptText,
  ShieldAlert,
  UserRound,
} from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getConvexServerClient } from "@/lib/convex-server";
import { getCurrentRole, getDevRoleOverride } from "@/lib/auth/server";
import { isStaffRole } from "@/lib/auth/roles";
import { decryptField } from "@/lib/field-encryption";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import { ClaimActions } from "./actions";
import { MedicaidClaimReadiness } from "../medicaid-readiness";
import { OptumSandboxValidationButton } from "@/components/staff/billing/optum-sandbox-validation-button";
import {
  getClearinghouseConfig,
  getOptumSandboxReadiness,
} from "@/lib/clearinghouse/config";

function formatWhen(ms?: number | null) {
  if (!ms) return "-";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "2-digit",
    year: "numeric",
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

function formatMoney(cents?: number | null) {
  return typeof cents === "number" ? `$${(cents / 100).toFixed(2)}` : "-";
}

function prettyJson(value?: string | null) {
  if (!value) return "-";
  try {
    return JSON.stringify(JSON.parse(value), null, 2);
  } catch {
    return value;
  }
}

function safeDecryptField(value?: string | null) {
  try {
    return decryptField(value ?? undefined);
  } catch {
    return undefined;
  }
}

function formatAddress(parts: {
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  state?: string;
  postalCode?: string;
}) {
  const line1 = [parts.addressLine1, parts.addressLine2]
    .filter(Boolean)
    .join(" ");
  const cityStateZip = [
    [parts.city, parts.state].filter(Boolean).join(", "),
    parts.postalCode,
  ]
    .filter(Boolean)
    .join(" ");

  return [line1, cityStateZip].filter(Boolean).join("\n") || "-";
}

function CodeBlock({ value }: { value?: string | null }) {
  return (
    <pre className="max-h-[520px] overflow-auto rounded-md border bg-muted/40 p-3 text-xs leading-5 whitespace-pre-wrap">
      {value?.trim() ? value : "Not available."}
    </pre>
  );
}

type ClaimDetailRow = {
  _id: Id<"claims">;
  status: string;
  clearinghouse: string;
  payerName?: string | null;
  externalClaimId?: string | null;
  submittedAt?: number | null;
  daysFromDosToSubmission?: number | null;
  edi837p: string;
  edi277ca?: string | null;
  rejectionReason?: string | null;
  denialReasonText?: string | null;
  denialCodesJson?: string | null;
};

type ClaimChargeRow = {
  _id: Id<"charges">;
  patientId: Id<"patients">;
  therapistId: Id<"therapists">;
  dateOfServiceUtcMs: number;
  patientDisplayName: string;
  therapistDisplayName: string;
  cpt: string;
  modifiers: string[];
  placeOfService?: string | null;
  icd10: string[];
  expectedReimbursementCents?: number | null;
  status: string;
  visitType?: string | null;
  modality?: string | null;
  startsAt?: number | null;
  endsAt?: number | null;
};

type ClaimEventRow = {
  _id: Id<"claimEvents">;
  eventType: string;
  createdAt: number;
  actorClerkUserId: string;
  metadataJson?: string | null;
};

type ClearinghouseTransactionRow = {
  _id: Id<"clearinghouseTransactions">;
  vendor: string;
  mode: string;
  transactionType: string;
  responseStatus?: string | null;
  responsePreview?: string | null;
  externalTransactionId?: string | null;
  payloadHash: string;
  createdAt: number;
};

type ClaimAppealRow = {
  _id: Id<"appeals">;
  status: string;
  category?: string | null;
  denialReasonText?: string | null;
  timelyFilingDeadlineIso?: string | null;
  filedAt?: number | null;
  decidedAt?: number | null;
  draftGeneratedAt?: number | null;
};

type PaymentPostingRow = {
  _id: Id<"chargePaymentPostings">;
  chargeId: Id<"charges">;
  source?: "era" | "manual" | null;
  paidCents: number;
  adjustmentCents?: number | null;
  patientResponsibilityCents?: number | null;
  writeOffCents?: number | null;
  denialCodesJson?: string | null;
  note?: string | null;
  postedAt: number;
  cpt?: string | null;
  chargeStatus?: string | null;
  dateOfServiceUtcMs?: number | null;
};

type ClaimContext = {
  patient: {
    _id: Id<"patients">;
    displayName: string;
    status: string;
    dateOfBirth?: string | null;
    email?: string | null;
    phone?: string | null;
    encryptedDateOfBirth?: string | null;
    encryptedEmail?: string | null;
    encryptedPhone?: string | null;
    encryptedAddressLine1?: string | null;
    encryptedAddressLine2?: string | null;
    encryptedCity?: string | null;
    encryptedStateOfResidence?: string | null;
    encryptedPostalCode?: string | null;
    isMinor?: boolean | null;
    financialDecisionAuthority?: string | null;
    registrationCompletedAt?: number | null;
  } | null;
  therapist: {
    _id: Id<"therapists">;
    displayName: string;
    credentials?: string | null;
    licenseType?: string | null;
    licenseNumber?: string | null;
    npiNumber?: string | null;
    taxonomyCode?: string | null;
  } | null;
  appointment: {
    _id: Id<"appointments">;
    status: string;
    startsAt: number;
    endsAt: number;
    durationMinutes?: number | null;
    modality?: string | null;
    visitType: string;
    copayCents?: number | null;
    selfPayMode?: string | null;
    selfPayStandardFeeCents?: number | null;
    slidingScaleDiscountCents?: number | null;
  } | null;
  session: {
    _id: Id<"sessions">;
    status: string;
    startedAt?: number | null;
    endedAt?: number | null;
    callMode?: string | null;
    patientJoinedAt?: number | null;
    therapistJoinedAt?: number | null;
    patientConsentedAt?: number | null;
    therapistConsentedAt?: number | null;
    transcriptionEnabled?: boolean | null;
    recordingActive?: boolean | null;
  } | null;
  insurance: Array<{
    _id: Id<"patientInsurance">;
    coverageStatus: string;
    coverageOrder: string;
    eligibilityMockScenario?: string | null;
    confirmedAt?: number | null;
    updatedAt: number;
    hasMemberId: boolean;
    hasGroupNumber: boolean;
    hasPlanName: boolean;
    hasPayer: boolean;
    ocrTextPreview?: string | null;
  }>;
  eligibilityChecks: Array<{
    _id: Id<"eligibilityChecks">;
    status: string;
    reasonCode?: string | null;
    reasonText?: string | null;
    copayCents?: number | null;
    coverageEndDateIso?: string | null;
    medicaidRedeterminationDateIso?: string | null;
    expiresAt: number;
    checkedAt: number;
    clearinghouse: string;
  }>;
  authorization: {
    _id: Id<"authorizations">;
    payerName: string;
    status: string;
    serviceTypes: string[];
    authorizedUnits: number;
    startDateIso: string;
    endDateIso: string;
    authorizationNumber?: string | null;
    denialReason?: string | null;
  } | null;
};

export default async function ClaimDetailPage(props: {
  params: Promise<{ claimId: string }>;
}) {
  const user = await currentUser();
  if (!user) redirect("/staff/sign-in");
  const role = await getCurrentRole();
  const devRole = await getDevRoleOverride();
  if (!role || !isStaffRole(role)) redirect("/account");

  const { claimId } = await props.params;
  const convex = getConvexServerClient();
  const [detail, clearinghouseTransactions] = await Promise.all([
    convex.query(api.claims.getClaimDetailForStaff, {
      actorClerkUserId: user.id,
      devRole,
      claimId: claimId as Id<"claims">,
    }),
    convex.query(api.clearinghouseTransactions.listForClaim, {
      actorClerkUserId: user.id,
      claimId: claimId as Id<"claims">,
      limit: 20,
    }),
  ]);

  if (!detail) notFound();

  const claim = detail.claim as ClaimDetailRow;
  const charges = detail.charges as ClaimChargeRow[];
  const events = detail.events as ClaimEventRow[];
  const appeal = detail.appeal as ClaimAppealRow | null;
  const paymentPostings = detail.paymentPostings as PaymentPostingRow[];
  const context = detail.context as ClaimContext;
  const transactions =
    clearinghouseTransactions as ClearinghouseTransactionRow[];
  const clearinghouseConfig = getClearinghouseConfig();
  const optumSandboxReadiness = getOptumSandboxReadiness();
  const optumSandboxEnabled =
    optumSandboxReadiness.ready && (role === "supervisor" || role === "admin");
  const totalExpected = charges.reduce(
    (sum, charge) => sum + (charge.expectedReimbursementCents ?? 0),
    0,
  );
  const totalPaid = paymentPostings.reduce(
    (sum, posting) => sum + posting.paidCents,
    0,
  );
  const totalAdjustments = paymentPostings.reduce(
    (sum, posting) =>
      sum +
      (posting.adjustmentCents ?? 0) +
      (posting.writeOffCents ?? 0),
    0,
  );
  const statusTone =
    claim.status.includes("rejected") || claim.status === "denied"
      ? ("destructive" as const)
      : claim.status.includes("accepted") || claim.status === "paid"
        ? ("outline" as const)
        : ("secondary" as const);
  const primaryCharge = charges[0] ?? null;
  const dosStart = charges.length
    ? Math.min(...charges.map((charge) => charge.dateOfServiceUtcMs))
    : null;
  const dosEnd = charges.length
    ? Math.max(...charges.map((charge) => charge.dateOfServiceUtcMs))
    : null;
  const uniqueCpts = Array.from(new Set(charges.map((charge) => charge.cpt)));
  const uniqueDiagnoses = Array.from(
    new Set(charges.flatMap((charge) => charge.icd10)),
  );
  const patientBillingProfile = context.patient
    ? {
        dob:
          safeDecryptField(context.patient.encryptedDateOfBirth) ??
          context.patient.dateOfBirth ??
          "-",
        email:
          safeDecryptField(context.patient.encryptedEmail) ??
          context.patient.email ??
          "-",
        phone:
          safeDecryptField(context.patient.encryptedPhone) ??
          context.patient.phone ??
          "-",
        address: formatAddress({
          addressLine1: safeDecryptField(
            context.patient.encryptedAddressLine1,
          ),
          addressLine2: safeDecryptField(
            context.patient.encryptedAddressLine2,
          ),
          city: safeDecryptField(context.patient.encryptedCity),
          state: safeDecryptField(context.patient.encryptedStateOfResidence),
          postalCode: safeDecryptField(context.patient.encryptedPostalCode),
        }),
        status: context.patient.status,
        minor: context.patient.isMinor ? "Yes" : "No",
        financialAuthority:
          context.patient.financialDecisionAuthority?.replaceAll("_", " ") ??
          "-",
        intakeComplete: formatWhen(context.patient.registrationCompletedAt),
      }
    : null;

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-7xl space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={statusTone}>
                {claim.status.replaceAll("_", " ")}
              </Badge>
              <Badge variant="outline">{claim.clearinghouse}</Badge>
              <Badge variant="outline">{claim.payerName ?? "Unknown payer"}</Badge>
            </div>
            <h1 className="text-2xl font-semibold tracking-tight">
              Claim detail
            </h1>
            <p className="text-sm text-muted-foreground">
              External ID: {claim.externalClaimId ?? "-"} | Control:{" "}
              {claim.externalClaimId ?? String(claim._id)}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <ClaimActions
              clerkUserId={user.id}
              claimId={claim._id}
              canResubmit={claim.status !== "voided"}
              canStartAppeal={
                claim.status === "denied" || claim.status === "rejected_by_payer"
              }
            />
            <OptumSandboxValidationButton
              claimId={claim._id}
              configured={optumSandboxReadiness.ready}
              disabled={!optumSandboxEnabled}
            />
            <Button asChild variant="outline">
              <Link href="/staff/billing/drafts">Drafts</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/staff/billing/claims">Claims</Link>
            </Button>
          </div>
        </div>

        {primaryCharge ? (
          <Card className="p-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <UserRound className="size-4 text-primary" aria-hidden="true" />
                  <p className="text-sm font-semibold">Patient information</p>
                  <Badge variant="secondary">
                    {primaryCharge.patientDisplayName}
                  </Badge>
                  <Badge variant="outline">
                    Therapist: {primaryCharge.therapistDisplayName}
                  </Badge>
                </div>
                <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <p className="text-xs text-muted-foreground">DOS</p>
                    <p className="font-medium">
                      {dosStart === dosEnd
                        ? formatDate(dosStart)
                        : `${formatDate(dosStart)} - ${formatDate(dosEnd)}`}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Visit</p>
                    <p className="font-medium">
                      {[primaryCharge.visitType, primaryCharge.modality]
                        .filter(Boolean)
                        .join(" / ") || "-"}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">CPT</p>
                    <p className="font-medium">{uniqueCpts.join(", ") || "-"}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">ICD-10</p>
                    <p className="font-medium">
                      {uniqueDiagnoses.slice(0, 4).join(", ") || "-"}
                      {uniqueDiagnoses.length > 4 ? " +" : ""}
                    </p>
                  </div>
                </div>
                {patientBillingProfile ? (
                  <div className="rounded-md border bg-muted/20 p-3">
                    <p className="text-xs font-semibold uppercase tracking-normal text-muted-foreground">
                      Billing profile
                    </p>
                    <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
                      <div>
                        <p className="text-xs text-muted-foreground">DOB</p>
                        <p className="font-medium">{patientBillingProfile.dob}</p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">Phone</p>
                        <p className="font-medium">
                          {patientBillingProfile.phone}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">Email</p>
                        <p className="font-medium break-words">
                          {patientBillingProfile.email}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">Status</p>
                        <p className="font-medium">
                          {patientBillingProfile.status}
                        </p>
                      </div>
                      <div className="sm:col-span-2">
                        <p className="text-xs text-muted-foreground">Address</p>
                        <p className="whitespace-pre-line font-medium">
                          {patientBillingProfile.address}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">Minor</p>
                        <p className="font-medium">
                          {patientBillingProfile.minor}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">
                          Financial authority
                        </p>
                        <p className="font-medium capitalize">
                          {patientBillingProfile.financialAuthority}
                        </p>
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button asChild size="sm" variant="outline">
                  <Link href={`/staff/patients/${primaryCharge.patientId}`}>
                    Open chart
                  </Link>
                </Button>
                <Button asChild size="sm" variant="outline">
                  <Link
                    href={`/staff/billing/patients/${primaryCharge.patientId}`}
                  >
                    Billing ledger
                  </Link>
                </Button>
              </div>
            </div>
          </Card>
        ) : null}

        <div className="grid gap-3 md:grid-cols-4">
          <Card className="p-4">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <ReceiptText className="size-4 text-primary" aria-hidden="true" />
              Charges
            </div>
            <p className="mt-2 text-2xl font-semibold">{charges.length}</p>
          </Card>
          <Card className="p-4">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <CheckCircle2 className="size-4 text-primary" aria-hidden="true" />
              Expected
            </div>
            <p className="mt-2 text-2xl font-semibold">
              {formatMoney(totalExpected)}
            </p>
          </Card>
          <Card className="p-4">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <CalendarClock className="size-4 text-primary" aria-hidden="true" />
              Submitted
            </div>
            <p className="mt-2 text-sm">{formatWhen(claim.submittedAt)}</p>
          </Card>
          <Card className="p-4">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <ShieldAlert className="size-4 text-primary" aria-hidden="true" />
              DOS to submit
            </div>
            <p className="mt-2 text-2xl font-semibold">
              {claim.daysFromDosToSubmission ?? "-"}d
            </p>
          </Card>
        </div>

        <Tabs defaultValue="charges">
          <TabsList className="flex-wrap">
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="charges">Charges</TabsTrigger>
            <TabsTrigger value="payer">Payer/Auth</TabsTrigger>
            <TabsTrigger value="session">Session</TabsTrigger>
            <TabsTrigger value="payments">Payments</TabsTrigger>
            <TabsTrigger value="appeal">Appeal</TabsTrigger>
            <TabsTrigger value="edi837">EDI 837P</TabsTrigger>
            <TabsTrigger value="edi277">EDI 277CA</TabsTrigger>
            <TabsTrigger value="clearinghouse">Clearinghouse</TabsTrigger>
            <TabsTrigger value="events">Events</TabsTrigger>
            <TabsTrigger value="notes">Notes</TabsTrigger>
            <TabsTrigger value="medicaid">Medicaid QA</TabsTrigger>
          </TabsList>

          <TabsContent value="overview">
            <div className="grid gap-5 lg:grid-cols-2">
              <Card className="p-4">
                <p className="text-sm font-semibold">Patient</p>
                {context.patient ? (
                  <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
                    <div>
                      <p className="text-xs text-muted-foreground">Name</p>
                      <p className="font-medium">{context.patient.displayName}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Status</p>
                      <p className="font-medium">{context.patient.status}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">DOB</p>
                      <p className="font-medium">
                        {patientBillingProfile?.dob ?? "-"}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Minor</p>
                      <p className="font-medium">
                        {context.patient.isMinor ? "Yes" : "No"}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Email</p>
                      <p className="font-medium break-words">
                        {patientBillingProfile?.email ?? "-"}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Phone</p>
                      <p className="font-medium">
                        {patientBillingProfile?.phone ?? "-"}
                      </p>
                    </div>
                    <div className="sm:col-span-2">
                      <p className="text-xs text-muted-foreground">Address</p>
                      <p className="whitespace-pre-line font-medium">
                        {patientBillingProfile?.address ?? "-"}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">
                        Financial authority
                      </p>
                      <p className="font-medium capitalize">
                        {patientBillingProfile?.financialAuthority ?? "-"}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">
                        Intake complete
                      </p>
                      <p className="font-medium">
                        {formatWhen(context.patient.registrationCompletedAt)}
                      </p>
                    </div>
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-muted-foreground">
                    No patient context found.
                  </p>
                )}
              </Card>

              <Card className="p-4">
                <p className="text-sm font-semibold">Rendering provider</p>
                {context.therapist ? (
                  <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
                    <div>
                      <p className="text-xs text-muted-foreground">Name</p>
                      <p className="font-medium">
                        {context.therapist.displayName}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Credentials</p>
                      <p className="font-medium">
                        {context.therapist.credentials ?? "-"}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">License</p>
                      <p className="font-medium">
                        {[context.therapist.licenseType, context.therapist.licenseNumber]
                          .filter(Boolean)
                          .join(" ") || "-"}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">NPI</p>
                      <p className="font-medium">
                        {context.therapist.npiNumber ?? "-"}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Taxonomy</p>
                      <p className="font-medium">
                        {context.therapist.taxonomyCode ?? "-"}
                      </p>
                    </div>
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-muted-foreground">
                    No provider context found.
                  </p>
                )}
              </Card>
            </div>
          </TabsContent>

          <TabsContent value="charges">
            <Card className="p-4">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[920px] border-separate border-spacing-0 text-sm">
                  <thead>
                    <tr className="text-left text-xs uppercase tracking-normal text-muted-foreground">
                      <th className="border-b px-3 py-2 font-medium">DOS</th>
                      <th className="border-b px-3 py-2 font-medium">Patient</th>
                      <th className="border-b px-3 py-2 font-medium">Therapist</th>
                      <th className="border-b px-3 py-2 font-medium">CPT</th>
                      <th className="border-b px-3 py-2 font-medium">Modifiers</th>
                      <th className="border-b px-3 py-2 font-medium">POS</th>
                      <th className="border-b px-3 py-2 font-medium">ICD-10</th>
                      <th className="border-b px-3 py-2 font-medium">Expected</th>
                      <th className="border-b px-3 py-2 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {charges.map((charge) => (
                      <tr key={String(charge._id)} className="align-top">
                        <td className="border-b px-3 py-3">
                          {formatDate(charge.dateOfServiceUtcMs)}
                        </td>
                        <td className="border-b px-3 py-3">
                          <div className="space-y-1">
                            <p className="font-medium">
                              {charge.patientDisplayName}
                            </p>
                            {patientBillingProfile ? (
                              <div className="text-xs leading-5 text-muted-foreground">
                                <p>DOB {patientBillingProfile.dob}</p>
                                <p>{patientBillingProfile.phone}</p>
                                <p className="whitespace-pre-line">
                                  {patientBillingProfile.address}
                                </p>
                              </div>
                            ) : null}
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
                          {charge.icd10.length ? charge.icd10.join(", ") : "-"}
                        </td>
                        <td className="border-b px-3 py-3">
                          {formatMoney(charge.expectedReimbursementCents)}
                        </td>
                        <td className="border-b px-3 py-3">
                          <Badge variant="secondary">{charge.status}</Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </TabsContent>

          <TabsContent value="payer">
            <div className="grid gap-5 lg:grid-cols-2">
              <Card className="p-4">
                <p className="text-sm font-semibold">Insurance records</p>
                {context.insurance.length === 0 ? (
                  <p className="mt-3 text-sm text-muted-foreground">
                    No insurance record found for this patient.
                  </p>
                ) : (
                  <div className="mt-3 space-y-3">
                    {context.insurance.map((row) => (
                      <div key={String(row._id)} className="rounded-md border p-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="secondary">{row.coverageOrder}</Badge>
                          <Badge variant="outline">{row.coverageStatus}</Badge>
                          <span className="text-xs text-muted-foreground">
                            Confirmed {formatWhen(row.confirmedAt)}
                          </span>
                        </div>
                        <div className="mt-3 grid gap-2 text-xs sm:grid-cols-2">
                          <span>Member ID on file: {row.hasMemberId ? "Yes" : "No"}</span>
                          <span>Group on file: {row.hasGroupNumber ? "Yes" : "No"}</span>
                          <span>Plan on file: {row.hasPlanName ? "Yes" : "No"}</span>
                          <span>Payer on file: {row.hasPayer ? "Yes" : "No"}</span>
                        </div>
                        {row.eligibilityMockScenario ? (
                          <p className="mt-2 text-xs text-muted-foreground">
                            Eligibility scenario: {row.eligibilityMockScenario}
                          </p>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card className="p-4">
                <p className="text-sm font-semibold">Eligibility checks</p>
                {context.eligibilityChecks.length === 0 ? (
                  <p className="mt-3 text-sm text-muted-foreground">
                    No eligibility check is attached or cached.
                  </p>
                ) : (
                  <div className="mt-3 space-y-3">
                    {context.eligibilityChecks.map((row) => (
                      <div key={String(row._id)} className="rounded-md border p-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="secondary">{row.status}</Badge>
                          <Badge variant="outline">{row.clearinghouse}</Badge>
                          <span className="text-xs text-muted-foreground">
                            Checked {formatWhen(row.checkedAt)}
                          </span>
                        </div>
                        <div className="mt-2 grid gap-2 text-xs sm:grid-cols-2">
                          <span>Reason: {row.reasonCode ?? "-"}</span>
                          <span>Copay: {formatMoney(row.copayCents)}</span>
                          <span>Coverage end: {row.coverageEndDateIso ?? "-"}</span>
                          <span>Expires: {formatWhen(row.expiresAt)}</span>
                        </div>
                        {row.reasonText ? (
                          <p className="mt-2 text-xs text-muted-foreground">
                            {row.reasonText}
                          </p>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card className="p-4 lg:col-span-2">
                <p className="text-sm font-semibold">Authorization</p>
                {context.authorization ? (
                  <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <p className="text-xs text-muted-foreground">Payer</p>
                      <p className="font-medium">{context.authorization.payerName}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Status</p>
                      <p className="font-medium">{context.authorization.status}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Auth #</p>
                      <p className="font-medium">
                        {context.authorization.authorizationNumber ?? "-"}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Units</p>
                      <p className="font-medium">
                        {context.authorization.authorizedUnits}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Dates</p>
                      <p className="font-medium">
                        {context.authorization.startDateIso} -{" "}
                        {context.authorization.endDateIso}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Services</p>
                      <p className="font-medium">
                        {context.authorization.serviceTypes.join(", ")}
                      </p>
                    </div>
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-muted-foreground">
                    No authorization is linked to this claim.
                  </p>
                )}
              </Card>
            </div>
          </TabsContent>

          <TabsContent value="session">
            <div className="grid gap-5 lg:grid-cols-2">
              <Card className="p-4">
                <p className="text-sm font-semibold">Appointment</p>
                {context.appointment ? (
                  <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
                    <div>
                      <p className="text-xs text-muted-foreground">Status</p>
                      <p className="font-medium">{context.appointment.status}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Visit</p>
                      <p className="font-medium">
                        {[context.appointment.visitType, context.appointment.modality]
                          .filter(Boolean)
                          .join(" / ") || "-"}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Start</p>
                      <p className="font-medium">
                        {formatWhen(context.appointment.startsAt)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">End</p>
                      <p className="font-medium">
                        {formatWhen(context.appointment.endsAt)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Duration</p>
                      <p className="font-medium">
                        {context.appointment.durationMinutes ?? "-"} min
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Copay</p>
                      <p className="font-medium">
                        {formatMoney(context.appointment.copayCents)}
                      </p>
                    </div>
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-muted-foreground">
                    No appointment context found.
                  </p>
                )}
              </Card>

              <Card className="p-4">
                <p className="text-sm font-semibold">Session</p>
                {context.session ? (
                  <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
                    <div>
                      <p className="text-xs text-muted-foreground">Status</p>
                      <p className="font-medium">{context.session.status}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Call mode</p>
                      <p className="font-medium">{context.session.callMode ?? "-"}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Started</p>
                      <p className="font-medium">
                        {formatWhen(context.session.startedAt)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Ended</p>
                      <p className="font-medium">
                        {formatWhen(context.session.endedAt)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Patient joined</p>
                      <p className="font-medium">
                        {formatWhen(context.session.patientJoinedAt)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Therapist joined</p>
                      <p className="font-medium">
                        {formatWhen(context.session.therapistJoinedAt)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Consent</p>
                      <p className="font-medium">
                        {context.session.patientConsentedAt &&
                        context.session.therapistConsentedAt
                          ? "Patient + therapist"
                          : "Incomplete"}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Transcription</p>
                      <p className="font-medium">
                        {context.session.transcriptionEnabled ? "Enabled" : "Off"}
                      </p>
                    </div>
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-muted-foreground">
                    No session context found.
                  </p>
                )}
              </Card>
            </div>
          </TabsContent>

          <TabsContent value="payments">
            <Card className="p-4">
              <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
                <Badge variant="outline">Paid {formatMoney(totalPaid)}</Badge>
                <Badge variant="outline">
                  Adjusted {formatMoney(totalAdjustments)}
                </Badge>
                <Button asChild size="sm" variant="outline">
                  <Link href="/staff/billing/post">Post payment</Link>
                </Button>
              </div>
              {paymentPostings.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No payment postings are attached to this claim yet.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[860px] border-separate border-spacing-0 text-sm">
                    <thead>
                      <tr className="text-left text-xs uppercase tracking-normal text-muted-foreground">
                        <th className="border-b px-3 py-2 font-medium">Posted</th>
                        <th className="border-b px-3 py-2 font-medium">Source</th>
                        <th className="border-b px-3 py-2 font-medium">CPT</th>
                        <th className="border-b px-3 py-2 font-medium">Paid</th>
                        <th className="border-b px-3 py-2 font-medium">Adjust</th>
                        <th className="border-b px-3 py-2 font-medium">Patient Resp</th>
                        <th className="border-b px-3 py-2 font-medium">Write-off</th>
                        <th className="border-b px-3 py-2 font-medium">Note</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paymentPostings.map((posting) => (
                        <tr key={String(posting._id)} className="align-top">
                          <td className="border-b px-3 py-3">
                            {formatWhen(posting.postedAt)}
                          </td>
                          <td className="border-b px-3 py-3">
                            <Badge variant="secondary">
                              {posting.source ?? "manual"}
                            </Badge>
                          </td>
                          <td className="border-b px-3 py-3">
                            {posting.cpt ?? "-"}
                          </td>
                          <td className="border-b px-3 py-3">
                            {formatMoney(posting.paidCents)}
                          </td>
                          <td className="border-b px-3 py-3">
                            {formatMoney(posting.adjustmentCents)}
                          </td>
                          <td className="border-b px-3 py-3">
                            {formatMoney(posting.patientResponsibilityCents)}
                          </td>
                          <td className="border-b px-3 py-3">
                            {formatMoney(posting.writeOffCents)}
                          </td>
                          <td className="border-b px-3 py-3">
                            {posting.note ?? "-"}
                            {posting.denialCodesJson ? (
                              <CodeBlock value={prettyJson(posting.denialCodesJson)} />
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </TabsContent>

          <TabsContent value="appeal">
            <Card className="space-y-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm font-semibold">Appeal status</p>
                <div className="flex flex-wrap gap-2">
                  <Button asChild size="sm" variant="outline">
                    <Link href={`/staff/billing/denials/${claim._id}`}>
                      Open appeal workflow
                    </Link>
                  </Button>
                  <Button asChild size="sm" variant="outline">
                    <Link href="/staff/billing/appeals">Appeals worklist</Link>
                  </Button>
                </div>
              </div>
              {appeal ? (
                <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-md border p-3">
                    <p className="text-xs text-muted-foreground">Status</p>
                    <Badge className="mt-2" variant="secondary">
                      {appeal.status.replaceAll("_", " ")}
                    </Badge>
                  </div>
                  <div className="rounded-md border p-3">
                    <p className="text-xs text-muted-foreground">Category</p>
                    <p className="mt-2 font-medium">
                      {appeal.category ?? "other"}
                    </p>
                  </div>
                  <div className="rounded-md border p-3">
                    <p className="text-xs text-muted-foreground">Deadline</p>
                    <p className="mt-2 font-medium">
                      {appeal.timelyFilingDeadlineIso ?? "-"}
                    </p>
                  </div>
                  <div className="rounded-md border p-3">
                    <p className="text-xs text-muted-foreground">Drafted</p>
                    <p className="mt-2 font-medium">
                      {formatWhen(appeal.draftGeneratedAt)}
                    </p>
                  </div>
                  <div className="rounded-md border p-3 sm:col-span-2 lg:col-span-4">
                    <p className="text-xs text-muted-foreground">
                      Denial reason
                    </p>
                    <p className="mt-2">
                      {appeal.denialReasonText ?? "No appeal denial text stored."}
                    </p>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  No appeal has been started for this claim yet.
                </p>
              )}
            </Card>
          </TabsContent>

          <TabsContent value="edi837">
            <Card className="space-y-3 p-4">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <FileCode2 className="size-4 text-primary" aria-hidden="true" />
                EDI 837P payload
              </div>
              <CodeBlock value={claim.edi837p} />
            </Card>
          </TabsContent>

          <TabsContent value="edi277">
            <Card className="space-y-3 p-4">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <FileCode2 className="size-4 text-primary" aria-hidden="true" />
                EDI 277CA acknowledgment
              </div>
              <CodeBlock value={claim.edi277ca ?? null} />
            </Card>
          </TabsContent>

          <TabsContent value="events">
            <Card className="p-4">
              <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
                <History className="size-4 text-primary" aria-hidden="true" />
                Claim events
              </div>
              {events.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No claim events recorded yet.
                </p>
              ) : (
                <div className="space-y-3">
                  {events.map((event) => (
                    <div key={String(event._id)} className="rounded-md border p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="secondary">{event.eventType}</Badge>
                        <span className="text-xs text-muted-foreground">
                          {formatWhen(event.createdAt)}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          Actor: {event.actorClerkUserId}
                        </span>
                      </div>
                      <CodeBlock value={prettyJson(event.metadataJson)} />
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </TabsContent>

          <TabsContent value="clearinghouse">
            <Card className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold">
                    Clearinghouse transactions
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Sandbox/test metadata only. Raw PHI payloads are not stored
                    here.
                  </p>
                </div>
                <Badge variant={optumSandboxEnabled ? "secondary" : "outline"}>
                  {clearinghouseConfig.mode.replaceAll("_", " ")}
                </Badge>
              </div>
              {transactions.length === 0 ? (
                <p className="mt-4 text-sm text-muted-foreground">
                  No clearinghouse transactions recorded for this claim.
                </p>
              ) : (
                <div className="mt-4 space-y-3">
                  {transactions.map((transaction) => (
                    <div key={transaction._id} className="rounded-md border p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline">{transaction.vendor}</Badge>
                        <Badge variant="secondary">
                          {transaction.transactionType}
                        </Badge>
                        <Badge variant="outline">
                          {transaction.responseStatus ?? "pending"}
                        </Badge>
                        <span className="text-xs text-muted-foreground">
                          {formatWhen(transaction.createdAt)}
                        </span>
                      </div>
                      <p className="mt-2 text-xs text-muted-foreground">
                        Trace: {transaction.externalTransactionId ?? "-"} |
                        Payload hash: {transaction.payloadHash.slice(0, 16)}
                      </p>
                      {transaction.responsePreview ? (
                        <pre className="mt-2 max-h-48 overflow-auto rounded-md bg-muted/40 p-2 text-xs whitespace-pre-wrap">
                          {prettyJson(transaction.responsePreview)}
                        </pre>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </TabsContent>

          <TabsContent value="notes">
            <Card className="space-y-3 p-4">
              <p className="text-sm font-semibold">Claim notes</p>
              {claim.rejectionReason || claim.denialReasonText ? (
                <div className="space-y-2 text-sm">
                  {claim.rejectionReason ? (
                    <p>
                      <span className="font-medium">Rejection:</span>{" "}
                      {claim.rejectionReason}
                    </p>
                  ) : null}
                  {claim.denialReasonText ? (
                    <p>
                      <span className="font-medium">Denial:</span>{" "}
                      {claim.denialReasonText}
                    </p>
                  ) : null}
                  {claim.denialCodesJson ? (
                    <CodeBlock value={prettyJson(claim.denialCodesJson)} />
                  ) : null}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  No payer notes, rejection text, or denial metadata are stored
                  for this claim yet.
                </p>
              )}
            </Card>
          </TabsContent>

          <TabsContent value="medicaid">
            <MedicaidClaimReadiness compact />
          </TabsContent>
        </Tabs>
      </section>
    </main>
  );
}
