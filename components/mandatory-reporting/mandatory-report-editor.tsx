"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Loader2, Printer, Send, ShieldAlert, Save } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  defaultFormForType,
  stateReportingTemplate,
  type MandatoryReportForm,
  type MandatoryReportType,
} from "@/lib/mandatory-reporting";

type ReportDoc = {
  _id: string;
  patientId: string;
  therapistId: string;
  state: string;
  reportType: MandatoryReportType;
  status: "initiated" | "draft" | "sent" | "closed";
  legalHold: boolean;
  formJson: string;
  contextJson?: string;
  recipientName?: string;
  recipientFax?: string;
  recipientPhone?: string;
  outcome?: string;
  pdfStorageId?: string;
  fileAssetId?: string;
  createdAt: number;
  updatedAt: number;
};

function safeParseForm(report: ReportDoc): MandatoryReportForm {
  try {
    return JSON.parse(report.formJson) as MandatoryReportForm;
  } catch {
    return defaultFormForType(report.reportType);
  }
}

function safeContext(contextJson: string | undefined) {
  try {
    const parsed = JSON.parse(contextJson ?? "{}") as {
      transcriptSnippets?: string[];
      priorNoteRefs?: string[];
      sessionId?: string | null;
    };
    return {
      transcriptSnippets: parsed.transcriptSnippets ?? [],
      priorNoteRefs: parsed.priorNoteRefs ?? [],
      sessionId: parsed.sessionId ?? null,
    };
  } catch {
    return {
      transcriptSnippets: [] as string[],
      priorNoteRefs: [] as string[],
      sessionId: null as string | null,
    };
  }
}

