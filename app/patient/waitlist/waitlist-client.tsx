"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { DateTime } from "luxon";
import { AlertCircle, Clock, UserPlus, X } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";

type Entry = {
  _id: Id<"waitlistEntries">;
  therapistId?: Id<"therapists">;
  status: "active" | "offered" | "booked" | "cancelled";
  priority: number;
  createdAt: number;
  updatedAt: number;
};

type Offer = {
  _id: Id<"waitlistOffers">;
  entryId: Id<"waitlistEntries">;
  therapistId: Id<"therapists">;
  slotStartsAt: number;
  slotEndsAt: number;
  expiresAt: number;
  status: "pending" | "accepted" | "declined" | "expired" | "cancelled";
};

function estimateText(position: number) {
  if (position <= 1) return "Often within a few days";
  if (position <= 3) return "Often within about a week";
  return "Typically 1-2 weeks at this position";
}

export function WaitlistClient({
  clerkUserId,
  initialEntries,
  initialOffers,
}: {
  clerkUserId: string;
  initialEntries: Entry[];
  initialOffers: Offer[];
}) {
  const entries =
    useQuery(api.waitlist.myEntries, { actorClerkUserId: clerkUserId }) ??
    initialEntries;
  const offers =
    useQuery(api.waitlist.myOffers, { actorClerkUserId: clerkUserId }) ??
    initialOffers;

  const therapists =
    useQuery(api.therapists.listForDirectory, {
      searchText: undefined,
      specialties: [],
      languages: [],
      acceptedInsurance: [],
      gender: undefined,
      availability: undefined,
      limit: 50,
    }) ?? [];

  const join = useMutation(api.waitlist.join);
  const cancelEntry = useMutation(api.waitlist.cancelEntry);
  const acceptOffer = useMutation(api.waitlist.acceptOffer);
  const declineOffer = useMutation(api.waitlist.declineOffer);

  const [therapistId, setTherapistId] = useState<string>("any");
  const [state, setState] = useState("");
  const [languages, setLanguages] = useState("");
  const [specialties, setSpecialties] = useState("");
  const [insurance, setInsurance] = useState("");
  const [note, setNote] = useState("");
  const [status, setStatus] = useState<{
    kind: "idle" | "error" | "ok";
    message?: string;
  }>({ kind: "idle" });

  const activeEntryIds = useMemo(
    () => new Set(entries.map((e) => e._id)),
    [entries],
  );
  const hasPendingOffer = offers.some((o) => o.status === "pending");

  const position = useQuery(api.waitlist.myLatestPosition, {
    actorClerkUserId: clerkUserId,
  });
  const showPosition = Boolean(position?.position);

  async function handleJoin() {
    setStatus({ kind: "idle" });
    try {
      const result = await join({
        actorClerkUserId: clerkUserId,
        therapistId:
          therapistId === "any" ? undefined : (therapistId as Id<"therapists">),
        criteria: {
          state: state.trim() || undefined,
          languages: languages
            .split(",")
            .map((v) => v.trim())
            .filter(Boolean),
          specialties: specialties
            .split(",")
            .map((v) => v.trim())
            .filter(Boolean),
          insurance: insurance
            .split(",")
            .map((v) => v.trim())
            .filter(Boolean),
        },
        note: note.trim() || undefined,
      });

      window.posthog?.capture?.("waitlist_joined", {
        therapistScope: therapistId === "any" ? "any" : "specific",
        entryId: result.entryId,
      });

      setStatus({ kind: "ok", message: "You're on the waitlist." });
      setNote("");
    } catch (err) {
      setStatus({
        kind: "error",
        message:
          err instanceof Error ? err.message : "Could not join waitlist.",
      });
    }
  }

  async function handleAccept(offerId: Id<"waitlistOffers">) {
    setStatus({ kind: "idle" });
    try {
      const result = await acceptOffer({
        actorClerkUserId: clerkUserId,
        offerId,
      });
      window.posthog?.capture?.("waitlist_offer_accepted", {
        offerId,
        appointmentId: result.appointmentId,
      });
      setStatus({
        kind: "ok",
        message: "Booked. You'll see it in your appointments shortly.",
      });
    } catch (err) {
      setStatus({
        kind: "error",
        message: err instanceof Error ? err.message : "Could not accept offer.",
      });
    }
  }

  async function handleDecline(offerId: Id<"waitlistOffers">) {
    setStatus({ kind: "idle" });
    try {
      await declineOffer({ actorClerkUserId: clerkUserId, offerId });
      window.posthog?.capture?.("waitlist_offer_declined", { offerId });
      setStatus({
        kind: "ok",
        message: "Declined. We'll offer it to the next person.",
      });
    } catch (err) {
      setStatus({
        kind: "error",
        message:
          err instanceof Error ? err.message : "Could not decline offer.",
      });
    }
  }

  async function handleCancelEntry(entryId: Id<"waitlistEntries">) {
    setStatus({ kind: "idle" });
    try {
      await cancelEntry({ actorClerkUserId: clerkUserId, entryId });
      window.posthog?.capture?.("waitlist_cancelled", { entryId });
      setStatus({ kind: "ok", message: "Removed from the waitlist." });
    } catch (err) {
      setStatus({
        kind: "error",
        message:
          err instanceof Error ? err.message : "Could not cancel waitlist.",
      });
    }
  }

  return (
    <section className="mx-auto flex max-w-5xl flex-col gap-6">
      <div>
        <p className="inline-flex items-center gap-2 text-sm text-muted-foreground">
          <Clock className="size-4" aria-hidden="true" />
          Waitlist
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">
          Get the next available opening
        </h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">
          Join the waitlist for a specific therapist or for any therapist who
          matches your criteria. When a slot opens up, we’ll offer it to the
          next person for 30 minutes.
        </p>
      </div>

      {status.kind !== "idle" ? (
        <div
          className={`rounded-md border px-4 py-3 text-sm ${
            status.kind === "error"
              ? "border-destructive/30 bg-destructive/5 text-destructive"
              : "border-border bg-card text-foreground"
          }`}
          role={status.kind === "error" ? "alert" : undefined}
        >
          {status.message}
        </div>
      ) : null}

      {offers.length > 0 ? (
        <Card className="border-primary/30">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <AlertCircle className="size-5 text-primary" aria-hidden="true" />
              Appointment offer available
            </CardTitle>
            <CardDescription>
              Accept within the 30-minute window to claim the slot.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {offers.map((offer) => {
              const remainingMs = offer.expiresAt - Date.now();
              const minutes = Math.max(0, Math.floor(remainingMs / 60000));
              const when = DateTime.fromMillis(offer.slotStartsAt, {
                zone: "utc",
              }).toLocaleString(DateTime.DATETIME_MED);
              return (
                <div
                  key={offer._id}
                  className="flex flex-col gap-2 rounded-md border bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{when}</p>
                    <p className="text-xs text-muted-foreground">
                      Expires in about {minutes} min
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      onClick={() => void handleAccept(offer._id)}
                      disabled={minutes <= 0}
                    >
                      Accept
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => void handleDecline(offer._id)}
                    >
                      Decline
                    </Button>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <UserPlus className="size-5" aria-hidden="true" />
            Join the waitlist
          </CardTitle>
          <CardDescription>
            We’ll contact you by SMS and email when something opens up.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-2">
            <Label htmlFor="therapist">Therapist</Label>
            <Select value={therapistId} onValueChange={setTherapistId}>
              <SelectTrigger id="therapist">
                <SelectValue placeholder="Any matching therapist" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="any">Any matching therapist</SelectItem>
                {therapists.map((t) => (
                  <SelectItem key={t._id} value={t._id}>
                    {t.displayName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="state">State of residence (optional)</Label>
            <Input
              id="state"
              value={state}
              onChange={(e) => setState(e.target.value)}
              placeholder="e.g., NY"
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="specialties">Specialties (comma-separated)</Label>
            <Input
              id="specialties"
              value={specialties}
              onChange={(e) => setSpecialties(e.target.value)}
              placeholder="e.g., trauma, anxiety, postpartum"
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="languages">Languages (comma-separated)</Label>
            <Input
              id="languages"
              value={languages}
              onChange={(e) => setLanguages(e.target.value)}
              placeholder="e.g., English, Spanish"
            />
          </div>

          <div className="grid gap-2 sm:col-span-2">
            <Label htmlFor="insurance">Insurance (comma-separated)</Label>
            <Input
              id="insurance"
              value={insurance}
              onChange={(e) => setInsurance(e.target.value)}
              placeholder="e.g., Medicaid, Aetna, BCBS"
            />
          </div>

          <div className="grid gap-2 sm:col-span-2">
            <Label htmlFor="note">Note (optional)</Label>
            <Textarea
              id="note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Anything we should know for scheduling priority."
            />
          </div>

          <div className="sm:col-span-2">
            <Button
              onClick={() => void handleJoin()}
              disabled={hasPendingOffer}
            >
              Join waitlist
            </Button>
            {hasPendingOffer ? (
              <p className="mt-2 text-xs text-muted-foreground">
                You already have a pending offer. Please respond to it before
                joining again.
              </p>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Your waitlist entries</CardTitle>
          <CardDescription>
            Positions update as openings are offered and claimed.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {entries.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No active waitlist entries yet.
            </p>
          ) : (
            entries.map((entry) => (
              <div
                key={entry._id}
                className="flex flex-col gap-2 rounded-md border bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      variant={
                        entry.status === "offered" ? "default" : "secondary"
                      }
                    >
                      {entry.status}
                    </Badge>
                    <p className="text-sm font-medium">
                      Priority {entry.priority}
                    </p>
                  </div>
                  {showPosition && entries[0]._id === entry._id ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Position {position?.position} of {position?.total}.{" "}
                      {estimateText(position?.position ?? 999)}
                    </p>
                  ) : (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Position details appear for your most recent entry.
                    </p>
                  )}
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    onClick={() => void handleCancelEntry(entry._id)}
                    disabled={!activeEntryIds.has(entry._id)}
                  >
                    <X className="mr-2 size-4" aria-hidden="true" />
                    Remove
                  </Button>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </section>
  );
}
