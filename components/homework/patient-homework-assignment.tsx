"use client";

import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Loader2, Sparkles } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

type HomeworkField = { id: string; label: string; placeholder?: string };
type Snapshot = {
  title?: string;
  description?: string;
  template?: { fields?: HomeworkField[] };
};

type Assignment = {
  _id: string;
  status: "not_started" | "started" | "completed";
  assignedAt: number;
  completedAt?: number;
  dueAt?: number;
  templateSnapshotJson: string;
  customTitle?: string;
  instructions?: string;
  aiSummaryStatus?: "pending" | "generated" | "failed" | undefined;
  aiSummary?: string;
};

type Entry = {
  kind: "response" | "journal" | "status_change";
  payloadJson: string;
  createdAt: number;
};

type LoadResponse =
  | { ok: true; result: { assignment: Assignment; entries: Entry[] } }
  | { error: string };

type ActionState = { loading: boolean; error?: string; success?: string };

function safeParseSnapshot(json: string): Snapshot {
  try {
    return JSON.parse(json) as Snapshot;
  } catch {
    return {};
  }
}

function latestResponses(entries: Entry[]) {
  const responseEntries = entries.filter((e) => e.kind === "response");
  const last = responseEntries[responseEntries.length - 1];
  if (!last) return new Map<string, string>();
  try {
    const payload = JSON.parse(last.payloadJson) as {
      responses?: Array<{ fieldId: string; value: string }>;
    };
    const map = new Map<string, string>();
    (payload.responses ?? []).forEach((r) => map.set(r.fieldId, r.value));
    return map;
  } catch {
    return new Map<string, string>();
  }
}

