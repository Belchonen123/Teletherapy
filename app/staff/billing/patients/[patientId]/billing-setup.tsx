"use client";

import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "convex/react";
import { RefreshCw, Save } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";

function dollarsToCents(value: string) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, Math.round(parsed * 100)) : 0;
}

function centsToDollars(value?: number | null) {
  return typeof value === "number" ? (value / 100).toFixed(2) : "";
}

export function PatientBillingSetup({
  actorClerkUserId,
  devRole,
  patientId,
  appointmentId,
}: {
  actorClerkUserId: string;
  devRole?: AppRole;
  patientId: Id<"patients">;
  appointmentId?: Id<"appointments">;
}) {
  const setup = useQuery(api.claims.getPatientBillingSetupForStaff, {
    actorClerkUserId,
    devRole,
    patientId,
    appointmentId,
  });
  const createCharge = useMutation(api.claims.createDraftChargeFromAppointment);
  const editCharge = useMutation(api.claims.editDraftCharge);
  const saveInsurance = useMutation(api.claims.savePatientInsuranceForStaff);
  const [savingCharge, setSavingCharge] = useState(false);
  const [savingInsurance, setSavingInsurance] = useState(false);

  const primaryInsurance = setup?.insurance.find(
    (row) => row.coverageOrder === "primary",
  );

  const hydratedCharge = setup?.charge
    ? {
        cpt: setup.charge.cpt || "90834",
        modifiers: setup.charge.modifiers.join(", "),
        placeOfService: setup.charge.placeOfService || "10",
        icd10: setup.charge.icd10.join(", "),
        expected: centsToDollars(setup.charge.expectedReimbursementCents),
        patientOwes: centsToDollars(setup.charge.patientOwesCents),
      }
    : {
        cpt: "90834",
        modifiers: "95",
        placeOfService: "10",
        icd10: "F41.1",
        expected: "92.50",
        patientOwes: "0.00",
      };

  const hydratedInsurance = primaryInsurance
    ? {
        coverageStatus: primaryInsurance.coverageStatus,
        payer: primaryInsurance.payer || "",
        planName: primaryInsurance.planName || "",
        memberId: primaryInsurance.memberId || "",
        groupNumber: primaryInsurance.groupNumber || "",
      }
    : {
        coverageStatus: "insured",
        payer: "Michigan Medicaid",
        planName: "",
        memberId: "",
        groupNumber: "",
      };

  async function submitCharge(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!setup?.appointment) return;
    const formData = new FormData(event.currentTarget);
    const value = (name: string) => String(formData.get(name) ?? "");
    setSavingCharge(true);
    try {
      let chargeId = setup.charge?.chargeId;
      if (!chargeId) {
        const result = await createCharge({
          actorClerkUserId,
          devRole,
          appointmentId: setup.appointment.appointmentId,
        });
        chargeId = result.chargeId;
      }
      await editCharge({
        actorClerkUserId,
        devRole,
        chargeId,
        cpt: value("cpt"),
        modifiers: value("modifiers")
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean),
        placeOfService: value("placeOfService"),
        icd10: value("icd10")
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean),
        expectedReimbursementCents: dollarsToCents(value("expected")),
        patientOwesCents: dollarsToCents(value("patientOwes")),
      });
      window.location.reload();
    } finally {
      setSavingCharge(false);
    }
  }

  async function submitInsurance(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const value = (name: string) => String(formData.get(name) ?? "");
    setSavingInsurance(true);
    try {
      await saveInsurance({
        actorClerkUserId,
        devRole,
        patientId,
        coverageOrder: "primary",
        coverageStatus: value("coverageStatus") as
          | "insured"
          | "self_pay"
          | "sliding_scale"
          | "no_insurance",
        payer: value("payer"),
        planName: value("planName"),
        memberId: value("memberId"),
        groupNumber: value("groupNumber"),
        eligibilityMockScenario: "auto",
      });
      window.location.reload();
    } finally {
      setSavingInsurance(false);
    }
  }

  if (setup === undefined) {
    return (
      <Card className="p-4 text-sm text-muted-foreground">
        Loading billing setup...
      </Card>
    );
  }

  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold">Billing setup</p>
          <p className="text-sm text-muted-foreground">
            Set the visit price and primary coverage before claims submission.
          </p>
        </div>
        {setup?.appointment ? (
          <Badge variant="secondary">
            {setup.appointment.status} | {setup.appointment.visitType}
          </Badge>
        ) : (
          <Badge variant="outline">No visit selected</Badge>
        )}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <form
          className="grid gap-3 rounded-md border p-3"
          onSubmit={submitCharge}
        >
          <div>
            <p className="text-sm font-medium">Visit charge</p>
            <p className="text-xs text-muted-foreground">
              Create or update the charge for the selected visit.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="CPT" name="cpt" value={hydratedCharge.cpt} />
            <Field
              label="Modifiers"
              name="modifiers"
              value={hydratedCharge.modifiers}
            />
            <Field
              label="POS"
              name="placeOfService"
              value={hydratedCharge.placeOfService}
            />
            <Field label="ICD-10" name="icd10" value={hydratedCharge.icd10} />
            <Field
              label="Expected price"
              name="expected"
              type="number"
              value={hydratedCharge.expected}
            />
            <Field
              label="Patient owes"
              name="patientOwes"
              type="number"
              value={hydratedCharge.patientOwes}
            />
          </div>
          <Button
            type="submit"
            disabled={savingCharge || !setup?.appointment?.canCreateCharge}
          >
            <RefreshCw className="size-4" aria-hidden="true" />
            {setup?.charge ? "Save charge" : "Create charge"}
          </Button>
        </form>

        <form
          className="grid gap-3 rounded-md border p-3"
          onSubmit={submitInsurance}
        >
          <div>
            <p className="text-sm font-medium">Primary insurance</p>
            <p className="text-xs text-muted-foreground">
              Store the payer details needed for eligibility and claims.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label>Coverage</Label>
              <select
                className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                name="coverageStatus"
                defaultValue={hydratedInsurance.coverageStatus}
              >
                <option value="insured">Insurance</option>
                <option value="self_pay">Self pay</option>
                <option value="sliding_scale">Sliding scale</option>
                <option value="no_insurance">No insurance</option>
              </select>
            </div>
            <Field label="Payer" name="payer" value={hydratedInsurance.payer} />
            <Field
              label="Plan name"
              name="planName"
              value={hydratedInsurance.planName}
            />
            <Field
              label="Member ID"
              name="memberId"
              value={hydratedInsurance.memberId}
            />
            <Field
              label="Group number"
              name="groupNumber"
              value={hydratedInsurance.groupNumber}
            />
          </div>
          <Button type="submit" disabled={savingInsurance}>
            <Save className="size-4" aria-hidden="true" />
            Save insurance
          </Button>
        </form>
      </div>
    </Card>
  );
}

function Field({
  label,
  name,
  value,
  type = "text",
}: {
  label: string;
  name: string;
  value: string;
  type?: string;
}) {
  return (
    <div className="grid gap-1.5">
      <Label>{label}</Label>
      <Input
        name={name}
        type={type}
        step={type === "number" ? "0.01" : undefined}
        defaultValue={value}
      />
    </div>
  );
}
