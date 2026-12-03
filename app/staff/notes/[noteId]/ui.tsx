"use client";

import { useMemo, useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { CheckCircle2, Loader2, ShieldCheck } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  emptyFields,
  sectionLabel,
  templateLabel,
  type NoteTemplateType,
} from "@/lib/note-templates";
import { searchIcd10Mh } from "@/lib/icd10-mental-health";
import { AiDraftProvenance } from "@/components/staff/ai-draft-provenance";
import { ScribePanel } from "@/components/staff/scribe-panel";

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
  aiDraft: { model: string | null; promptVersion: string | null } | null;
  aiSnippets: Record<string, string[]>;
  reviewedSections: string[];
  requiredSections: readonly string[];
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

export function StructuredNoteEditor({
  clerkUserId,
  initial,
}: {
  clerkUserId: string;
  initial: NoteDTO;
}) {
  const live = useQuery(api.structuredNotes.getNote, {
    actorClerkUserId: clerkUserId,
    noteId: initial.noteId,
  });
  const note = (live ?? initial) as NoteDTO;
  const supervision = useQuery(api.supervision.getReviewForNote, {
    actorClerkUserId: clerkUserId,
    noteId: note.noteId,
  });

  const saveDraft = useMutation(api.structuredNotes.saveDraft);
  const requestReview = useMutation(
    api.structuredNotes.requestSupervisorReview,
  );
  const signFinal = useMutation(api.structuredNotes.signFinal);
  const amend = useMutation(api.structuredNotes.amendSigned);
  const markReviewed = useMutation(api.structuredNotes.markSectionReviewed);
  const generateAiDraft = useAction(api.structuredNotes.generateAIDraft);
  const suggestDx = useAction(api.diagnoses.suggestForNote);
  const acceptDx = useMutation(api.diagnoses.acceptSuggestion);
  const addDx = useMutation(api.diagnoses.addDiagnosis);

  const [template, setTemplate] = useState<NoteTemplateType>(
    note.template ?? "soap",
  );
  const [fields, setFields] = useState<Record<string, string>>(() => ({
    ...emptyFields(note.template ?? "soap"),
    ...(note.fields ?? {}),
  }));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [dxBusy, setDxBusy] = useState(false);
  const [dxSuggestions, setDxSuggestions] = useState<
    Array<{
      code: string;
      title: string;
      axis: "primary" | "secondary" | "tertiary";
      reasoning: string;
      evidence: string[];
      confidence: number;
    }>
  >([]);
  const [dxSuggestionId, setDxSuggestionId] = useState<string | null>(null);
  const [dxQuery, setDxQuery] = useState("");
  const [dxOverrideCode, setDxOverrideCode] = useState("");
  const [dxOverrideTitle, setDxOverrideTitle] = useState("");

  const ageHours = useMemo(
    () => (Date.now() - note.updatedAt) / 3600000,
    [note.updatedAt],
  );
  const badge = ageBadge(ageHours);

  const keys = useMemo(() => Object.keys(emptyFields(template)), [template]);
  const reviewed = useMemo(
    () => new Set(note.reviewedSections ?? []),
    [note.reviewedSections],
  );

  async function doSave() {
    setErr(null);
    setBusy(true);
    try {
      await saveDraft({
        actorClerkUserId: clerkUserId,
        noteId: note.noteId,
        template,
        fields,
      });
      setSavedAt(Date.now());
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {supervision?.status === "pending" ? (
        <div className="rounded-md border border-border bg-muted/40 p-3 text-sm">
          <p className="font-semibold">Awaiting supervisor sign-off</p>
          <p className="mt-1 text-xs text-muted-foreground">
            This note is pending supervision review before it can be finalized.
          </p>
          {supervision.supervisorComments ? (
            <div className="mt-3 rounded-md border border-border bg-background p-3">
              <p className="text-xs font-semibold text-muted-foreground">
                Supervisor comments
              </p>
              <p className="mt-2 whitespace-pre-wrap text-sm">
                {supervision.supervisorComments}
              </p>
            </div>
          ) : null}
        </div>
      ) : null}

      {supervision?.status === "rejected" ? (
        <div className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm">
          <p className="font-semibold text-destructive">Revisions requested</p>
          {supervision.supervisorComments ? (
            <p className="mt-2 whitespace-pre-wrap text-sm">
              {supervision.supervisorComments}
            </p>
          ) : (
            <p className="mt-2 text-sm">Supervisor requested revisions.</p>
          )}
        </div>
      ) : null}

      <ScribePanel
        clerkUserId={clerkUserId}
        noteId={note.noteId}
        disabled={busy || note.status === "signed_final"}
      />

      {note.aiDraft ? (
        <AiDraftProvenance
          model={note.aiDraft.model}
          promptVersion={note.aiDraft.promptVersion}
        />
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-card p-3">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Badge variant="secondary">{templateLabel(template)}</Badge>
          <Badge variant={badge.variant}>{badge.label}</Badge>
          <span>Status: {note.status.replaceAll("_", " ")}</span>
          <span>Version {note.version}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant={template === "soap" ? "default" : "outline"}
            onClick={() => setTemplate("soap")}
          >
            SOAP
          </Button>
          <Button
            size="sm"
            variant={template === "dap" ? "default" : "outline"}
            onClick={() => setTemplate("dap")}
          >
            DAP
          </Button>
          <Button
            size="sm"
            variant={template === "birp" ? "default" : "outline"}
            onClick={() => setTemplate("birp")}
          >
            BIRP
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy || note.status === "signed_final"}
            onClick={async () => {
              setErr(null);
              setBusy(true);
              try {
                await generateAiDraft({
                  actorClerkUserId: clerkUserId,
                  noteId: note.noteId,
                });
              } catch (e) {
                setErr(
                  e instanceof Error
                    ? e.message
                    : "Could not generate AI draft.",
                );
              } finally {
                setBusy(false);
              }
            }}
          >
            Generate AI draft
          </Button>
        </div>
      </div>

      <div className="grid gap-4">
        {keys.map((k) => (
          <div key={k} className="rounded-md border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold">{sectionLabel(k)}</p>
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={reviewed.has(k)}
                  onChange={(e) =>
                    void markReviewed({
                      actorClerkUserId: clerkUserId,
                      noteId: note.noteId,
                      section: k,
                      reviewed: e.target.checked,
                    })
                  }
                />
                Reviewed
              </label>
            </div>
            <Textarea
              className="mt-2"
              rows={5}
              value={fields[k] ?? ""}
              onChange={(e) =>
                setFields((f) => ({ ...f, [k]: e.target.value }))
              }
              placeholder={`${sectionLabel(k)}…`}
            />
            {note.aiDraft && note.aiSnippets?.[k]?.length ? (
              <div className="mt-3 rounded-md border bg-muted/30 p-3">
                <p className="text-xs font-semibold text-muted-foreground">
                  Source snippets
                </p>
                <div className="mt-2 space-y-2">
                  {note.aiSnippets[k].map((s, idx) => (
                    <p key={idx} className="text-xs text-muted-foreground">
                      “{s}”
                    </p>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ))}
      </div>

      <div className="rounded-md border p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-semibold">
            ICD-10 suggestions (confirm before attaching)
          </p>
          <Button
            size="sm"
            variant="outline"
            disabled={dxBusy}
            onClick={async () => {
              setErr(null);
              setDxBusy(true);
              try {
                const res = await suggestDx({
                  actorClerkUserId: clerkUserId,
                  noteId: note.noteId,
                });
                setDxSuggestions(res.suggestions ?? []);
                setDxSuggestionId(res.suggestionId ?? null);
              } catch (e) {
                setErr(
                  e instanceof Error
                    ? e.message
                    : "Could not generate diagnosis suggestions.",
                );
              } finally {
                setDxBusy(false);
              }
            }}
          >
            {dxBusy ? (
              <Loader2
                className="mr-2 size-4 animate-spin"
                aria-hidden="true"
              />
            ) : null}
            Suggest ICD-10
          </Button>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          Decision support only. Therapist must confirm. Rationale references
          note + screening context; avoid copying DSM text verbatim.
        </p>

        {dxSuggestions.length ? (
          <div className="mt-3 space-y-2">
            {dxSuggestions.slice(0, 3).map((s) => (
              <div key={s.code} className="rounded-md border bg-card p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">
                      {s.code} {s.title}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Axis: {s.axis} · Confidence{" "}
                      {Math.round(s.confidence * 100)}%
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!dxSuggestionId}
                    onClick={async () => {
                      if (!dxSuggestionId) return;
                      const onset = window.prompt(
                        "Onset date (YYYY-MM-DD, optional):",
                        "",
                      );
                      try {
                        await addDx({
                          actorClerkUserId: clerkUserId,
                          patientId: note.patientId,
                          axis: s.axis,
                          status: "active",
                          icd10Code: s.code,
                          icd10Title: s.title,
                          onsetDate: onset ? onset.trim() : undefined,
                          noteId: note.noteId,
                          sessionId: note.sessionId,
                          rationale: s.reasoning,
                        });
                        await acceptDx({
                          actorClerkUserId: clerkUserId,
                          suggestionId:
                            dxSuggestionId as unknown as Id<"diagnosisSuggestions">,
                          diagnosesJson: JSON.stringify([
                            { code: s.code, title: s.title, axis: s.axis },
                          ]),
                          overrideUsed: false,
                        });
                        window.posthog?.capture?.("dx_suggestion_accepted", {
                          code: s.code,
                        });
                      } catch (e) {
                        setErr(
                          e instanceof Error
                            ? e.message
                            : "Could not accept diagnosis.",
                        );
                      }
                    }}
                  >
                    Attach
                  </Button>
                </div>
                <p className="mt-2 text-xs">{s.reasoning}</p>
                {s.evidence?.length ? (
                  <div className="mt-2 space-y-1">
                    {s.evidence.map((e, idx) => (
                      <p key={idx} className="text-xs text-muted-foreground">
                        “{e}”
                      </p>
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}

        <div className="mt-4 rounded-md border bg-muted/20 p-3">
          <p className="text-xs font-semibold text-muted-foreground">
            Override / search codes
          </p>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <input
              value={dxQuery}
              onChange={(e) => setDxQuery(e.target.value)}
              placeholder="Search (code or title)…"
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <div className="flex gap-2">
              <input
                value={dxOverrideCode}
                onChange={(e) => setDxOverrideCode(e.target.value)}
                placeholder="Code"
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <input
                value={dxOverrideTitle}
                onChange={(e) => setDxOverrideTitle(e.target.value)}
                placeholder="Title"
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
          </div>

          {dxQuery.trim() ? (
            <div className="mt-2 max-h-40 overflow-auto rounded-md border bg-background">
              {searchIcd10Mh(dxQuery, 20).map((r) => (
                <button
                  key={r.code}
                  type="button"
                  className="w-full border-b px-3 py-2 text-left text-sm hover:bg-muted/40"
                  onClick={() => {
                    setDxOverrideCode(r.code);
                    setDxOverrideTitle(r.title);
                  }}
                >
                  <span className="font-medium">{r.code}</span>{" "}
                  <span className="text-muted-foreground">{r.title}</span>
                </button>
              ))}
            </div>
          ) : null}

          <div className="mt-2">
            <Button
              size="sm"
              variant="outline"
              disabled={!dxOverrideCode.trim() || !dxOverrideTitle.trim()}
              onClick={async () => {
                try {
                  await addDx({
                    actorClerkUserId: clerkUserId,
                    patientId: note.patientId,
                    axis: "primary",
                    status: "active",
                    icd10Code: dxOverrideCode,
                    icd10Title: dxOverrideTitle,
                    noteId: note.noteId,
                    sessionId: note.sessionId,
                    rationale: "Therapist override selection.",
                  });
                  if (dxSuggestionId) {
                    await acceptDx({
                      actorClerkUserId: clerkUserId,
                      suggestionId:
                        dxSuggestionId as unknown as Id<"diagnosisSuggestions">,
                      diagnosesJson: JSON.stringify([
                        {
                          code: dxOverrideCode,
                          title: dxOverrideTitle,
                          axis: "primary",
                        },
                      ]),
                      overrideUsed: true,
                    });
                  }
                  window.posthog?.capture?.("dx_override_attached", {
                    code: dxOverrideCode,
                  });
                } catch (e) {
                  setErr(
                    e instanceof Error
                      ? e.message
                      : "Could not attach override diagnosis.",
                  );
                }
              }}
            >
              Attach override
            </Button>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          disabled={busy || note.status === "signed_final"}
          variant="outline"
          onClick={() => void doSave()}
        >
          {busy ? (
            <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
          ) : null}
          Save draft (new version)
        </Button>
        <Button
          disabled={busy || note.status !== "draft"}
          variant="outline"
          onClick={() =>
            void requestReview({
              actorClerkUserId: clerkUserId,
              noteId: note.noteId,
            })
          }
        >
          <ShieldCheck className="mr-2 size-4" aria-hidden="true" />
          Request supervisor review
        </Button>
        <Button
          disabled={busy || note.status === "void" || !note.fields}
          onClick={() =>
            void signFinal({
              actorClerkUserId: clerkUserId,
              noteId: note.noteId,
            })
          }
        >
          <CheckCircle2 className="mr-2 size-4" aria-hidden="true" />
          Sign final
        </Button>
        <Button
          disabled={busy || note.status !== "signed_final"}
          variant="outline"
          onClick={() => {
            const reason = window.prompt(
              "Amendment reason (required):",
              "Correction / clarification",
            );
            if (!reason) return;
            void amend({
              actorClerkUserId: clerkUserId,
              noteId: note.noteId,
              reason,
              fields,
            });
          }}
        >
          Amend signed note
        </Button>

        {savedAt ? (
          <span className="text-xs text-muted-foreground">
            Saved {new Date(savedAt).toLocaleTimeString()}
          </span>
        ) : null}
      </div>

      {err ? (
        <p className={cn("text-sm", "text-destructive")} role="alert">
          {err}
        </p>
      ) : null}
    </div>
  );
}
