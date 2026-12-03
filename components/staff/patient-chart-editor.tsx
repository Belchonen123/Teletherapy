"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useMutation } from "convex/react";
import {
  Edit,
  FilePlus2,
  HeartPulse,
  ListPlus,
  UserRoundCheck,
} from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

type AppRole = "patient" | "therapist" | "supervisor" | "admin";

type PatientSnapshot = {
  displayName: string;
  dateOfBirth: string | null;
  phone: string | null;
  email: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  stateOfResidence: string | null;
  postalCode: string | null;
};

type TherapistOption = {
  therapistId: Id<"therapists">;
  displayName: string;
  email: string;
  credentials: string | null;
};

function Field({
  label,
  value,
  onChange,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
}) {
  return (
    <div className="grid gap-1.5">
      <Label>{label}</Label>
      <Input
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

export function PatientDemographicsEditor({
  clerkUserId,
  devRole,
  patientId,
  patient,
}: {
  clerkUserId: string;
  devRole?: AppRole;
  patientId: Id<"patients">;
  patient: PatientSnapshot;
}) {
  const router = useRouter();
  const update = useMutation(api.patientChart.updateDemographicsForStaff);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    displayName: patient.displayName,
    dateOfBirth: patient.dateOfBirth ?? "",
    phone: patient.phone ?? "",
    email: patient.email ?? "",
    addressLine1: patient.addressLine1 ?? "",
    addressLine2: patient.addressLine2 ?? "",
    city: patient.city ?? "",
    stateOfResidence: patient.stateOfResidence ?? "",
    postalCode: patient.postalCode ?? "",
  });

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      await update({
        actorClerkUserId: clerkUserId,
        devRole,
        patientId,
        ...form,
      });
      setOpen(false);
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Edit className="size-4" aria-hidden="true" />
          Edit patient info
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Edit patient information</DialogTitle>
          <DialogDescription>
            Update the demographic fields staff need for care coordination and
            billing.
          </DialogDescription>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={onSubmit}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Legal name"
              value={form.displayName}
              onChange={(displayName) => setForm({ ...form, displayName })}
            />
            <Field
              label="Date of birth"
              type="date"
              value={form.dateOfBirth}
              onChange={(dateOfBirth) => setForm({ ...form, dateOfBirth })}
            />
            <Field
              label="Phone"
              value={form.phone}
              onChange={(phone) => setForm({ ...form, phone })}
            />
            <Field
              label="Email"
              type="email"
              value={form.email}
              onChange={(email) => setForm({ ...form, email })}
            />
            <Field
              label="Address line 1"
              value={form.addressLine1}
              onChange={(addressLine1) => setForm({ ...form, addressLine1 })}
            />
            <Field
              label="Address line 2"
              value={form.addressLine2}
              onChange={(addressLine2) => setForm({ ...form, addressLine2 })}
            />
            <Field
              label="City"
              value={form.city}
              onChange={(city) => setForm({ ...form, city })}
            />
            <Field
              label="State"
              value={form.stateOfResidence}
              onChange={(stateOfResidence) =>
                setForm({ ...form, stateOfResidence })
              }
            />
            <Field
              label="ZIP"
              value={form.postalCode}
              onChange={(postalCode) => setForm({ ...form, postalCode })}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving..." : "Save changes"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function PatientAssignmentEditor({
  clerkUserId,
  devRole,
  patientId,
  therapists,
  currentTherapistId,
  allowUnassign,
}: {
  clerkUserId: string;
  devRole?: AppRole;
  patientId: Id<"patients">;
  therapists: TherapistOption[];
  currentTherapistId: Id<"therapists"> | null;
  allowUnassign: boolean;
}) {
  const router = useRouter();
  const updateAssignment = useMutation(
    api.patientChart.updateAssignmentForStaff,
  );
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [selectedTherapistId, setSelectedTherapistId] = useState(
    currentTherapistId ? String(currentTherapistId) : "",
  );

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      await updateAssignment({
        actorClerkUserId: clerkUserId,
        devRole,
        patientId,
        therapistId: selectedTherapistId
          ? (selectedTherapistId as Id<"therapists">)
          : undefined,
      });
      setOpen(false);
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          <UserRoundCheck className="size-4" aria-hidden="true" />
          Edit
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit assigned therapist</DialogTitle>
          <DialogDescription>
            Choose the clinician responsible for this patient panel.
          </DialogDescription>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={onSubmit}>
          <div className="grid gap-1.5">
            <Label>Assigned therapist</Label>
            <select
              className="h-10 rounded-md border border-input bg-background px-3 text-sm"
              value={selectedTherapistId}
              onChange={(event) => setSelectedTherapistId(event.target.value)}
            >
              {allowUnassign ? <option value="">Unassigned</option> : null}
              {therapists.map((therapist) => (
                <option
                  key={String(therapist.therapistId)}
                  value={String(therapist.therapistId)}
                >
                  {therapist.displayName}
                  {therapist.credentials ? `, ${therapist.credentials}` : ""}
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saving || !therapists.length}>
              {saving ? "Saving..." : "Save assignment"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ClinicalChartActions({
  clerkUserId,
  devRole,
  patientId,
}: {
  clerkUserId: string;
  devRole?: AppRole;
  patientId: Id<"patients">;
}) {
  const router = useRouter();
  const addDiagnosis = useMutation(api.patientChart.addDiagnosisForStaff);
  const addScreening = useMutation(api.patientChart.addScreeningForStaff);
  const createPlan = useMutation(api.patientChart.createTreatmentPlanForStaff);
  const [dialog, setDialog] = useState<
    "diagnosis" | "screening" | "plan" | null
  >(null);
  const [saving, setSaving] = useState(false);
  const [diagnosis, setDiagnosis] = useState({
    icd10Code: "F41.1",
    icd10Title: "Generalized anxiety disorder",
    axis: "primary",
    status: "active",
    onsetDate: "",
    rationale: "",
  });
  const [screening, setScreening] = useState({
    screeningType: "phq9",
    totalScore: "0",
    severity: "minimal",
    highRisk: false,
    interpretation: "",
  });
  const [plan, setPlan] = useState({
    title: "Treatment plan",
    summary: "",
  });

  async function submitDiagnosis(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      await addDiagnosis({
        actorClerkUserId: clerkUserId,
        devRole,
        patientId,
        icd10Code: diagnosis.icd10Code,
        icd10Title: diagnosis.icd10Title,
        axis: diagnosis.axis as "primary" | "secondary" | "tertiary",
        status: diagnosis.status as "active" | "ruled_out" | "resolved",
        onsetDate: diagnosis.onsetDate || undefined,
        rationale: diagnosis.rationale || undefined,
      });
      setDialog(null);
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  async function submitScreening(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      await addScreening({
        actorClerkUserId: clerkUserId,
        devRole,
        patientId,
        screeningType: screening.screeningType as "phq9" | "gad7" | "cssrs",
        totalScore: Number(screening.totalScore),
        severity: screening.severity as
          | "minimal"
          | "mild"
          | "moderate"
          | "moderately_severe"
          | "severe"
          | "low"
          | "high"
          | "imminent",
        highRisk: screening.highRisk,
        interpretation: screening.interpretation || undefined,
      });
      setDialog(null);
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  async function submitPlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      await createPlan({
        actorClerkUserId: clerkUserId,
        devRole,
        patientId,
        title: plan.title,
        summary: plan.summary || undefined,
      });
      setDialog(null);
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" onClick={() => setDialog("screening")}>
        <HeartPulse className="size-4" aria-hidden="true" />
        Add screening
      </Button>
      <Button variant="outline" onClick={() => setDialog("diagnosis")}>
        <ListPlus className="size-4" aria-hidden="true" />
        Add diagnosis
      </Button>
      <Button variant="outline" onClick={() => setDialog("plan")}>
        <FilePlus2 className="size-4" aria-hidden="true" />
        Add treatment plan
      </Button>

      <Dialog
        open={dialog === "diagnosis"}
        onOpenChange={(open) => setDialog(open ? "diagnosis" : null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add diagnosis</DialogTitle>
          </DialogHeader>
          <form className="grid gap-3" onSubmit={submitDiagnosis}>
            <Field
              label="ICD-10 code"
              value={diagnosis.icd10Code}
              onChange={(icd10Code) =>
                setDiagnosis({ ...diagnosis, icd10Code })
              }
            />
            <Field
              label="Diagnosis"
              value={diagnosis.icd10Title}
              onChange={(icd10Title) =>
                setDiagnosis({ ...diagnosis, icd10Title })
              }
            />
            <div className="grid gap-1.5">
              <Label>Axis</Label>
              <select
                className="h-9 rounded-md border bg-background px-3 text-sm"
                value={diagnosis.axis}
                onChange={(event) =>
                  setDiagnosis({ ...diagnosis, axis: event.target.value })
                }
              >
                <option value="primary">Primary</option>
                <option value="secondary">Secondary</option>
                <option value="tertiary">Tertiary</option>
              </select>
            </div>
            <Field
              label="Onset date"
              type="date"
              value={diagnosis.onsetDate}
              onChange={(onsetDate) =>
                setDiagnosis({ ...diagnosis, onsetDate })
              }
            />
            <div className="grid gap-1.5">
              <Label>Rationale</Label>
              <Textarea
                value={diagnosis.rationale}
                onChange={(event) =>
                  setDiagnosis({
                    ...diagnosis,
                    rationale: event.target.value,
                  })
                }
              />
            </div>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving..." : "Save diagnosis"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={dialog === "screening"}
        onOpenChange={(open) => setDialog(open ? "screening" : null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add screening result</DialogTitle>
          </DialogHeader>
          <form className="grid gap-3" onSubmit={submitScreening}>
            <div className="grid gap-1.5">
              <Label>Screening</Label>
              <select
                className="h-9 rounded-md border bg-background px-3 text-sm"
                value={screening.screeningType}
                onChange={(event) =>
                  setScreening({
                    ...screening,
                    screeningType: event.target.value,
                  })
                }
              >
                <option value="phq9">PHQ-9</option>
                <option value="gad7">GAD-7</option>
                <option value="cssrs">C-SSRS</option>
              </select>
            </div>
            <Field
              label="Total score"
              type="number"
              value={screening.totalScore}
              onChange={(totalScore) =>
                setScreening({ ...screening, totalScore })
              }
            />
            <div className="grid gap-1.5">
              <Label>Severity</Label>
              <select
                className="h-9 rounded-md border bg-background px-3 text-sm"
                value={screening.severity}
                onChange={(event) =>
                  setScreening({ ...screening, severity: event.target.value })
                }
              >
                <option value="minimal">Minimal</option>
                <option value="mild">Mild</option>
                <option value="moderate">Moderate</option>
                <option value="moderately_severe">Moderately severe</option>
                <option value="severe">Severe</option>
                <option value="low">Low</option>
                <option value="high">High</option>
                <option value="imminent">Imminent</option>
              </select>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={screening.highRisk}
                onChange={(event) =>
                  setScreening({
                    ...screening,
                    highRisk: event.target.checked,
                  })
                }
              />
              High risk
            </label>
            <div className="grid gap-1.5">
              <Label>Interpretation</Label>
              <Textarea
                value={screening.interpretation}
                onChange={(event) =>
                  setScreening({
                    ...screening,
                    interpretation: event.target.value,
                  })
                }
              />
            </div>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving..." : "Save screening"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={dialog === "plan"}
        onOpenChange={(open) => setDialog(open ? "plan" : null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add treatment plan</DialogTitle>
          </DialogHeader>
          <form className="grid gap-3" onSubmit={submitPlan}>
            <Field
              label="Title"
              value={plan.title}
              onChange={(title) => setPlan({ ...plan, title })}
            />
            <div className="grid gap-1.5">
              <Label>Summary</Label>
              <Textarea
                value={plan.summary}
                onChange={(event) =>
                  setPlan({ ...plan, summary: event.target.value })
                }
              />
            </div>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving..." : "Create plan"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