export function PatientHomeworkAssignment({
  assignmentId,
}: {
  assignmentId: string;
}) {
  const [loading, setLoading] = useState(true);
  const [assignment, setAssignment] = useState<Assignment | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [state, setState] = useState<ActionState>({ loading: false });
  const [journal, setJournal] = useState("");
  const [reflectivePrompt, setReflectivePrompt] = useState<string | null>(null);
  const [promptBusy, setPromptBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const resp = await fetch(`/api/homework/${assignmentId}`);
        const body = (await resp.json()) as LoadResponse;
        if (!resp.ok || "error" in body)
          throw new Error(
            body && "error" in body ? body.error : "Could not load.",
          );
        if (!cancelled) {
          setAssignment(body.result.assignment);
          setEntries(body.result.entries);
        }
      } catch (err) {
        if (!cancelled)
          setState({
            loading: false,
            error:
              err instanceof Error ? err.message : "Could not load homework.",
          });
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [assignmentId]);

  const snapshot = useMemo(
    () =>
      assignment ? safeParseSnapshot(assignment.templateSnapshotJson) : {},
    [assignment],
  );
  const title = assignment
    ? (assignment.customTitle ?? snapshot.title ?? "Homework")
    : "Homework";
  const fields = useMemo(() => snapshot.template?.fields ?? [], [snapshot]);

  const [values, setValues] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!entries.length) return;
    const map = latestResponses(entries);
    const obj: Record<string, string> = {};
    map.forEach((v, k) => {
      obj[k] = v;
    });
    setValues(obj);
  }, [entries]);

  const canEdit = assignment?.status !== "completed";

  async function post(action: "start" | "save" | "complete") {
    setState({ loading: true });
    try {
      const responses = fields.map((f) => ({
        fieldId: f.id,
        value: values[f.id] ?? "",
      }));
      const resp = await fetch(`/api/homework/${assignmentId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, responses, journalNote: journal }),
      });
      const body = (await resp.json()) as { ok?: boolean; error?: string };
      if (!resp.ok) throw new Error(body.error ?? "Request failed.");
      setJournal("");
      setState({
        loading: false,
        success: action === "complete" ? "Marked completed." : "Saved.",
      });
      // Reload
      const reload = await fetch(`/api/homework/${assignmentId}`);
      const rebody = (await reload.json()) as LoadResponse;
      if ("ok" in rebody && rebody.ok) {
        setAssignment(rebody.result.assignment);
        setEntries(rebody.result.entries);
      }
    } catch (err) {
      setState({
        loading: false,
        error: err instanceof Error ? err.message : "Request failed.",
      });
    }
  }

  async function generatePrompt() {
    setPromptBusy(true);
    try {
      const resp = await fetch("/api/homework/reflective-prompt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          responses: fields.map((f) => ({
            fieldId: f.id,
            value: values[f.id] ?? "",
          })),
        }),
      });
      const body = (await resp.json()) as { ok?: boolean; prompt?: string };
      setReflectivePrompt(body.prompt ?? null);
    } finally {
      setPromptBusy(false);
    }
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-background px-4 py-10 text-foreground sm:px-6">
        <div className="mx-auto max-w-3xl text-sm text-muted-foreground">
          Loading…
        </div>
      </main>
    );
  }

  if (!assignment) {
    return (
      <main className="min-h-screen bg-background px-4 py-10 text-foreground sm:px-6">
        <div className="mx-auto max-w-3xl text-sm text-muted-foreground">
          Homework not found.
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground sm:px-6">
      <section className="mx-auto max-w-3xl space-y-6">
        <div>
          <Badge variant="secondary" className="mb-3">
            Patient
          </Badge>
          <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Assigned {new Date(assignment.assignedAt).toLocaleDateString()}
            {assignment.dueAt
              ? ` · Due ${new Date(assignment.dueAt).toLocaleDateString()}`
              : ""}
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Worksheet</CardTitle>
            <CardDescription>
              {snapshot.description ?? assignment.instructions ?? ""}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {assignment.status === "completed" ? (
              <div className="rounded-lg border border-border bg-muted/40 p-4">
                <div className="flex items-start gap-3">
                  <CheckCircle2
                    className="mt-0.5 h-5 w-5 text-primary"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="text-sm font-medium">Completed</p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {assignment.completedAt
                        ? `Marked completed on ${new Date(assignment.completedAt).toLocaleString()}.`
                        : ""}
                    </p>
                  </div>
                </div>
              </div>
            ) : null}

            {fields.length ? (
              <div className="space-y-4">
                {fields.map((f) => (
                  <div key={f.id} className="grid gap-2">
                    <Label htmlFor={f.id}>{f.label}</Label>
                    <Textarea
                      id={f.id}
                      rows={3}
                      value={values[f.id] ?? ""}
                      disabled={!canEdit}
                      onChange={(e) =>
                        setValues((v) => ({ ...v, [f.id]: e.target.value }))
                      }
                      placeholder={f.placeholder}
                    />
                  </div>
                ))}
              </div>
            ) : (
              <div className="grid gap-2">
                <Label htmlFor="freeform">Notes</Label>
                <Textarea
                  id="freeform"
                  rows={6}
                  value={values.freeform ?? ""}
                  disabled={!canEdit}
                  onChange={(e) =>
                    setValues((v) => ({ ...v, freeform: e.target.value }))
                  }
                  placeholder="Write your notes here…"
                />
              </div>
            )}

            {canEdit ? (
              <div className="grid gap-2">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="journal">Journal (optional)</Label>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={promptBusy}
                    onClick={() => void generatePrompt()}
                  >
                    {promptBusy ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <Sparkles className="mr-2 h-4 w-4" />
                    )}
                    Reflective prompt
                  </Button>
                </div>
                {reflectivePrompt ? (
                  <div className="rounded-md border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
                    {reflectivePrompt}
                  </div>
                ) : null}
                <Textarea
                  id="journal"
                  rows={4}
                  value={journal}
                  onChange={(e) => setJournal(e.target.value)}
                  placeholder="Write anything you want your therapist to know…"
                />
              </div>
            ) : null}

            {state.error ? (
              <p className="text-sm text-destructive" role="alert">
                {state.error}
              </p>
            ) : null}
            {state.success ? (
              <p className="text-sm text-primary">{state.success}</p>
            ) : null}

            {canEdit ? (
              <div className="flex flex-col gap-2 sm:flex-row">
                {assignment.status === "not_started" ? (
                  <Button
                    variant="outline"
                    disabled={state.loading}
                    onClick={() => void post("start")}
                  >
                    {state.loading ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : null}
                    Start
                  </Button>
                ) : null}
                <Button
                  variant="outline"
                  disabled={state.loading}
                  onClick={() => void post("save")}
                >
                  {state.loading ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : null}
                  Save progress
                </Button>
                <Button
                  disabled={state.loading}
                  onClick={() => void post("complete")}
                >
                  {state.loading ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : null}
                  Mark completed
                </Button>
              </div>
            ) : null}
          </CardContent>
        </Card>

        {assignment.aiSummary ? (
          <Card>
            <CardHeader>
              <CardTitle>Therapist summary</CardTitle>
              <CardDescription>
                This summary is generated for your therapist to review.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <pre className="whitespace-pre-wrap text-sm text-muted-foreground">
                {assignment.aiSummary}
              </pre>
            </CardContent>
          </Card>
        ) : null}
      </section>
    </main>
  );
}
