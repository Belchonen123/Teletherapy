"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useAction, useQuery } from "convex/react";
import {
  AlertTriangle,
  CalendarClock,
  ClipboardList,
  Edit3,
  FileText,
  Filter,
  HeartPulse,
  Loader2,
  Search,
  ShieldAlert,
  Sparkles,
  Video,
} from "lucide-react";
import type { ComponentType } from "react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type EventType =
  | "screening"
  | "note"
  | "treatment_plan"
  | "homework"
  | "crisis"
  | "appointment";

const allTypes: Array<{
  key: EventType;
  label: string;
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
}> = [
  { key: "screening", label: "Screenings", icon: HeartPulse },
  { key: "note", label: "Notes", icon: FileText },
  { key: "treatment_plan", label: "Treatment plan", icon: ClipboardList },
  { key: "homework", label: "Homework", icon: CalendarClock },
  { key: "crisis", label: "Crisis", icon: ShieldAlert },
  { key: "appointment", label: "Appointments", icon: Filter },
];

function sparkline(values: number[]) {
  if (!values.length) return "";
  const min = Math.min(...values);
  const max = Math.max(...values);
  const blocks = ["_", ".", ":", "-", "=", "+", "*", "#"];
  const span = max - min || 1;
  return values
    .map(
      (v) =>
        blocks[
          Math.min(
            blocks.length - 1,
            Math.floor(((v - min) / span) * (blocks.length - 1)),
          )
        ],
    )
    .join("");
}

function appointmentIdFromEvent(event: {
  id: string;
  type: EventType;
  meta?: Record<string, unknown>;
}) {
  if (event.type !== "appointment") return null;
  const metaId = event.meta?.appointmentId;
  if (typeof metaId === "string" && metaId.length > 0) return metaId;
  return event.id.startsWith("appt:") ? event.id.slice("appt:".length) : null;
}

