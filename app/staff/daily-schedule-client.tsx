"use client";

import { useEffect, useMemo, useState } from "react";
import { DateTime } from "luxon";
import { useMutation, useQuery } from "convex/react";
import {
  AlarmClock,
  CalendarClock,
  ClipboardPenLine,
  MessageSquareText,
  PlayCircle,
  ShieldAlert,
} from "lucide-react";
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";

type Schedule = NonNullable<{
  therapistId: Id<"therapists">;
  therapistTimezone: string;
  dayIso: string | null;
  appointments: Array<{
    appointmentId: Id<"appointments">;
    patientId: Id<"patients">;
    patientDisplayName: string;
    patientDateOfBirth: string | null;
    patientDemographicsMissing: boolean;
    startsAt: number;
    endsAt: number;
    visitType: "initial" | "individual" | "family" | "group";
    modality: "telehealth" | "in_person";
    runningLateAt: number | null;
    noShowProbability: number | null;
    noShowRisk: string;
    noShowRationale: string | null;
    pendingNotesForAppointment: number;
    authorizationId?: Id<"authorizations"> | null;
    authorizationNumber?: string | null;
    authorizationUnitsRemaining?: number | null;
    authorizationExpiringSoon?: boolean | null;
    authorizationEndsOn?: string | null;
  }>;
  totals: {
    totalSessions: number;
    billableMinutes: number;
    pendingNotesCount: number;
  };
}>;

type Appointment = Schedule["appointments"][number];

function visitColor(visitType: Appointment["visitType"], crisis: boolean) {
  if (crisis) return "bg-destructive/10 border-destructive/30 text-destructive";
  if (visitType === "initial")
    return "bg-emerald-50 border-emerald-200 text-emerald-900";
  if (visitType === "group")
    return "bg-purple-50 border-purple-200 text-purple-900";
  if (visitType === "family") return "bg-sky-50 border-sky-200 text-sky-900";
  return "bg-blue-50 border-blue-200 text-blue-900"; // individual
}

function formatLocalTime(utcMs: number, zone: string) {
  return DateTime.fromMillis(utcMs, { zone: "utc" })
    .setZone(zone)
    .toFormat("h:mm a");
}

function formatLocalRange(startUtcMs: number, endUtcMs: number, zone: string) {
  return `${formatLocalTime(startUtcMs, zone)}-${formatLocalTime(endUtcMs, zone)}`;
}

function visitLabel(visitType: Appointment["visitType"]) {
  return visitType.replaceAll("_", " ");
}

function minutesUntil(utcMs: number) {
  return Math.round((utcMs - Date.now()) / 60000);
}

function findNextUp(appointments: Appointment[]) {
  const now = Date.now();
  return appointments.find((a) => a.startsAt >= now) ?? null;
}

