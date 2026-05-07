"use client";

import { useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { CheckCircle2 } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { PreJoinDeviceTest } from "@/components/video/PreJoinDeviceTest";
import { DailyRoom } from "@/components/video/DailyRoom";
import { SessionChat } from "@/components/video/SessionChat";
import { WaitingRoom } from "@/components/video/WaitingRoom";

type SessionStatus = {
  therapistDisplayName: string;
  therapistCredentials: string;
  patientConsentedAt: number | null;
  therapistConsentedAt: number | null;
  canJoin: boolean;
  waitingRoomStatus: "not_waiting" | "waiting" | "admitted" | "left";
  waitingSince: number | null;
  waitingStatusMessage: string | null;
};

export function PatientVideoSessionClient({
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
  const status =
    (useQuery(api.video.getSessionStatus, {
      actorClerkUserId: clerkUserId,
      appointmentId,
    }) as SessionStatus | null) ?? initialStatus;
  const recordConsent = useMutation(api.video.recordConsent);
  const startWaitingRoom = useMutation(api.video.startWaitingRoom);
  const leaveWaitingRoom = useMutation(api.video.leaveWaitingRoom);
  const sendMessage = useMutation(api.video.sendMessage);
  const [agreed, setAgreed] = useState(Boolean(status.patientConsentedAt));
  const [deviceReady, setDeviceReady] = useState(false);
  const [joining, setJoining] = useState(false);
  const [room, setRoom] = useState<{ url: string; token: string } | null>(null);

  const canJoin = useMemo(() => Boolean(status.canJoin), [status.canJoin]);

  async function acceptConsent() {
    await recordConsent({
      actorClerkUserId: clerkUserId,
      sessionId,
      consentVersion: consent.version,
      agreed: true,
    });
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

  const inWaitingRoom =
    status.waitingRoomStatus === "waiting" ||
    status.waitingRoomStatus === "admitted";
  const admitted = status.waitingRoomStatus === "admitted";

  if (room) {
    return (
      <div className="grid gap-3 lg:grid-cols-[1fr_320px]">
        <DailyRoom
          roomUrl={room.url}
          token={room.token}
          onLeave={() => setRoom(null)}
          clerkUserId={clerkUserId}
          sessionId={sessionId}
          actorRole="patient"
        />
        <SessionChat clerkUserId={clerkUserId} sessionId={sessionId} />
      </div>
    );
  }

  if (inWaitingRoom) {
    return (
      <div className="grid gap-4">
        <WaitingRoom
          therapistDisplayName={status.therapistDisplayName}
          therapistCredentials={status.therapistCredentials}
          statusMessage={
            status.waitingStatusMessage ??
            `${status.therapistDisplayName} is finishing up another session. They will admit you shortly.`
          }
          waitingSince={status.waitingSince}
          admitted={admitted}
          canSendMessage={true}
          onLeave={() => {
            void leaveWaitingRoom({ actorClerkUserId: clerkUserId, sessionId });
          }}
          onSendMessage={async (body) => {
            await sendMessage({
              actorClerkUserId: clerkUserId,
              sessionId,
              body,
            });
          }}
        />

        <div className="flex flex-wrap items-center gap-3">
          <Button disabled={!admitted || joining} onClick={() => void join()}>
            Join session
          </Button>
          {!admitted ? (
            <p className="text-sm text-muted-foreground">
              Waiting to be admitted.
            </p>
          ) : null}
        </div>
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
            I have read and agree to telehealth consent for today&apos;s
            session.
          </label>
        </div>
        <Button
          className="mt-3"
          variant="outline"
          disabled={!agreed || Boolean(status.patientConsentedAt)}
          onClick={() => void acceptConsent()}
        >
          <CheckCircle2 className="mr-2 size-4" aria-hidden="true" />
          Confirm consent
        </Button>
      </div>

      <PreJoinDeviceTest onReadyChange={setDeviceReady} />

      <div className="flex flex-wrap items-center gap-3">
        <Button
          disabled={
            !deviceReady || !status.patientConsentedAt || !canJoin || joining
          }
          onClick={() =>
            void startWaitingRoom({
              actorClerkUserId: clerkUserId,
              sessionId,
            })
          }
        >
          Continue
        </Button>
        {!canJoin ? (
          <p className="text-sm text-muted-foreground">
            Waiting for your therapist to confirm consent.
          </p>
        ) : null}
      </div>
    </div>
  );
}