export function MandatoryReportEditor({
  clerkUserId,
  reportId,
  initial,
}: {
  clerkUserId: string;
  reportId: string;
  initial: ReportDoc;
}) {
  const live = useQuery(api.mandatoryReports.getForActor, {
    actorClerkUserId: clerkUserId,
    reportId: reportId as Id<"mandatoryReports">,
  }) as ReportDoc | null | undefined;
  const report = (live ?? initial) as ReportDoc;

  const updateDraft = useMutation(api.mandatoryReports.updateDraft);
  const markSent = useMutation(api.mandatoryReports.markSent);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  const [recipientName, setRecipientName] = useState(
    report.recipientName ?? "",
  );
  const [recipientFax, setRecipientFax] = useState(report.recipientFax ?? "");
  const [recipientPhone, setRecipientPhone] = useState(
    report.recipientPhone ?? "",
  );
  const [outcome, setOutcome] = useState(report.outcome ?? "");

  const [form, setForm] = useState<MandatoryReportForm>(() =>
    safeParseForm(report),
  );

  const ctx = useMemo(
    () => safeContext(report.contextJson),
    [report.contextJson],
  );
  const template = useMemo(
    () => stateReportingTemplate(report.state, report.reportType),
    [report.state, report.reportType],
  );

  async function save() {
    setError(null);
    setBusy(true);
    try {
      await updateDraft({
        actorClerkUserId: clerkUserId,
        reportId: report._id as Id<"mandatoryReports">,
        formJson: JSON.stringify(form),
        recipientName,
        recipientFax,
        recipientPhone,
      });
      setSavedAt(Date.now());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="secondary">{report.state}</Badge>
        <Badge variant={report.legalHold ? "destructive" : "secondary"}>
          Legal hold {report.legalHold ? "on" : "off"}
        </Badge>
        <Badge variant="outline">Status {report.status}</Badge>
      </div>

      <div className="rounded-md border border-border bg-muted/40 p-3 text-sm">
        <div className="flex items-start gap-2">
          <ShieldAlert className="mt-0.5 size-4" aria-hidden="true" />
          <div className="min-w-0">
            <p className="font-semibold">State template (placeholder)</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {template.recipientHint}
            </p>
            <p className="mt-2 text-xs text-muted-foreground">
              Required fields: {template.requiredFields.join(", ")}
            </p>
          </div>
        </div>
      </div>

      <div className="grid gap-4 rounded-md border p-4">
        <div className="grid gap-2">
          <Label htmlFor="basis">Basis for report</Label>
          <Textarea
            id="basis"
            rows={5}
            value={form.basis ?? ""}
            onChange={(e) => setForm((f) => ({ ...f, basis: e.target.value }))}
            placeholder="Document the facts that triggered the report…"
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-2">
            <Label htmlFor="incidentDateIso">Incident date (ISO)</Label>
            <Input
              id="incidentDateIso"
              value={form.incidentDateIso ?? ""}
              onChange={(e) =>
                setForm((f) => ({ ...f, incidentDateIso: e.target.value }))
              }
              placeholder="2026-05-07"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="incidentLocation">Incident location</Label>
            <Input
              id="incidentLocation"
              value={form.incidentLocation ?? ""}
              onChange={(e) =>
                setForm((f) => ({ ...f, incidentLocation: e.target.value }))
              }
              placeholder="City, facility, etc."
            />
          </div>
        </div>

        {report.reportType === "duty_to_warn" ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="threatenedPerson">Threatened person</Label>
              <Input
                id="threatenedPerson"
                value={form.threatenedPerson ?? ""}
                onChange={(e) =>
                  setForm((f) => ({ ...f, threatenedPerson: e.target.value }))
                }
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="threatDetails">Threat details</Label>
              <Input
                id="threatDetails"
                value={form.threatDetails ?? ""}
                onChange={(e) =>
                  setForm((f) => ({ ...f, threatDetails: e.target.value }))
                }
              />
            </div>
          </div>
        ) : (
          <div className="grid gap-2">
            <Label htmlFor="involvedParties">Involved parties</Label>
            <Input
              id="involvedParties"
              value={form.involvedParties ?? ""}
              onChange={(e) =>
                setForm((f) => ({ ...f, involvedParties: e.target.value }))
              }
            />
          </div>
        )}

        <div className="grid gap-2">
          <Label htmlFor="actionsTaken">Actions taken</Label>
          <Textarea
            id="actionsTaken"
            rows={3}
            value={form.actionsTaken ?? ""}
            onChange={(e) =>
              setForm((f) => ({ ...f, actionsTaken: e.target.value }))
            }
            placeholder="Safety planning, calls made, consults, etc."
          />
        </div>
      </div>

      <div className="grid gap-4 rounded-md border p-4">
        <div className="text-sm font-semibold">Recipient</div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="grid gap-2 sm:col-span-2">
            <Label htmlFor="recipientName">Agency / recipient</Label>
            <Input
              id="recipientName"
              value={recipientName}
              onChange={(e) => setRecipientName(e.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="recipientFax">Fax</Label>
            <Input
              id="recipientFax"
              value={recipientFax}
              onChange={(e) => setRecipientFax(e.target.value)}
            />
          </div>
        </div>
        <div className="grid gap-2 sm:max-w-xs">
          <Label htmlFor="recipientPhone">Phone</Label>
          <Input
            id="recipientPhone"
            value={recipientPhone}
            onChange={(e) => setRecipientPhone(e.target.value)}
          />
        </div>
      </div>

      <div className="rounded-md border p-4">
        <div className="text-sm font-semibold">Auto-pulled context</div>
        <p className="mt-2 text-xs text-muted-foreground">
          Transcript snippets:
        </p>
        <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
          {(ctx.transcriptSnippets.length
            ? ctx.transcriptSnippets
            : ["(none)"]
          ).map((s, i) => (
            <li key={i}>• {s}</li>
          ))}
        </ul>
        <p className="mt-4 text-xs text-muted-foreground">Prior notes:</p>
        <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
          {(ctx.priorNoteRefs.length ? ctx.priorNoteRefs : ["(none)"]).map(
            (s, i) => (
              <li key={i}>• {s}</li>
            ),
          )}
        </ul>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Button disabled={busy} variant="outline" onClick={() => void save()}>
          {busy ? (
            <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
          ) : (
            <Save className="mr-2 size-4" aria-hidden="true" />
          )}
          Save draft
        </Button>
        <Button asChild variant="outline" disabled={busy}>
          <a
            href={`/api/mandatory-report/pdf?reportId=${report._id}`}
            target="_blank"
            rel="noreferrer"
          >
            <Printer className="mr-2 size-4" aria-hidden="true" />
            Generate PDF
          </a>
        </Button>
        <Button
          disabled={busy}
          onClick={async () => {
            setError(null);
            setBusy(true);
            try {
              await markSent({
                actorClerkUserId: clerkUserId,
                reportId: report._id as Id<"mandatoryReports">,
                outcome: outcome.trim() ? outcome : undefined,
              });
              setSavedAt(Date.now());
            } catch (e) {
              setError(e instanceof Error ? e.message : "Could not mark sent.");
            } finally {
              setBusy(false);
            }
          }}
        >
          <Send className="mr-2 size-4" aria-hidden="true" />
          Mark sent
        </Button>
      </div>

      <div className="grid gap-2 rounded-md border p-4">
        <Label htmlFor="outcome">Outcome (optional)</Label>
        <Textarea
          id="outcome"
          rows={3}
          value={outcome}
          onChange={(e) => setOutcome(e.target.value)}
          placeholder="Agency response, case number, etc."
        />
      </div>

      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      {savedAt ? (
        <p className="text-xs text-muted-foreground">
          Saved {new Date(savedAt).toLocaleTimeString()}
        </p>
      ) : null}
    </div>
  );
}