export function StaffPatientTimeline({
  clerkUserId,
  patientId,
}: {
  clerkUserId: string;
  patientId: Id<"patients">;
}) {
  const [keyword, setKeyword] = useState("");
  const [types, setTypes] = useState<Set<EventType>>(
    () =>
      new Set<EventType>([
        "screening",
        "note",
        "treatment_plan",
        "homework",
        "crisis",
        "appointment",
      ]),
  );
  const [fromDays, setFromDays] = useState<number>(90);

  const from = useMemo(
    () => Date.now() - fromDays * 24 * 60 * 60 * 1000,
    [fromDays],
  );
  const includeTypes = useMemo(() => Array.from(types), [types]);

  const timeline = useQuery(api.patientTimeline.timelineForPatient, {
    actorClerkUserId: clerkUserId,
    patientId,
    from,
    includeTypes,
    keyword: keyword.trim() ? keyword : undefined,
  });

  const cachedSummary = useQuery(api.patientTimeline.getRecentSessionSummary, {
    actorClerkUserId: clerkUserId,
    patientId,
  });
  const generateSummary = useAction(
    api.patientTimeline.generateRecentSessionSummary,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const lastSeenWarn = useMemo(() => {
    const last = timeline?.lastSeenAt ?? null;
    if (!last)
      return {
        kind: "warn" as const,
        text: "No completed sessions recorded yet.",
      };
    const days = Math.floor((Date.now() - last) / (24 * 60 * 60 * 1000));
    if (days >= 30)
      return {
        kind: "danger" as const,
        text: `Patient has not been seen in ${days} days.`,
      };
    if (days >= 14)
      return {
        kind: "warn" as const,
        text: `Patient has not been seen in ${days} days.`,
      };
    return null;
  }, [timeline?.lastSeenAt]);

  const phqTrendText = useMemo(() => {
    const scores = (timeline?.phq9Trend ?? []).map((p) => p.score);
    if (!scores.length) return null;
    return `${sparkline(scores)}  (PHQ-9)`;
  }, [timeline?.phq9Trend]);

  const riskCount = useMemo(() => {
    const events = timeline?.events ?? [];
    const crisis = events.filter((e) => e.type === "crisis").length;
    const highPhq = (timeline?.phq9Trend ?? []).filter(
      (p) => p.score >= 15,
    ).length;
    return { crisis, highPhq };
  }, [timeline?.events, timeline?.phq9Trend]);

  const summaryText = useMemo(() => {
    if (!cachedSummary?.summaryJson) return null;
    try {
      const parsed = JSON.parse(cachedSummary.summaryJson) as {
        summary?: string;
      };
      return parsed.summary ?? null;
    } catch {
      return null;
    }
  }, [cachedSummary?.summaryJson]);

  return (
    <div className="space-y-5">
      {lastSeenWarn ? (
        <div
          className={cn(
            "rounded-md border p-3 text-sm",
            lastSeenWarn.kind === "danger"
              ? "border-destructive/40 bg-destructive/10 text-destructive"
              : "border-border bg-muted/40 text-muted-foreground",
          )}
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 size-4" aria-hidden="true" />
            <span>{lastSeenWarn.text}</span>
          </div>
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center justify-between gap-2">
              <span>Timeline</span>
              {phqTrendText ? (
                <span className="font-mono text-xs text-muted-foreground">
                  {phqTrendText}
                </span>
              ) : null}
            </CardTitle>
            <CardDescription>
              Filters run server-side; admin staff automatically get clinical
              redaction.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-col gap-3 md:flex-row md:items-end">
              <div className="grid flex-1 gap-2">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <Search className="size-4" aria-hidden="true" />
                  Keyword
                </div>
                <Input
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  placeholder="Search titles and details..."
                />
              </div>
              <div className="grid gap-2 md:w-44">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <Filter className="size-4" aria-hidden="true" />
                  Range
                </div>
                <Input
                  type="number"
                  min={7}
                  max={365}
                  value={fromDays}
                  onChange={(e) => setFromDays(Number(e.target.value))}
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {allTypes.map((t) => {
                const Icon = t.icon;
                const active = types.has(t.key);
                return (
                  <Button
                    key={t.key}
                    type="button"
                    size="sm"
                    variant={active ? "default" : "outline"}
                    onClick={() => {
                      setTypes((prev) => {
                        const next = new Set(prev);
                        if (next.has(t.key)) next.delete(t.key);
                        else next.add(t.key);
                        return next;
                      });
                    }}
                  >
                    <Icon className="mr-2 size-4" aria-hidden={true} />
                    {t.label}
                  </Button>
                );
              })}
            </div>

            {!timeline ? (
              <p className="text-sm text-muted-foreground">Loading...</p>
            ) : (
              <div className="space-y-3">
                {(timeline.events ?? []).map((e) => (
                  <div
                    key={e.id}
                    className="rounded-md border border-border p-4"
                  >
                    <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="secondary">{e.type}</Badge>
                          <p className="text-sm font-semibold">{e.title}</p>
                        </div>
                        {e.detail ? (
                          <p className="mt-2 text-sm leading-6 text-muted-foreground">
                            {e.detail}
                          </p>
                        ) : null}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {new Date(e.ts).toLocaleString()}
                      </div>
                    </div>
                    {appointmentIdFromEvent(e) ? (
                      <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-3">
                        <Button asChild size="sm">
                          <Link
                            href={`/staff/session/${appointmentIdFromEvent(e)}`}
                          >
                            <Video
                              className="mr-2 size-4"
                              aria-hidden="true"
                            />
                            Join visit
                          </Link>
                        </Button>
                        <Button asChild size="sm" variant="outline">
                          <Link
                            href={`/staff/appointments/${appointmentIdFromEvent(e)}/edit`}
                          >
                            <Edit3
                              className="mr-2 size-4"
                              aria-hidden="true"
                            />
                            Edit appointment
                          </Link>
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ))}
                {!timeline.events?.length ? (
                  <p className="text-sm text-muted-foreground">
                    No events in range.
                  </p>
                ) : null}
              </div>
            )}
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ShieldAlert className="size-5" aria-hidden="true" />
                Risk signals
              </CardTitle>
              <CardDescription>
                Quick visual cues from recent activity.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-sm text-muted-foreground">
              <div>Crisis events (range): {riskCount.crisis}</div>
              <div>
                PHQ-9 {">="} 15 (recent): {riskCount.highPhq}
              </div>
              {timeline?.canSeeClinicalNotes ? null : (
                <div className="rounded-md border border-border bg-muted/40 p-2 text-xs">
                  Clinical note contents are redacted for your role.
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2">
                  <Sparkles className="size-5" aria-hidden="true" />
                  Last 5 sessions
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={async () => {
                    setError(null);
                    setBusy(true);
                    try {
                      await generateSummary({
                        actorClerkUserId: clerkUserId,
                        patientId,
                      });
                    } catch (e) {
                      setError(
                        e instanceof Error
                          ? e.message
                          : "Could not generate summary.",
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
                  Refresh
                </Button>
              </CardTitle>
              <CardDescription>
                BAA-gated; uses Anthropic only if enabled.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {error ? (
                <p className="text-sm text-destructive" role="alert">
                  {error}
                </p>
              ) : null}
              {summaryText ? (
                <pre className="whitespace-pre-wrap text-sm text-muted-foreground">
                  {summaryText}
                </pre>
              ) : (
                <div className="text-sm text-muted-foreground">
                  No summary yet. Click Refresh to generate.
                </div>
              )}
              {!timeline?.canSeeClinicalNotes ? (
                <div className="mt-3 rounded-md border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
                  Summary is restricted to therapists and supervisors.
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ClipboardList className="size-5" aria-hidden="true" />
                Goal track
              </CardTitle>
              <CardDescription>
                Goal changes appear on the timeline as treatment_plan.
              </CardDescription>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              Use the treatment plan page to edit goals and statuses.
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Search className="size-5" aria-hidden="true" />
                Export records
              </CardTitle>
              <CardDescription>
                Requires patient consent (ROI) and staff permissions.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild variant="outline" className="w-full">
                <a
                  href={`/api/staff/patient-export?patientId=${String(patientId)}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Export JSON
                </a>
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
