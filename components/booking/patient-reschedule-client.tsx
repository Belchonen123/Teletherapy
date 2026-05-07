"use client";

import { useMemo, useState, useTransition } from "react";
import { DateTime } from "luxon";
import { useMutation, useQuery } from "convex/react";
import { CalendarCheck, Loader2 } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

type VisitType = "initial" | "individual" | "family" | "group";
type Modality = "telehealth" | "in_person";

export function PatientRescheduleClient(props: {
  appointmentId: Id<"appointments">;
  therapistId: Id<"therapists">;
  clerkUserId: string;
  targetPatientId?: Id<"patients">;
  patientTimezone: string;
  visitType: VisitType;
  modality: Modality;
  durationMinutes: number;
}) {
  const [selectedStartUtcMs, setSelectedStartUtcMs] = useState<number | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const reschedule = useMutation(api.appointmentManagement.rescheduleByPatient);

  const range = useMemo(() => {
    const start = DateTime.utc();
    return {
      startUtcMs: start.toMillis(),
      endUtcMs: start.plus({ days: 14 }).toMillis(),
    };
  }, []);

  const slots = useQuery(api.availability.getSlotsForBooking, {
    therapistId: props.therapistId,
    rangeStartUtcMs: range.startUtcMs,
    rangeEndUtcMs: range.endUtcMs,
    patientTimezone: props.patientTimezone,
    visitType: props.visitType,
    durationMinutes: props.durationMinutes,
    modality: props.modality,
  });

  const slotRows = useMemo(() => {
    if (!slots) return [];
    return slots.slots.slice(0, 28).map((slot) => {
      const start = DateTime.fromMillis(slot.startUtcMs, {
        zone: "utc",
      }).setZone(props.patientTimezone);
      const end = DateTime.fromMillis(slot.endUtcMs, { zone: "utc" }).setZone(
        props.patientTimezone,
      );
      return {
        startUtcMs: slot.startUtcMs,
        label: `${start.toFormat("ccc, LLL d")} · ${start.toFormat("h:mm a")} - ${end.toFormat("h:mm a")}`,
      };
    });
  }, [slots, props.patientTimezone]);

  async function submit() {
    setError(null);
    if (!selectedStartUtcMs) {
      setError("Pick a new time to continue.");
      return;
    }

    startTransition(() => {
      void (async () => {
        try {
          const result = await reschedule({
            actorClerkUserId: props.clerkUserId,
            targetPatientId: props.targetPatientId,
            appointmentId: props.appointmentId,
            newStartUtcMs: selectedStartUtcMs,
            durationMinutes: props.durationMinutes,
          });

          void fetch("/api/appointments/reschedule-notify", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ appointmentId: result.newAppointmentId }),
          });

          window.location.href = `/patient/appointments/${result.newAppointmentId}/confirmed`;
        } catch (caught) {
          setError(
            caught instanceof Error ? caught.message : "Could not reschedule.",
          );
        }
      })();
    });
  }

  return (
    <Card className="p-4">
      <p className="text-sm font-medium">Reschedule</p>
      <p className="mt-1 text-xs text-muted-foreground">
        Select a new time from the next 14 days. This will be recorded in
        analytics.
      </p>

      <div className="mt-3 grid gap-2">
        {!slots ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            Loading availability...
          </div>
        ) : slotRows.length ? (
          slotRows.map((row) => (
            <button
              key={row.startUtcMs}
              type="button"
              onClick={() => setSelectedStartUtcMs(row.startUtcMs)}
              className={[
                "rounded-md border p-3 text-left text-sm transition",
                selectedStartUtcMs === row.startUtcMs
                  ? "border-primary bg-primary/10"
                  : "border-border hover:bg-muted/30",
              ].join(" ")}
            >
              {row.label}
            </button>
          ))
        ) : (
          <p className="rounded-md border border-dashed border-border bg-muted/30 p-3 text-sm text-muted-foreground">
            No slots found for this visit type and modality.
          </p>
        )}
      </div>

      {error ? <p className="mt-3 text-sm text-destructive">{error}</p> : null}

      <div className="mt-4">
        <Button
          onClick={submit}
          disabled={!selectedStartUtcMs || isPending}
          className="w-full"
        >
          {isPending ? (
            <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
          ) : (
            <CalendarCheck className="mr-2 size-4" aria-hidden="true" />
          )}
          Confirm reschedule
        </Button>
      </div>
    </Card>
  );
}
