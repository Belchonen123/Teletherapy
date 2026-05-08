"use client";

import { useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { CalendarPlus, Edit3, Loader2, Plus, Sparkles } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

type Item = {
  _id: string;
  patientId: string;
  status: "not_started" | "started" | "completed";
  assignedAt: number;
  completedAt?: number;
  dueAt?: number;
  templateKey?: string;
  customTitle?: string;
  instructions?: string;
  templateSnapshotJson: string;
  aiSummaryStatus?: string;
  aiSummary?: string;
};

function titleFromSnapshot(item: Item) {
  if (item.customTitle?.trim()) return item.customTitle.trim();
  try {
    const snap = JSON.parse(item.templateSnapshotJson) as { title?: string };
    return snap.title ?? "Homework";
  } catch {
    return "Homework";
  }
}

function toDateInput(value?: number) {
  if (!value) return "";
  return new Date(value).toISOString().slice(0, 10);
}

function fromDateInput(value: string) {
  if (!value) return undefined;
  const parsed = new Date(`${value}T12:00:00`);
  return Number.isFinite(parsed.getTime()) ? parsed.getTime() : undefined;
}

type FormMode =
  | { type: "create" }
  | { type: "edit"; item: Item; title: string };

export function StaffHomeworkPanel({
  clerkUserId,
  patientId,
  items,
}: {
  clerkUserId: string;
  patientId: Id<"patients">;
  items: Item[];
}) {
  const generate = useAction(api.homework.generateAiSummary);
  const assign = useMutation(api.homework.assignToPatient);
  const update = useMutation(api.homework.updateAssignmentForStaff);
  const templates = useQuery(api.homework.listLibrary, { actorClerkUserId: clerkUserId });
  const [busyId, setBusyId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<FormMode | null>(null);
  const [templateKey, setTemplateKey] = useState("mindfulness_3_minute_breathing_space");
  const [title, setTitle] = useState("");
  const [instructions, setInstructions] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [status, setStatus] = useState<Item["status"]>("not_started");

  function resetCreateForm() {
    setMode({ type: "create" });
    setTemplateKey(templates?.[0]?.key ?? "mindfulness_3_minute_breathing_space");
    setTitle("");
    setInstructions("");
    setDueDate("");
    setStatus("not_started");
    setError(null);
  }

  function openEdit(item: Item) {
    setMode({ type: "edit", item, title: titleFromSnapshot(item) });
    setTemplateKey(item.templateKey ?? "");
    setTitle(item.customTitle ?? titleFromSnapshot(item));
    setInstructions(item.instructions ?? "");
    setDueDate(toDateInput(item.dueAt));
    setStatus(item.status);
    setError(null);
  }

  async function saveForm() {
    setSaving(true);
    setError(null);
    try {
      if (mode?.type === "create") {
        await assign({
          actorClerkUserId: clerkUserId,
          patientId,
          templateKey: templateKey || undefined,
          customTitle: title || undefined,
          instructions: instructions || undefined,
          dueAt: fromDateInput(dueDate),
          reminderCadenceDays: 2,
        });
      } else if (mode?.type === "edit") {
        await update({
          actorClerkUserId: clerkUserId,
          assignmentId: mode.item._id as Id<"homeworkAssignments">,
          customTitle: title,
          instructions,
          dueAt: fromDateInput(dueDate),
          clearDueAt: !dueDate,
          status,
        });
      }
      setMode(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save homework.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm text-muted-foreground">
          {items.length} active assignment{items.length === 1 ? "" : "s"}
        </div>
        <Button onClick={resetCreateForm}>
          <Plus className="mr-2 size-4" aria-hidden="true" />
          Add homework
        </Button>
      </div>

      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      {mode ? (
        <div className="rounded-md border border-primary/30 bg-primary/5 p-4">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <p className="font-semibold">
                {mode.type === "create" ? "Add homework" : "Edit homework"}
              </p>
              <p className="text-sm text-muted-foreground">
                Assign a worksheet, due date, instructions, and current status.
              </p>
            </div>
            <Button variant="outline" onClick={() => setMode(null)}>
              Cancel
            </Button>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {mode.type === "create" ? (
              <div className="space-y-2">
                <Label htmlFor="homework-template">Template</Label>
                <select
                  id="homework-template"
                  value={templateKey}
                  onChange={(event) => setTemplateKey(event.target.value)}
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  {(templates ?? []).map((template) => (
                    <option key={template.key} value={template.key}>
                      {template.title}
                    </option>
                  ))}
                  <option value="">Custom blank assignment</option>
                </select>
              </div>
            ) : null}

            <div className="space-y-2">
              <Label htmlFor="homework-title">Title</Label>
              <Input
                id="homework-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="Breathing practice"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="homework-due">Due date</Label>
              <Input
                id="homework-due"
                type="date"
                value={dueDate}
                onChange={(event) => setDueDate(event.target.value)}
              />
            </div>

            {mode.type === "edit" ? (
              <div className="space-y-2">
                <Label htmlFor="homework-status">Status</Label>
                <select
                  id="homework-status"
                  value={status}
                  onChange={(event) =>
                    setStatus(event.target.value as Item["status"])
                  }
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="not_started">Not started</option>
                  <option value="started">Started</option>
                  <option value="completed">Completed</option>
                </select>
              </div>
            ) : null}

            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="homework-instructions">Instructions</Label>
              <Textarea
                id="homework-instructions"
                value={instructions}
                onChange={(event) => setInstructions(event.target.value)}
                placeholder="What should the patient do before the next session?"
                rows={4}
              />
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <Button onClick={() => void saveForm()} disabled={saving}>
              {saving ? (
                <Loader2
                  className="mr-2 size-4 animate-spin"
                  aria-hidden="true"
                />
              ) : (
                <CalendarPlus className="mr-2 size-4" aria-hidden="true" />
              )}
              {mode.type === "create" ? "Assign homework" : "Save changes"}
            </Button>
          </div>
        </div>
      ) : null}

      {!items.length ? (
        <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
          No homework assignments yet. Use Add homework to assign one.
        </p>
      ) : null}

      {items.map((item) => {
        const title = titleFromSnapshot(item);
        const completed = item.status === "completed";
        const canSummarize =
          completed &&
          (!item.aiSummary || item.aiSummaryStatus !== "generated");
        return (
          <div key={item._id} className="rounded-md border border-border p-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="truncate text-sm font-semibold">{title}</p>
                  <Badge variant="secondary">{item.status}</Badge>
                  {item.dueAt ? (
                    <span className="text-xs text-muted-foreground">
                      Due {new Date(item.dueAt).toLocaleDateString()}
                    </span>
                  ) : null}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Assigned {new Date(item.assignedAt).toLocaleDateString()}
                  {item.completedAt
                    ? ` · Completed ${new Date(item.completedAt).toLocaleDateString()}`
                    : ""}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <Button size="sm" variant="outline" onClick={() => openEdit(item)}>
                  <Edit3 className="mr-2 size-4" aria-hidden="true" />
                  Edit
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!canSummarize || busyId === item._id}
                  onClick={async () => {
                    setError(null);
                    setBusyId(item._id);
                    try {
                      await generate({
                        actorClerkUserId: clerkUserId,
                        assignmentId: item._id as Id<"homeworkAssignments">,
                      });
                    } catch (e) {
                      setError(
                        e instanceof Error ? e.message : "AI summary failed.",
                      );
                    } finally {
                      setBusyId(null);
                    }
                  }}
                >
                  {busyId === item._id ? (
                    <Loader2
                      className="mr-2 size-4 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <Sparkles className="mr-2 size-4" aria-hidden="true" />
                  )}
                  AI summary
                </Button>
              </div>
            </div>

            {item.aiSummary ? (
              <pre className="mt-3 whitespace-pre-wrap text-sm text-muted-foreground">
                {item.aiSummary}
              </pre>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
