"use client";

import { useEffect, useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { CheckCircle2, Loader2, Sparkles } from "lucide-react";

import type { Id } from "@/convex/_generated/dataModel";
import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

declare global {
  interface Window {
    posthog?: {
      capture: (
        eventName: string,
        properties?: Record<string, unknown>,
      ) => void;
    };
  }
}

type HandoffRow = {
  handoffId: string;
  status: "in_progress" | "completed";
  noteDrafted: boolean;
  billingCaptured: boolean;
  nextVisitScheduled: boolean;
  homeworkAssigned: boolean;
  recapSent: boolean;
  noteDraft: string;
  homework: string;
  billingCptCode: string;
  billingUnitsOrMinutes: number | null;
  recapDraft: string;
  recapFinal: string;
  cadence: "weekly" | "biweekly" | null;
  proposedRecurringId: string | null;
  startedAt: number;
  completedAt: number | null;
};

type HandoffData = {
  sessionId: Id<"sessions">;
  appointmentId: Id<"appointments">;
  patientId: Id<"patients">;
  therapistId: Id<"therapists">;
  sessionStartedAt: number | null;
  sessionEndedAt: number | null;
  scheduledStartsAt: number;
  scheduledEndsAt: number;
  visitType: "initial" | "individual" | "family" | "group";
  durationMinutes: number;
  suggestedBilling: { code: string; minutes: number };
  handoff: HandoffRow | null;
};

type Flags = {
  noteDrafted: boolean;
  billingCaptured: boolean;
  nextVisitScheduled: boolean;
  homeworkAssigned: boolean;
  recapSent: boolean;
};

function ChecklistRow({
  checked,
  onChange,
  label,
  required,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  required?: boolean;
}) {
  return (
    <div className="flex items-start gap-3 rounded-md border p-3">
      <Checkbox
        checked={checked}
        onCheckedChange={(v) => onChange(Boolean(v))}
      />
      <div className="min-w-0">
        <p className="text-sm font-medium">
          {label}{" "}
          {required ? (
            <Badge variant="secondary" className="ml-2 align-middle">
              Must-do
            </Badge>
          ) : null}
        </p>
      </div>
    </div>
  );
}

export function SessionHandoffClient({
  clerkUserId,
  appointmentId,
  initial,
}: {
  clerkUserId: string;
  appointmentId: Id<"appointments">;
  initial: HandoffData;
}) {
  const live = useQuery(api.handoff.getForAppointment, {
    actorClerkUserId: clerkUserId,
    appointmentId,
  });
  const data = live ?? initial;
  const cleanup = useQuery(api.handoff.cleanupFlagsForPatient, {
    actorClerkUserId: clerkUserId,
    patientId: data.patientId,
  });

  const start = useMutation(api.handoff.start);
  const save = useMutation(api.handoff.save);
  const generateRecap = useAction(api.handoff.generateRecapDraft);
  const sendRecap = useAction(api.handoff.sendRecapToPatient);
  const createProposal = useMutation(api.recurring.createProposalByTherapist);
  const homeworkLibrary = useQuery(api.homework.listLibrary, {
    actorClerkUserId: clerkUserId,
  });
  const assignHomework = useMutation(api.homework.assignToPatient);

  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  const [flags, setFlags] = useState<Flags>(() => ({
    noteDrafted: Boolean(data.handoff?.noteDrafted),
    billingCaptured: Boolean(data.handoff?.billingCaptured),
    nextVisitScheduled: Boolean(data.handoff?.nextVisitScheduled),
    homeworkAssigned: Boolean(data.handoff?.homeworkAssigned),
    recapSent: Boolean(data.handoff?.recapSent),
  }));

  const [noteDraft, setNoteDraft] = useState(data.handoff?.noteDraft ?? "");
  const [billingCode, setBillingCode] = useState(
    data.handoff?.billingCptCode ?? data.suggestedBilling.code ?? "",
  );
  const [billingMinutes, setBillingMinutes] = useState<number>(
    data.handoff?.billingUnitsOrMinutes ??
      data.suggestedBilling.minutes ??
      data.durationMinutes ??
      0,
  );
  const [homework, setHomework] = useState(data.handoff?.homework ?? "");
  const [homeworkTemplateKey, setHomeworkTemplateKey] =
    useState<string>("cbt_thought_record");
  const [homeworkDueDays, setHomeworkDueDays] = useState<number>(7);
  const [homeworkCadenceDays, setHomeworkCadenceDays] = useState<number>(2);
  const [cadence, setCadence] = useState<"weekly" | "biweekly">(
    data.handoff?.cadence ?? "weekly",
  );
  const [recapDraft, setRecapDraft] = useState(data.handoff?.recapDraft ?? "");
  const [recapFinal, setRecapFinal] = useState(data.handoff?.recapFinal ?? "");

  const mustReady = flags.noteDrafted && flags.billingCaptured;
  const completed = data.handoff?.status === "completed";

  useEffect(() => {
    // Ensure we have a handoff row.
    if (data.handoff) return;
    void start({ actorClerkUserId: clerkUserId, sessionId: data.sessionId });
  }, [data.handoff, start, clerkUserId, data.sessionId]);

  async function persist(markComplete: boolean) {
    setError(null);
    setSaving(true);
    try {
      await save({
        actorClerkUserId: clerkUserId,
        sessionId: data.sessionId,
        noteDraft,
        billingCptCode: billingCode,
        billingUnitsOrMinutes: billingMinutes,
        homework,
        cadence,
        proposedRecurringId: data.handoff?.proposedRecurringId ?? undefined,
        recapDraft,
        recapFinal,
        flags,
        markComplete,
      });
      setSavedAt(Date.now());
      if (markComplete) {
        const ended = data.sessionEndedAt ?? null;
        if (ended && typeof window !== "undefined") {
          const deltaMinutes = Math.max(0, (Date.now() - ended) / 60000);
          window.posthog?.capture("handoff_completed", {
            appointmentId: String(appointmentId),
            sessionId: String(data.sessionId),
            deltaMinutes,
          });
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  }

  async function proposeNextVisit() {
    setError(null);
    setBusy(true);
    try {
      // Propose a recurring pattern, patient confirms asynchronously.
      const ended = data.sessionEndedAt ?? data.scheduledEndsAt;
      const dt = new Date(ended);
      const weekday = dt.getDay(); // 0..6
      const hh = String(dt.getHours()).padStart(2, "0");
      const mm = String(dt.getMinutes()).padStart(2, "0");
      const timeLocal = `${hh}:${mm}`;
      const intervalWeeks = cadence === "weekly" ? 1 : 2;
      const result = await createProposal({
        actorClerkUserId: clerkUserId,
        patientId: data.patientId,
        therapistId: data.therapistId,
        timezone:
          Intl.DateTimeFormat().resolvedOptions().timeZone ??
          "America/New_York",
        weekday,
        timeLocal,
        weeks: 12,
        intervalWeeks,
        durationMinutes: 60,
        visitType: data.visitType === "initial" ? "individual" : data.visitType,
        modality: "telehealth",
        holidayPolicy: "offer_alternative",
        message: `Proposed after session handoff (${cadence}).`,
      });

      setFlags((f) => ({ ...f, nextVisitScheduled: true }));
      await save({
        actorClerkUserId: clerkUserId,
        sessionId: data.sessionId,
        noteDraft,
        billingCptCode: billingCode,
        billingUnitsOrMinutes: billingMinutes,
        homework,
        cadence,
        proposedRecurringId: result.proposalId,
        recapDraft,
        recapFinal,
        flags: { ...flags, nextVisitScheduled: true },
        markComplete: false,
      });
      setSavedAt(Date.now());
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not propose next visit.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function draftRecap() {
    setError(null);
    setBusy(true);
    try {
      const res = await generateRecap({
        actorClerkUserId: clerkUserId,
        sessionId: data.sessionId,
      });
      setRecapDraft(res.draft ?? "");
      if (!recapFinal) setRecapFinal(res.draft ?? "");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not draft recap.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      {cleanup ? (
        <div className="rounded-md border bg-card p-4">
          <p className="text-sm font-semibold">Cleanup</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Unfinished items from prior work that could affect care continuity.
          </p>
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            <Badge
              variant={cleanup.openClinicalAlerts ? "destructive" : "secondary"}
            >
              {cleanup.openClinicalAlerts} open clinical alert
              {cleanup.openClinicalAlerts === 1 ? "" : "s"}
            </Badge>
            <Badge variant={cleanup.overdueNotes ? "destructive" : "secondary"}>
              {cleanup.overdueNotes} overdue note
              {cleanup.overdueNotes === 1 ? "" : "s"}
            </Badge>
          </div>
        </div>
      ) : null}

      <div className="grid gap-3 md:grid-cols-2">
        <ChecklistRow
          checked={flags.noteDrafted}
          onChange={(v) => setFlags((f) => ({ ...f, noteDrafted: v }))}
          label="Draft notes"
          required
        />
        <ChecklistRow
          checked={flags.billingCaptured}
          onChange={(v) => setFlags((f) => ({ ...f, billingCaptured: v }))}
          label="Confirm billing"
          required
        />
        <ChecklistRow
          checked={flags.nextVisitScheduled}
          onChange={(v) => setFlags((f) => ({ ...f, nextVisitScheduled: v }))}
          label="Schedule next visit (proposal)"
        />
        <ChecklistRow
          checked={flags.homeworkAssigned}
          onChange={(v) => setFlags((f) => ({ ...f, homeworkAssigned: v }))}
          label="Assign homework"
        />
        <ChecklistRow
          checked={flags.recapSent}
          onChange={(v) => setFlags((f) => ({ ...f, recapSent: v }))}
          label="Send recap message"
        />
      </div>

      <div className="grid gap-4">
        <div className="rounded-md border p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold">Notes (must-do)</p>
            <p className="text-xs text-muted-foreground">
              Session length: {data.durationMinutes} min · Visit type:{" "}
              {data.visitType}
            </p>
          </div>
          <Textarea
            className="mt-3"
            rows={8}
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            placeholder="Write a brief progress note draft…"
          />
          <p className="mt-2 text-xs text-muted-foreground">
            Keep PHI out of screenshots and external tools.
          </p>
        </div>

        <div className="rounded-md border p-4">
          <p className="text-sm font-semibold">Billing (must-do)</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Suggested: {data.suggestedBilling.code} based on{" "}
            {data.durationMinutes} minutes. Confirm or adjust.
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <label className="text-xs font-medium" htmlFor="cpt">
                CPT code
              </label>
              <input
                id="cpt"
                value={billingCode}
                onChange={(e) => setBillingCode(e.target.value)}
                className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
            <div>
              <label className="text-xs font-medium" htmlFor="minutes">
                Minutes
              </label>
              <input
                id="minutes"
                type="number"
                min={0}
                value={billingMinutes}
                onChange={(e) => setBillingMinutes(Number(e.target.value))}
                className="mt-1 h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
          </div>
        </div>

        <div className="rounded-md border p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold">Next visit (optional)</p>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant={cadence === "weekly" ? "default" : "outline"}
                onClick={() => setCadence("weekly")}
              >
                Weekly
              </Button>
              <Button
                size="sm"
                variant={cadence === "biweekly" ? "default" : "outline"}
                onClick={() => setCadence("biweekly")}
              >
                Biweekly
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => void proposeNextVisit()}
              >
                {busy ? (
                  <Loader2
                    className="mr-2 size-4 animate-spin"
                    aria-hidden="true"
                  />
                ) : null}
                Create proposal
              </Button>
            </div>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Creates a patient-confirmed recurring series proposal based on
            today’s end time.
          </p>
        </div>

        <div className="rounded-md border p-4">
          <p className="text-sm font-semibold">Homework (optional)</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_120px_120px_auto] sm:items-end">
            <div className="grid gap-2">
              <Label htmlFor="homeworkTemplate">Library</Label>
              <select
                id="homeworkTemplate"
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                value={homeworkTemplateKey}
                onChange={(e) => setHomeworkTemplateKey(e.target.value)}
              >
                {(homeworkLibrary ?? []).map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="homeworkDueDays">Due (days)</Label>
              <Input
                id="homeworkDueDays"
                type="number"
                min={1}
                max={30}
                value={homeworkDueDays}
                onChange={(e) => setHomeworkDueDays(Number(e.target.value))}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="homeworkCadenceDays">Remind (days)</Label>
              <Input
                id="homeworkCadenceDays"
                type="number"
                min={1}
                max={14}
                value={homeworkCadenceDays}
                onChange={(e) => setHomeworkCadenceDays(Number(e.target.value))}
              />
            </div>
            <div>
              <Button
                size="sm"
                variant="outline"
                disabled={busy || !(homeworkLibrary ?? []).length}
                onClick={async () => {
                  setError(null);
                  setBusy(true);
                  try {
                    const dueAt =
                      Date.now() +
                      Math.max(1, homeworkDueDays) * 24 * 60 * 60 * 1000;
                    await assignHomework({
                      actorClerkUserId: clerkUserId,
                      patientId: data.patientId,
                      templateKey: homeworkTemplateKey,
                      dueAt,
                      reminderCadenceDays: Math.max(1, homeworkCadenceDays),
                      appointmentId: data.appointmentId,
                      sessionId: data.sessionId,
                    });
                    setFlags((f) => ({ ...f, homeworkAssigned: true }));
                    const selected = (homeworkLibrary ?? []).find(
                      (t) => t.key === homeworkTemplateKey,
                    );
                    if (selected && !homework.trim()) {
                      setHomework(`Assigned: ${selected.title}`);
                    }
                    setSavedAt(Date.now());
                  } catch (e) {
                    setError(
                      e instanceof Error
                        ? e.message
                        : "Could not assign homework.",
                    );
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {busy ? (
                  <Loader2
                    className="mr-2 size-4 animate-spin"
                    aria-hidden="true"
                  />
                ) : null}
                Assign
              </Button>
            </div>
          </div>
          <Textarea
            className="mt-3"
            rows={4}
            value={homework}
            onChange={(e) => setHomework(e.target.value)}
            placeholder="Assign a simple practice for the week…"
          />
        </div>

        <div className="rounded-md border p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold">Patient recap (optional)</p>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => void draftRecap()}
              >
                {busy ? (
                  <Loader2
                    className="mr-2 size-4 animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <Sparkles className="mr-2 size-4" aria-hidden="true" />
                )}
                Draft from transcript
              </Button>
              <Button
                size="sm"
                disabled={busy || !recapFinal.trim()}
                onClick={async () => {
                  setError(null);
                  setBusy(true);
                  try {
                    await sendRecap({
                      actorClerkUserId: clerkUserId,
                      sessionId: data.sessionId,
                      recapFinal,
                    });
                    setFlags((f) => ({ ...f, recapSent: true }));
                    setSavedAt(Date.now());
                  } catch (e) {
                    setError(
                      e instanceof Error ? e.message : "Could not send recap.",
                    );
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Send
              </Button>
            </div>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Review before sending.
          </p>
          <Textarea
            className="mt-3"
            rows={5}
            value={recapFinal}
            onChange={(e) => setRecapFinal(e.target.value)}
            placeholder="Short recap message…"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button
          disabled={saving}
          variant="outline"
          onClick={() => void persist(false)}
        >
          {saving ? (
            <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
          ) : null}
          Save progress
        </Button>
        <Button
          disabled={saving || completed || !mustReady}
          onClick={() => void persist(true)}
        >
          {saving ? (
            <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="mr-2 size-4" aria-hidden="true" />
          )}
          Complete handoff
        </Button>

        {savedAt ? (
          <span className="text-xs text-muted-foreground">
            Saved {new Date(savedAt).toLocaleTimeString()}
          </span>
        ) : null}
        {completed ? (
          <Badge className={cn("ml-auto", "bg-accent text-accent-foreground")}>
            Completed
          </Badge>
        ) : null}
      </div>

      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      {!mustReady ? (
        <p className="text-xs text-muted-foreground">
          To complete: check <span className="font-medium">Draft notes</span>{" "}
          and <span className="font-medium">Confirm billing</span>.
        </p>
      ) : null}
    </div>
  );
}
