"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { CheckCircle2 } from "lucide-react";
import { useRouter } from "next/navigation";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DailyRoom } from "@/components/video/DailyRoom";
import { SessionChat } from "@/components/video/SessionChat";

type SessionStatus = {
  therapistConsentedAt: number | null;
  patientConsentedAt: number | null;
  canJoin: boolean;
  waitingRoomStatus: "not_waiting" | "waiting" | "admitted" | "left";
};

export function StaffVideoSessionClient({
  clerkUserId,
  appointmentId,
  sessionId,
  consent,
  initialStatus,
}: {
  clerkUserId: string;
  appointmentId: Id<"appointments">;
  sessionId: Id<"sessions">;
  consent: { version: string; title: string; body: string };
  initialStatus: SessionStatus;
}) {
  const router = useRouter();
  const status =
    (useQuery(api.video.getSessionStatus, {
      actorClerkUserId: clerkUserId,
      appointmentId,
    }) as SessionStatus | null) ?? initialStatus;
  const recordConsent = useMutation(api.video.recordConsent);
  const admit = useMutation(api.video.admitFromWaitingRoom);
  const updateStatusMessage = useMutation(api.video.updateWaitingStatusMessage);
  const [agreed, setAgreed] = useState(Boolean(status.therapistConsentedAt));
  const [joining, setJoining] = useState(false);
  const [room, setRoom] = useState<{ url: string; token: string } | null>(null);

  const canJoin = useMemo(() => Boolean(status.canJoin), [status.canJoin]);
  const patientWaiting = status.waitingRoomStatus === "waiting";
  const admitted = status.waitingRoomStatus === "admitted";

  async function acceptConsent() {
    await recordConsent({
      actorClerkUserId: clerkUserId,
      sessionId,
      consentVersion: consent.version,
      agreed: true,
    });
  }

  async function admitPatient() {
    await updateStatusMessage({
      actorClerkUserId: clerkUserId,
      sessionId,
      message: "Admitting you now.",
    }).catch(() => null);
    await admit({ actorClerkUserId: clerkUserId, sessionId });
  }

  async function join() {
    setJoining(true);
    try {
      const resp = await fetch("/api/video/daily-token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId }),
      });
      const data = (await resp.json().catch(() => null)) as
        | { ok: true; roomUrl: string; token: string }
        | { ok: false; error: string }
        | null;
      if (!resp.ok || !data || !data.ok) {
        throw new Error(
          (data && "error" in data ? data.error : null) ?? "Could not join",
        );
      }
      setRoom({ url: data.roomUrl, token: data.token });
    } finally {
      setJoining(false);
    }
  }

  if (room) {
    return (
      <div className="grid gap-3 lg:grid-cols-[1fr_320px]">
        <DailyRoom
          roomUrl={room.url}
          token={room.token}
          onLeave={() => {
            setRoom(null);
            router.push(`/staff/session/${appointmentId}/handoff`);
          }}
          clerkUserId={clerkUserId}
          sessionId={sessionId}
          actorRole="therapist"
        />
        <SessionChat clerkUserId={clerkUserId} sessionId={sessionId} />
      </div>
    );
  }

  return (
    <div className="grid gap-4">
      <div className="rounded-md border bg-card p-4 text-sm">
        <p className="font-medium">{consent.title}</p>
        <p className="mt-2 text-muted-foreground">{consent.body}</p>
        <div className="mt-4 flex items-start gap-3">
          <Checkbox
            checked={agreed}
            onCheckedChange={(v) => setAgreed(Boolean(v))}
            id="consent"
          />
          <label htmlFor="consent" className="text-sm">
            I confirm telehealth consent for today&apos;s session.
          </label>
        </div>
        <Button
          className="mt-3"
          variant="outline"
          disabled={!agreed || Boolean(status.therapistConsentedAt)}
          onClick={() => void acceptConsent()}
        >
          <CheckCircle2 className="mr-2 size-4" aria-hidden="true" />
          Confirm consent
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button
          disabled={
            !status.therapistConsentedAt || !canJoin || joining || !admitted
          }
          onClick={() => void join()}
        >
          Join session
        </Button>
        {!canJoin ? (
          <p className="text-sm text-muted-foreground">
            Waiting for the patient to confirm consent.
          </p>
        ) : null}
        {canJoin && !admitted ? (
          <p className="text-sm text-muted-foreground">
            {patientWaiting
              ? "Patient is waiting. Admit when ready."
              : "Waiting for the patient to enter the waiting room."}
          </p>
        ) : null}
      </div>

      {canJoin && !admitted ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            disabled={!patientWaiting}
            onClick={() => void admitPatient()}
          >
            Admit patient
          </Button>
          {!patientWaiting ? (
            <p className="text-sm text-muted-foreground">
              Patient not in waiting room yet.
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
