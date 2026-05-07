"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { CheckCircle2, Loader2, ShieldCheck } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { emptyFields, sectionLabel, templateLabel, type NoteTemplateType } from "@/lib/note-templates";

type NoteDTO = {
  noteId: Id<"notes">;
  sessionId: Id<"sessions">;
  appointmentId: Id<"appointments"> | null;
  patientId: Id<"patients">;
  patientDisplayName: string;
  therapistId: Id<"therapists">;
  template: NoteTemplateType;
  status: "draft" | "awaiting_supervisor_review" | "signed_final" | "void";
  version: number;
  fields: Record<string, string>;
  createdAt: number;
  updatedAt: number;
  signedAt: number | null;
};

function ageBadge(hours: number) {
  if (hours >= 72) return { label: "72h+", variant: "destructive" as const };
  if (hours >= 48) return { label: "48h+", variant: "secondary" as const };
  if (hours >= 24) return { label: "24h+", variant: "outline" as const };
  return { label: "<24h", variant: "outline" as const };
}

export function StructuredNoteEditor({ clerkUserId, initial }: { clerkUserId: string; initial: NoteDTO }) {
  const live = useQuery(api.structuredNotes.getNote, { actorClerkUserId: clerkUserId, noteId: initial.noteId });
  const note = (live ?? initial) as NoteDTO;

  const saveDraft = useMutation(api.structuredNotes.saveDraft);
  const requestReview = useMutation(api.structuredNotes.requestSupervisorReview);
  const signFinal = useMutation(api.structuredNotes.signFinal);
  const amend = useMutation(api.structuredNotes.amendSigned);

  const [template, setTemplate] = useState<NoteTemplateType>(note.template ?? "soap");
  const [fields, setFields] = useState<Record<string, string>>(() => ({ ...emptyFields(note.template ?? "soap"), ...(note.fields ?? {}) }));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  const ageHours = useMemo(() => (Date.now() - note.updatedAt) / 3600000, [note.updatedAt]);
  const badge = ageBadge(ageHours);

  const keys = useMemo(() => Object.keys(emptyFields(template)), [template]);

  async function doSave() {
    setErr(null);
    setBusy(true);
    try {
      await saveDraft({ actorClerkUserId: clerkUserId, noteId: note.noteId, template, fields });
      setSavedAt(Date.now());
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-card p-3">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Badge variant="secondary">{templateLabel(template)}</Badge>
          <Badge variant={badge.variant}>{badge.label}</Badge>
          <span>Status: {note.status.replaceAll("_", " ")}</span>
          <span>Version {note.version}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant={template === "soap" ? "default" : "outline"} onClick={() => setTemplate("soap")}>
            SOAP
          </Button>
          <Button size="sm" variant={template === "dap" ? "default" : "outline"} onClick={() => setTemplate("dap")}>
            DAP
          </Button>
          <Button size="sm" variant={template === "birp" ? "default" : "outline"} onClick={() => setTemplate("birp")}>
            BIRP
          </Button>
        </div>
      </div>

      <div className="grid gap-4">
        {keys.map((k) => (
          <div key={k} className="rounded-md border p-4">
            <p className="text-sm font-semibold">{sectionLabel(k)}</p>
            <Textarea
              className="mt-2"
              rows={5}
              value={fields[k] ?? ""}
              onChange={(e) => setFields((f) => ({ ...f, [k]: e.target.value }))}
              placeholder={`${sectionLabel(k)}…`}
            />
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={busy || note.status === "signed_final"} variant="outline" onClick={() => void doSave()}>
          {busy ? <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" /> : null}
          Save draft (new version)
        </Button>
        <Button
          disabled={busy || note.status !== "draft"}
          variant="outline"
          onClick={() => void requestReview({ actorClerkUserId: clerkUserId, noteId: note.noteId })}
        >
          <ShieldCheck className="mr-2 size-4" aria-hidden="true" />
          Request supervisor review
        </Button>
        <Button
          disabled={busy || note.status === "void" || !note.fields}
          onClick={() => void signFinal({ actorClerkUserId: clerkUserId, noteId: note.noteId })}
        >
          <CheckCircle2 className="mr-2 size-4" aria-hidden="true" />
          Sign final
        </Button>
        <Button
          disabled={busy || note.status !== "signed_final"}
          variant="outline"
          onClick={() => {
            const reason = window.prompt("Amendment reason (required):", "Correction / clarification");
            if (!reason) return;
            void amend({ actorClerkUserId: clerkUserId, noteId: note.noteId, reason, fields });
          }}
        >
          Amend signed note
        </Button>

        {savedAt ? <span className="text-xs text-muted-foreground">Saved {new Date(savedAt).toLocaleTimeString()}</span> : null}
      </div>

      {err ? (
        <p className={cn("text-sm", "text-destructive")} role="alert">
          {err}
        </p>
      ) : null}
    </div>
  );
}

