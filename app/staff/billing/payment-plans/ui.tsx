"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation } from "convex/react";
import { CheckCircle2, PauseCircle, PlayCircle, XCircle } from "lucide-react";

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

type PatientOption = {
  _id: Id<"patients">;
  displayName: string;
};

type PaymentPlan = {
  _id: Id<"paymentPlans">;
  patientDisplayName: string;
  status: "active" | "paused" | "completed" | "cancelled";
  totalCents: number;
  installmentCents: number;
  intervalDays: number;
  nextChargeAt?: number | null;
};

function centsFromDollars(value: string) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.round(parsed * 100));
}

function money(cents: number) {
  return `$${(cents / 100).toFixed(2)}`;
}

function formatDate(ms?: number | null) {
  if (!ms) return "-";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(ms));
}

export function PaymentPlansClient({
  clerkUserId,
  patients,
  plans,
}: {
  clerkUserId: string;
  patients: PatientOption[];
  plans: PaymentPlan[];
}) {
  const router = useRouter();
  const createPlan = useMutation(api.patientBilling.createPaymentPlanForStaff);
  const updatePlan = useMutation(api.patientBilling.updatePaymentPlanForStaff);
  const cancelPlan = useMutation(api.patientBilling.cancelPaymentPlanForStaff);
  const [patientId, setPatientId] = useState("");
  const [total, setTotal] = useState("");
  const [installment, setInstallment] = useState("");
  const [intervalDays, setIntervalDays] = useState("30");
  const [busy, setBusy] = useState(false);

  async function create() {
    if (!patientId) return;
    setBusy(true);
    try {
      await createPlan({
        actorClerkUserId: clerkUserId,
        patientId: patientId as Id<"patients">,
        totalCents: centsFromDollars(total),
        installmentCents: centsFromDollars(installment),
        intervalDays: Math.round(Number(intervalDays || "30")),
      });
      setTotal("");
      setInstallment("");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function setStatus(
    planId: Id<"paymentPlans">,
    status: "active" | "paused" | "cancelled",
  ) {
    if (status === "cancelled") {
      await cancelPlan({ actorClerkUserId: clerkUserId, paymentPlanId: planId });
    } else {
      await updatePlan({
        actorClerkUserId: clerkUserId,
        paymentPlanId: planId,
        status,
      });
    }
    router.refresh();
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[0.85fr_1.15fr]">
      <Card className="p-4">
        <p className="text-sm font-semibold">Create payment plan</p>
        <div className="mt-4 grid gap-3">
          <div className="grid gap-2">
            <Label>Patient</Label>
            <Select value={patientId} onValueChange={setPatientId}>
              <SelectTrigger>
                <SelectValue placeholder="Choose patient" />
              </SelectTrigger>
              <SelectContent>
                {patients.map((patient) => (
                  <SelectItem key={String(patient._id)} value={String(patient._id)}>
                    {patient.displayName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="total">Total</Label>
            <Input
              id="total"
              inputMode="decimal"
              value={total}
              onChange={(event) => setTotal(event.target.value)}
              placeholder="300.00"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="installment">Installment</Label>
            <Input
              id="installment"
              inputMode="decimal"
              value={installment}
              onChange={(event) => setInstallment(event.target.value)}
              placeholder="50.00"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="interval">Interval days</Label>
            <Input
              id="interval"
              inputMode="numeric"
              value={intervalDays}
              onChange={(event) => setIntervalDays(event.target.value)}
            />
          </div>
          <Button onClick={create} disabled={busy || !patientId || !total || !installment}>
            <CheckCircle2 className="size-4" aria-hidden="true" />
            Create plan
          </Button>
        </div>
      </Card>

      <Card className="p-4">
        <p className="text-sm font-semibold">Payment plans</p>
        <div className="mt-4 space-y-3">
          {plans.length === 0 ? (
            <p className="text-sm text-muted-foreground">No payment plans yet.</p>
          ) : (
            plans.map((plan) => (
              <div key={String(plan._id)} className="rounded-md border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="secondary">{plan.status}</Badge>
                    <span className="text-sm font-medium">
                      {plan.patientDisplayName}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {plan.status === "paused" ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setStatus(plan._id, "active")}
                      >
                        <PlayCircle className="size-4" aria-hidden="true" />
                        Resume
                      </Button>
                    ) : plan.status === "active" ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setStatus(plan._id, "paused")}
                      >
                        <PauseCircle className="size-4" aria-hidden="true" />
                        Pause
                      </Button>
                    ) : null}
                    {plan.status !== "cancelled" && plan.status !== "completed" ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setStatus(plan._id, "cancelled")}
                      >
                        <XCircle className="size-4" aria-hidden="true" />
                        Cancel
                      </Button>
                    ) : null}
                  </div>
                </div>
                <div className="mt-3 grid gap-2 text-sm sm:grid-cols-4">
                  <span>Total {money(plan.totalCents)}</span>
                  <span>Installment {money(plan.installmentCents)}</span>
                  <span>Every {plan.intervalDays}d</span>
                  <span>Next {formatDate(plan.nextChargeAt)}</span>
                </div>
              </div>
            ))
          )}
        </div>
      </Card>
    </div>
  );
}
