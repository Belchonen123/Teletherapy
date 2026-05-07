"use client";

import { useMemo, useState, useTransition } from "react";
import { DateTime } from "luxon";
import { useMutation, useQuery } from "convex/react";
import { CalendarCheck, CircleAlert, Loader2 } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";

type VisitType = "initial" | "individual" | "family" | "group";
type Modality = "telehealth" | "in_person";

const visitTypes: Array<{ id: VisitType; label: string; minutes: number }> = [
  { id: "initial", label: "Initial intake (60m)", minutes: 60 },
  { id: "individual", label: "Follow-up (45m)", minutes: 45 },
  { id: "family", label: "Family (60m)", minutes: 60 },
  { id: "group", label: "Group (60m)", minutes: 60 },
];

export function BookingFlow(props: {
  therapistId: Id<"therapists">;
  patientTimezone: string;
  therapistTimezone: string;
  clerkUserId: string;
  targetPatientId?: Id<"patients">;
  source?: string;
}) {
  const [visitType, setVisitType] = useState<VisitType>("initial");
  const [modality, setModality] = useState<Modality>("telehealth");
  const [selectedStartUtcMs, setSelectedStartUtcMs] = useState<number | null>(
    null,
  );
  const [recurring, setRecurring] = useState(false);
  const [weeks, setWeeks] = useState(12);
  const [holidayPolicy, setHolidayPolicy] = useState<
    "skip" | "offer_alternative"
  >("skip");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const ensureEligibility = useMutation(api.eligibility.ensureFreshForBooking);
  const book = useMutation(api.bookings.book);
  const createSeries = useMutation(api.recurring.createSeries);

  const range = useMemo(() => {
    const start = DateTime.utc();
    return {
      startUtcMs: start.toMillis(),
      endUtcMs: start.plus({ days: 14 }).toMillis(),
    };
  }, []);

  const durationMinutes =
    visitTypes.find((v) => v.id === visitType)?.minutes ?? 60;

  const slots = useQuery(api.availability.getSlotsForBooking, {
    therapistId: props.therapistId,
    rangeStartUtcMs: range.startUtcMs,
    rangeEndUtcMs: range.endUtcMs,
    patientTimezone: props.patientTimezone,
    visitType,
    durationMinutes,
    modality,
  });

  const recurringPattern = useMemo(() => {
    if (!selectedStartUtcMs) return null;
    const dt = DateTime.fromMillis(selectedStartUtcMs, { zone: "utc" }).setZone(
      props.therapistTimezone,
    );
    const weekday0Sun = dt.weekday === 7 ? 0 : dt.weekday;
    return {
      timezone: props.therapistTimezone,
      weekday: weekday0Sun,
      timeLocal: dt.toFormat("HH:mm"),
    };
  }, [selectedStartUtcMs, props.therapistTimezone]);

  const seriesPreview = useQuery(
    api.recurring.previewSeries,
    recurring && selectedStartUtcMs && recurringPattern
      ? {
          therapistId: props.therapistId,
          actorClerkUserId: props.clerkUserId,
          targetPatientId: props.targetPatientId,
          timezone: recurringPattern.timezone,
          weekday: recurringPattern.weekday,
          timeLocal: recurringPattern.timeLocal,
          weeks,
          durationMinutes,
          visitType,
          modality,
          holidayPolicy,
          startUtcMs: selectedStartUtcMs,
        }
      : "skip",
  );

  const latestEligibility = useQuery(api.eligibility.getLatestForActor, {
    actorClerkUserId: props.clerkUserId,
    targetPatientId: props.targetPatientId,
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
        label: `${start.toFormat("ccc, LLL d")} | ${start.toFormat("h:mm a")} - ${end.toFormat("h:mm a")}`,
        note:
          slot.status === "in_person_only"
            ? "In-person only"
            : "Telehealth or in-person",
        status: slot.status,
      };
    });
  }, [slots, props.patientTimezone]);

  async function confirm() {
    setError(null);
    if (!selectedStartUtcMs) {
      setError("Pick a time to continue.");
      return;
    }

    startTransition(() => {
      void (async () => {
        try {
          const eligibility = await ensureEligibility({
            actorClerkUserId: props.clerkUserId,
            targetPatientId: props.targetPatientId,
          });

          if (eligibility && eligibility.status !== "eligible") {
            throw new Error(
              eligibility.reasonText ??
                (eligibility.status === "prior_auth_required"
                  ? "Eligibility requires prior authorization."
                  : eligibility.status === "secondary_only"
                    ? "Eligibility returned secondary-only coverage."
                    : "Eligibility failed."),
            );
          }

          if (recurring && recurringPattern) {
            if (!seriesPreview) {
              throw new Error("Series preview is still loading.");
            }

            const conflicts = seriesPreview.results.filter(
              (r) => r.status === "conflict",
            );
            const overrides = conflicts
              .filter((r) => r.suggestedStartUtcMs)
              .map((r) => ({
                index: r.index,
                startUtcMs: r.suggestedStartUtcMs!,
              }));

            if (conflicts.some((c) => !c.suggestedStartUtcMs)) {
              throw new Error(
                "Some weeks conflict without an alternative. Pick a different time or weeks.",
              );
            }

            const seriesResult = await createSeries({
              actorClerkUserId: props.clerkUserId,
              targetPatientId: props.targetPatientId,
              therapistId: props.therapistId,
              timezone: recurringPattern.timezone,
              weekday: recurringPattern.weekday,
              timeLocal: recurringPattern.timeLocal,
              weeks,
              durationMinutes,
              visitType,
              modality,
              holidayPolicy,
              startUtcMs: selectedStartUtcMs,
              overrideSuggested: overrides,
              proposedByTherapist: false,
            });

            void fetch("/api/appointments/confirm-series", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ seriesId: seriesResult.seriesId }),
            });

            window.location.href = `/patient/series/${seriesResult.seriesId}/confirmed`;
            return;
          }

          const result = await book({
            actorClerkUserId: props.clerkUserId,
            targetPatientId: props.targetPatientId,
            therapistId: props.therapistId,
            visitType,
            modality,
            startUtcMs: selectedStartUtcMs,
            durationMinutes,
            eligibilityCheckId: eligibility?._id,
          });

          // Fire-and-forget notifications (email + SMS). Booking remains valid even if notifications fail.
          void fetch("/api/appointments/confirm", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ appointmentId: result.appointmentId }),
          });

          // Copay collection at booking (Stripe Checkout). If it fails to start, booking still stands.
          if (eligibility?.copayCents && eligibility.copayCents > 0) {
            try {
              const resp = await fetch("/api/payments/copay/checkout", {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ appointmentId: result.appointmentId }),
              });
              if (resp.ok) {
                const json = (await resp.json()) as { url?: string };
                if (json.url) {
                  window.location.href = json.url;
                  return;
                }
              }
            } catch {
              // ignore
            }
          }

          // Redirect client-side for now (server action version can come later).
          window.location.href = `/patient/appointments/${result.appointmentId}/confirmed`;
        } catch (caught) {
          setError(
            caught instanceof Error
              ? caught.message
              : "Could not book this slot.",
          );
        }
      })();
    });
  }

  const copayLabel =
    latestEligibility?.copayCents !== undefined
      ? `$${(latestEligibility.copayCents / 100).toFixed(2)}`
      : "Not available yet";

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <p className="text-sm font-medium">Visit type</p>
            <p className="text-xs text-muted-foreground">
              We&apos;ll re-check eligibility if it is older than 24 hours.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Badge variant="secondary">Copay estimate: {copayLabel}</Badge>
            {latestEligibility ? (
              <Badge
                variant={
                  latestEligibility.status === "eligible"
                    ? "outline"
                    : latestEligibility.status === "prior_auth_required"
                      ? "secondary"
                      : "destructive"
                }
              >
                Eligibility: {latestEligibility.status.replaceAll("_", " ")}
              </Badge>
            ) : (
              <Badge variant="outline">Eligibility: not required</Badge>
            )}
          </div>
        </div>

        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {visitTypes.map((vt) => (
            <button
              key={vt.id}
              type="button"
              onClick={() => {
                setVisitType(vt.id);
                setSelectedStartUtcMs(null);
              }}
              className={[
                "rounded-md border px-3 py-3 text-left text-sm transition",
                vt.id === visitType
                  ? "border-primary bg-primary/10"
                  : "border-border hover:bg-muted/30",
              ].join(" ")}
            >
              <p className="font-medium">{vt.label}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Duration {vt.minutes} minutes
              </p>
            </button>
          ))}
        </div>

        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => {
              setModality("telehealth");
              setSelectedStartUtcMs(null);
            }}
            className={[
              "rounded-md border px-3 py-3 text-left text-sm transition",
              modality === "telehealth"
                ? "border-primary bg-primary/10"
                : "border-border hover:bg-muted/30",
            ].join(" ")}
          >
            <p className="font-medium">Telehealth</p>
            <p className="mt-1 text-xs text-muted-foreground">Video visit</p>
          </button>
          <button
            type="button"
            onClick={() => {
              setModality("in_person");
              setSelectedStartUtcMs(null);
            }}
            className={[
              "rounded-md border px-3 py-3 text-left text-sm transition",
              modality === "in_person"
                ? "border-primary bg-primary/10"
                : "border-border hover:bg-muted/30",
            ].join(" ")}
          >
            <p className="font-medium">In-person</p>
            <p className="mt-1 text-xs text-muted-foreground">Clinic visit</p>
          </button>
        </div>

        <div className="mt-4 rounded-md border border-border bg-muted/20 p-3">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={recurring}
              onChange={(e) => setRecurring(e.target.checked)}
            />
            Book as recurring series
          </label>
          {recurring ? (
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <label className="grid gap-1 text-sm">
                <span className="text-xs text-muted-foreground">Weeks</span>
                <input
                  className="h-10 rounded-md border border-input bg-background px-3 text-sm"
                  type="number"
                  min={2}
                  max={24}
                  value={weeks}
                  onChange={(e) => setWeeks(Number(e.target.value))}
                />
              </label>
              <label className="grid gap-1 text-sm sm:col-span-2">
                <span className="text-xs text-muted-foreground">
                  Holiday policy
                </span>
                <select
                  className="h-10 rounded-md border border-input bg-background px-3 text-sm"
                  value={holidayPolicy}
                  onChange={(e) =>
                    setHolidayPolicy(
                      e.target.value as "skip" | "offer_alternative",
                    )
                  }
                >
                  <option value="skip">Skip holidays</option>
                  <option value="offer_alternative">Offer alternatives</option>
                </select>
              </label>
              {seriesPreview && selectedStartUtcMs ? (
                <p className="text-xs text-muted-foreground sm:col-span-3">
                  Conflicts:{" "}
                  {
                    seriesPreview.results.filter((r) => r.status === "conflict")
                      .length
                  }{" "}
                  · Holidays:{" "}
                  {
                    seriesPreview.results.filter((r) => r.status === "holiday")
                      .length
                  }
                </p>
              ) : (
                <p className="text-xs text-muted-foreground sm:col-span-3">
                  Pick a time first to preview the series.
                </p>
              )}
            </div>
          ) : null}
        </div>
      </Card>

      <Card className="p-4">
        <div className="flex items-center justify-between">
          <p className="text-sm font-medium">Next 14 days</p>
          <Badge variant="outline">{props.patientTimezone}</Badge>
        </div>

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
                  "flex flex-col gap-1 rounded-md border p-3 text-left text-sm transition",
                  selectedStartUtcMs === row.startUtcMs
                    ? "border-primary bg-primary/10"
                    : "border-border hover:bg-muted/30",
                ].join(" ")}
              >
                <p className="font-medium">{row.label}</p>
                <p className="text-xs text-muted-foreground">{row.note}</p>
              </button>
            ))
          ) : (
            <p className="rounded-md border border-dashed border-border bg-muted/30 p-4 text-sm text-muted-foreground">
              No eligible slots found for the selected visit type and modality.
            </p>
          )}
        </div>

        {error ? (
          <p
            className="mt-3 inline-flex items-center gap-2 text-sm text-destructive"
            role="alert"
          >
            <CircleAlert className="size-4" aria-hidden="true" />
            {error}
          </p>
        ) : null}

        <div className="mt-4 flex gap-2">
          <Button
            onClick={confirm}
            disabled={isPending || !selectedStartUtcMs}
            className="w-full"
          >
            {isPending ? (
              <Loader2
                className="mr-2 size-4 animate-spin"
                aria-hidden="true"
              />
            ) : (
              <CalendarCheck className="mr-2 size-4" aria-hidden="true" />
            )}
            Confirm booking
          </Button>
        </div>
      </Card>
    </div>
  );
}