export function DailyScheduleClient({
  clerkUserId,
  initial,
  crisisPatientIds,
}: {
  clerkUserId: string;
  initial: Schedule;
  crisisPatientIds: string[];
}) {
  const schedule =
    (useQuery(api.staffSchedule.getDayForTherapist, {
      actorClerkUserId: clerkUserId,
      dayIso: initial.dayIso ?? undefined,
    }) as Schedule | null) ?? initial;

  const [selectedId, setSelectedId] = useState<Id<"appointments"> | null>(
    schedule.appointments[0]?.appointmentId ?? null,
  );
  const selected =
    schedule.appointments.find((a) => a.appointmentId === selectedId) ?? null;

  const prep = useQuery(
    api.staffSchedule.getPrepForAppointment,
    selectedId
      ? { actorClerkUserId: clerkUserId, appointmentId: selectedId }
      : "skip",
  );

  const waiting =
    useQuery(api.video.listWaitingForTherapist, {
      actorClerkUserId: clerkUserId,
    }) ?? [];
  const admitFromWaitingRoom = useMutation(api.video.admitFromWaitingRoom);

  const markRunningLate = useMutation(api.reminders.markRunningLate);
  const rescheduleWithinDay = useMutation(
    api.staffSchedule.rescheduleWithinDay,
  );

  const nextUp = useMemo(() => findNextUp(schedule.appointments), [schedule]);
  const [countdown, setCountdown] = useState<string>("");

  useEffect(() => {
    const t = setInterval(() => {
      if (!nextUp) {
        setCountdown("");
        return;
      }
      const mins = minutesUntil(nextUp.startsAt);
      if (mins <= 0) setCountdown("Starting now");
      else if (mins === 1) setCountdown("In 1 minute");
      else setCountdown(`In ${mins} minutes`);
    }, 1000);
    return () => clearInterval(t);
  }, [nextUp]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
  );

  const sortableIds = schedule.appointments.map((a) => a.appointmentId);

  async function onDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    const activeId = String(active?.id ?? "");
    const overId = String(over?.id ?? "");
    if (!activeId || !overId) return;
    if (activeId === overId) return;

    // Drag reorder within list => snap to the target item's start time.
    const dragged = schedule.appointments.find(
      (a) => String(a.appointmentId) === activeId,
    );
    const target = schedule.appointments.find(
      (a) => String(a.appointmentId) === overId,
    );
    if (!dragged || !target) return;

    try {
      await rescheduleWithinDay({
        actorClerkUserId: clerkUserId,
        appointmentId: dragged.appointmentId,
        newStartUtcMs: target.startsAt,
      });
      window.posthog?.capture?.("staff_drag_reschedule", {
        appointmentId: dragged.appointmentId,
        to: target.startsAt,
      });
    } catch (err) {
      // Swallow; server will reject conflicts.
      console.error(err);
    }
  }

  const billableHours =
    Math.round((schedule.totals.billableMinutes / 60) * 10) / 10;

  const [chimed, setChimed] = useState(false);
  useEffect(() => {
    if (!waiting.length) {
      setChimed(false);
      return;
    }
    if (chimed) return;

    // Subtle in-app chime (therapist can always mute system audio).
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as Window & { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = 660;
      gain.gain.value = 0.02;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      setTimeout(() => {
        try {
          osc.stop();
          ctx.close();
        } catch {}
      }, 180);
      setChimed(true);
    } catch {}
  }, [waiting.length, chimed]);

  return (
    <div className="mx-auto grid max-w-7xl gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="space-y-4">
        {waiting.length ? (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <PlayCircle className="size-5" aria-hidden="true" />
                Patients Waiting
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {waiting.map((w) => (
                <div
                  key={w.sessionId}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">
                      {w.patientDisplayName}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Scheduled:{" "}
                      {formatLocalTime(w.startsAt, schedule.therapistTimezone)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      onClick={() =>
                        void admitFromWaitingRoom({
                          actorClerkUserId: clerkUserId,
                          sessionId: w.sessionId,
                        })
                      }
                    >
                      Admit
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setSelectedId(w.appointmentId)}
                    >
                      Open
                    </Button>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        ) : null}

        <Card>
          <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <CalendarClock className="size-5" aria-hidden="true" />
                Today
              </CardTitle>
              <p className="mt-1 text-sm text-muted-foreground">
                {schedule.dayIso} · {schedule.therapistTimezone}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary">
                {schedule.totals.totalSessions} sessions
              </Badge>
              <Badge variant="secondary">{billableHours} billable hours</Badge>
              <Badge variant="secondary">
                {schedule.totals.pendingNotesCount} pending notes
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {nextUp ? (
              <div className="rounded-md border border-primary/20 bg-primary/5 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs text-muted-foreground">Next up</p>
                    <p className="truncate text-sm font-semibold">
                      {formatLocalTime(
                        nextUp.startsAt,
                        schedule.therapistTimezone,
                      )}{" "}
                      · {nextUp.patientDisplayName}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {countdown}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setSelectedId(nextUp.appointmentId)}
                  >
                    Open
                  </Button>
                </div>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                No more sessions today.
              </p>
            )}

            <Separator />

            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={onDragEnd}
            >
              <SortableContext
                items={sortableIds}
                strategy={verticalListSortingStrategy}
              >
                <div className="space-y-2">
                  {schedule.appointments.map((appt) => (
                    <ScheduleRow
                      key={appt.appointmentId}
                      appointment={appt}
                      zone={schedule.therapistTimezone}
                      selected={appt.appointmentId === selectedId}
                      crisis={crisisPatientIds.includes(String(appt.patientId))}
                      onSelect={() => setSelectedId(appt.appointmentId)}
                      onRunningLateToggle={async () => {
                        await markRunningLate({
                          actorClerkUserId: clerkUserId,
                          appointmentId: appt.appointmentId,
                          runningLate: !appt.runningLateAt,
                        });
                      }}
                    />
                  ))}
                </div>
              </SortableContext>
            </DndContext>
          </CardContent>
        </Card>
      </div>

      <aside className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <AlarmClock className="size-5" aria-hidden="true" />
              Pre-session prep
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {selected ? (
              <>
                <div className="space-y-1">
                  <p className="text-xs font-semibold uppercase text-muted-foreground">
                    Selected visit
                  </p>
                  <p className="text-sm font-semibold">
                    {selected.patientDisplayName}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatLocalRange(
                      selected.startsAt,
                      selected.endsAt,
                      schedule.therapistTimezone,
                    )}{" "}
                    | {visitLabel(selected.visitType)} |{" "}
                    {selected.modality === "in_person"
                      ? "In-person"
                      : "Telehealth"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Session: {String(selected.appointmentId)}
                  </p>
                  {selected.patientDemographicsMissing ? (
                    <div className="mt-2 rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
                      Patient demographics are incomplete. DOB{" "}
                      {selected.patientDateOfBirth ?? "not on file"} is the
                      available identifier until intake is completed.
                    </div>
                  ) : null}
                  <p className="text-xs text-muted-foreground">
                    {formatLocalTime(
                      selected.startsAt,
                      schedule.therapistTimezone,
                    )}{" "}
                    · {selected.visitType}
                  </p>
                  {selected.noShowRisk === "high" ? (
                    <div className="mt-2 rounded-md border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive">
                      High no-show risk
                      {typeof selected.noShowProbability === "number"
                        ? ` (${Math.round(selected.noShowProbability * 100)}%)`
                        : ""}
                      {selected.noShowRationale
                        ? ` - ${selected.noShowRationale}`
                        : ""}
                    </div>
                  ) : null}
                </div>

                <Separator />

                <div className="grid gap-2">
                  <p className="text-xs font-semibold text-muted-foreground">
                    Session links
                  </p>
                  <div className="rounded-md border border-border bg-muted/30 p-3 text-xs text-muted-foreground">
                    These links are for{" "}
                    <span className="font-semibold text-foreground">
                      {selected.patientDisplayName}
                    </span>{" "}
                    at{" "}
                    {formatLocalRange(
                      selected.startsAt,
                      selected.endsAt,
                      schedule.therapistTimezone,
                    )}
                    .
                  </div>
                  <div className="grid gap-2">
                    <Button asChild variant="outline" className="justify-start">
                      <a href={`/staff/session/${selected.appointmentId}`}>
                        <PlayCircle
                          className="mr-2 size-4"
                          aria-hidden="true"
                        />
                        Open therapist room
                      </a>
                    </Button>
                    <Button asChild variant="outline" className="justify-start">
                      <a href={`/patient/session/${selected.appointmentId}`}>
                        <PlayCircle
                          className="mr-2 size-4"
                          aria-hidden="true"
                        />
                        Patient waiting-room link
                      </a>
                    </Button>
                    <Button asChild variant="outline" className="justify-start">
                      <a href={`/staff/patients/${selected.patientId}`}>
                        <ClipboardPenLine
                          className="mr-2 size-4"
                          aria-hidden="true"
                        />
                        Open patient chart
                      </a>
                    </Button>
                    <Button asChild variant="outline" className="justify-start">
                      <a href={`/staff/notes`}>
                        <ClipboardPenLine
                          className="mr-2 size-4"
                          aria-hidden="true"
                        />
                        View notes
                      </a>
                    </Button>
                    <Button asChild variant="outline" className="justify-start">
                      <a href={`/staff/messages?patient=${selected.patientId}`}>
                        <MessageSquareText
                          className="mr-2 size-4"
                          aria-hidden="true"
                        />
                        Send message
                      </a>
                    </Button>
                  </div>
                </div>

                <Separator />

                <div className="space-y-3">
                  <div>
                    <p className="text-xs font-semibold text-muted-foreground">
                      Latest screenings
                    </p>
                    {prep?.latestScreenings?.length ? (
                      <div className="mt-2 grid gap-2">
                        {prep.latestScreenings.slice(0, 3).map((s) => (
                          <div
                            key={`${s.type}:${s.completedAt}`}
                            className="flex items-center justify-between text-sm"
                          >
                            <span className="capitalize">{s.type}</span>
                            <span className="text-muted-foreground">
                              {s.score} · {s.severity}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-2 text-sm text-muted-foreground">
                        No recent screenings.
                      </p>
                    )}
                  </div>

                  <div>
                    <p className="text-xs font-semibold text-muted-foreground">
                      Recent notes
                    </p>
                    {prep?.recentNotes?.length ? (
                      <div className="mt-2 grid gap-2">
                        {prep.recentNotes.slice(0, 3).map((n) => (
                          <div key={n.noteId} className="text-sm">
                            <span className="capitalize">
                              {n.status.replaceAll("_", " ")}
                            </span>
                            <span className="text-muted-foreground">
                              {" "}
                              · due{" "}
                              {DateTime.fromMillis(n.dueAt).toLocaleString(
                                DateTime.DATE_MED,
                              )}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-2 text-sm text-muted-foreground">
                        No notes on file yet.
                      </p>
                    )}
                  </div>

                  <div>
                    <p className="text-xs font-semibold text-muted-foreground">
                      Attendance pattern
                    </p>
                    <p className="mt-2 text-sm text-muted-foreground">
                      No-shows: {prep?.stats?.noShowCount ?? 0} · Late cancels:{" "}
                      {prep?.stats?.lateCancelCount ?? 0}
                    </p>
                  </div>

                  <div>
                    <p className="text-xs font-semibold text-muted-foreground">
                      Messages
                    </p>
                    <p className="mt-2 text-sm text-muted-foreground">
                      Messaging surface is coming next.
                    </p>
                  </div>

                  <div>
                    <p className="text-xs font-semibold text-muted-foreground">
                      Treatment goals
                    </p>
                    <p className="mt-2 text-sm text-muted-foreground">
                      Goals will appear here once captured.
                    </p>
                  </div>
                </div>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                Select an appointment to see prep info.
              </p>
            )}
          </CardContent>
        </Card>

        {selected?.noShowRisk === "high" ? (
          <Card className="border-destructive/30">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldAlert
                  className="size-4 text-destructive"
                  aria-hidden="true"
                />
                High-risk ops actions
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm text-muted-foreground">
              Extra reminders and optional front desk outreach will trigger
              automatically based on preferences and keys.
            </CardContent>
          </Card>
        ) : null}
      </aside>
    </div>
  );
}

function ScheduleRow({
  appointment,
  zone,
  selected,
  crisis,
  onSelect,
  onRunningLateToggle,
}: {
  appointment: Appointment;
  zone: string;
  selected: boolean;
  crisis: boolean;
  onSelect: () => void;
  onRunningLateToggle: () => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: appointment.appointmentId,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const color = visitColor(appointment.visitType, crisis);
  const time = formatLocalTime(appointment.startsAt, zone);
  const authBadge =
    typeof appointment.authorizationUnitsRemaining === "number"
      ? appointment.authorizationUnitsRemaining === 0
        ? { variant: "destructive" as const, label: "Auth units: 0" }
        : appointment.authorizationExpiringSoon
          ? {
              variant: "secondary" as const,
              label: `Auth units: ${appointment.authorizationUnitsRemaining}`,
            }
          : {
              variant: "outline" as const,
              label: `Auth units: ${appointment.authorizationUnitsRemaining}`,
            }
      : null;
  const demographicsMissing = appointment.patientDemographicsMissing;

  return (
    <div
      ref={setNodeRef}
      style={style}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect();
        }
      }}
      className={cn(
        "w-full text-left cursor-pointer",
        "rounded-md border px-3 py-3",
        color,
        selected ? "ring-2 ring-primary/40" : "",
        isDragging ? "opacity-70" : "",
      )}
      {...attributes}
      {...listeners}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold">
            {time} |{" "}
            <span className="truncate">{appointment.patientDisplayName}</span>
          </p>
          <p className="mt-1 text-xs opacity-80">
            {appointment.visitType} |{" "}
            {appointment.modality === "in_person" ? "In-person" : "Telehealth"}
          </p>
          {demographicsMissing ? (
            <p className="mt-1 text-xs opacity-80">
              Demographics incomplete | DOB{" "}
              {appointment.patientDateOfBirth ?? "not on file"}
            </p>
          ) : null}
          {appointment.noShowRisk === "high" ? (
            <p className="mt-1 text-xs text-destructive">
              High no-show risk
              {typeof appointment.noShowProbability === "number"
                ? ` (${Math.round(appointment.noShowProbability * 100)}%)`
                : ""}
            </p>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          {authBadge ? (
            <Badge variant={authBadge.variant} className="whitespace-nowrap">
              {authBadge.label}
            </Badge>
          ) : null}
          <Badge
            variant={appointment.runningLateAt ? "destructive" : "secondary"}
            className="whitespace-nowrap"
          >
            {appointment.runningLateAt ? "Running late" : "On time"}
          </Badge>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onRunningLateToggle();
            }}
          >
            Toggle
          </Button>
        </div>
      </div>
    </div>
  );
}
