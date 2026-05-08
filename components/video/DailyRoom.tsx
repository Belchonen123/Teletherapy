"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import DailyIframe, { type DailyCall } from "@daily-co/daily-js";
import { useAction, useMutation, useQuery } from "convex/react";
import {
  CircleDot,
  Mic,
  MicOff,
  MonitorUp,
  PhoneOff,
  Video,
  VideoOff,
  Wifi,
  Headphones,
  ShieldAlert,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { Checkbox } from "@/components/ui/checkbox";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Textarea } from "@/components/ui/textarea";
import { SessionChat } from "@/components/video/SessionChat";
import {
  DSM5TR_SNIPPETS,
  INTERVENTIONS,
  CRISIS_CHECKLIST,
  WORKSHEETS,
} from "@/lib/clinical-tools";

type Quality = "good" | "fair" | "poor" | "unknown";

function classifyQuality(stats?: {
  recvBitsPerSecond?: number;
  sendBitsPerSecond?: number;
}): Quality {
  if (!stats) return "unknown";
  const down = stats.recvBitsPerSecond ?? 0;
  const up = stats.sendBitsPerSecond ?? 0;
  const min = Math.min(down, up);
  if (min >= 800_000) return "good";
  if (min >= 250_000) return "fair";
  if (min > 0) return "poor";
  return "unknown";
}

export function DailyRoom({
  roomUrl,
  token,
  onLeave,
  clerkUserId,
  sessionId,
  actorRole,
}: {
  roomUrl: string;
  token: string;
  onLeave: () => void;
  clerkUserId: string;
  sessionId: Id<"sessions">;
  actorRole: "patient" | "therapist";
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const callRef = useRef<DailyCall | null>(null);
  const [joined, setJoined] = useState(false);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [screenOn, setScreenOn] = useState(false);
  const [quality, setQuality] = useState<Quality>("unknown");
  const [audioOnly, setAudioOnly] = useState(false);
  const [showAudioOffer, setShowAudioOffer] = useState(false);
  const [poorStreak, setPoorStreak] = useState(0);

  const status = useQuery(api.video.getSessionStatusBySessionId, {
    actorClerkUserId: clerkUserId,
    sessionId,
  });
  const markJoin = useMutation(api.video.markVideoJoin);
  const markLeave = useMutation(api.video.markVideoLeave);
  const extendSession = useMutation(api.video.extendSession);
  const setCallMode = useMutation(api.video.setCallMode);
  const recordRecordingConsent = useMutation(
    api.recordings.recordRecordingConsent,
  );
  const revokeRecordingConsent = useMutation(
    api.recordings.revokeRecordingConsent,
  );
  const startRecording = useAction(api.recordings.startRecording);
  const stopRecording = useAction(api.recordings.stopRecording);

  const recordTranscriptConsent = useMutation(
    api.transcripts.recordTranscriptionConsent,
  );
  const setTranscriptionEnabled = useMutation(
    api.transcripts.setTranscriptionEnabled,
  );
  const upsertSegment = useMutation(api.transcripts.upsertSegment);
  const rawSegments = useQuery(api.transcripts.listSegments, {
    actorClerkUserId: clerkUserId,
    sessionId,
  });
  const segments = useMemo(() => rawSegments ?? [], [rawSegments]);

  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const [transcriptionAgreed, setTranscriptionAgreed] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState<string>("");
  const editSegment = useMutation(api.transcripts.editSegment);
  const addMarker = useMutation(api.transcripts.addMarker);
  const sendChat = useMutation(api.video.sendMessage);

  const scratchpadRow = useQuery(
    api.sessionTools.getScratchpad,
    actorRole === "therapist"
      ? { actorClerkUserId: clerkUserId, sessionId }
      : "skip",
  );
  const saveScratchpad = useMutation(api.sessionTools.saveScratchpad);
  const moments =
    useQuery(
      api.sessionTools.listMoments,
      actorRole === "therapist"
        ? { actorClerkUserId: clerkUserId, sessionId }
        : "skip",
    ) ?? [];
  const addMoment = useMutation(api.sessionTools.addMoment);
  const deleteMoment = useMutation(api.sessionTools.deleteMoment);

  const settings = useQuery(api.settings.getMine, { clerkUserId: clerkUserId });
  const updateSettings = useMutation(api.settings.updateMine);

  const crisis = useQuery(api.crisis.activeForSession, {
    actorClerkUserId: clerkUserId,
    sessionId,
  });
  const dismissCrisis = useMutation(api.crisis.dismissEvent);
  const resolveCrisis = useMutation(api.crisis.resolveEvent);
  const addCrisisAction = useMutation(api.crisis.addAction);

  const crisisEvent = useMemo(() => {
    if (!crisis) return null;
    // Patient view only gets {status:"active"} with no identifiers.
    if (
      typeof (crisis as { crisisEventId?: unknown }).crisisEventId ===
      "undefined"
    )
      return null;
    return crisis as unknown as {
      crisisEventId: Id<"crisisEvents">;
      category: "suicide" | "homicide" | "abuse";
      confidence: number;
      snippet: string;
      detectedAt: number;
      matchedTerms: string[];
      status: "open";
    };
  }, [crisis]);

  const [toolsCollapsed, setToolsCollapsed] = useState(false);
  const [toolsTab, setToolsTab] = useState<"tools" | "jot" | "moments">(
    "tools",
  );
  const [toolsQuery, setToolsQuery] = useState("");
  const [jot, setJot] = useState("");
  const [jotStatus, setJotStatus] = useState<"idle" | "saving" | "saved">(
    "idle",
  );
  const [timeHint, setTimeHint] = useState<string | null>(null);
  const [warnedFive, setWarnedFive] = useState(false);
  const [warnedTen, setWarnedTen] = useState(false);
  const [warnedEnd, setWarnedEnd] = useState(false);

  // When a crisis event opens, bring the therapist's attention to the tools panel.
  const lastCrisisIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (actorRole !== "therapist") return;
    const id = crisisEvent ? String(crisisEvent.crisisEventId) : null;
    if (!id) return;
    if (lastCrisisIdRef.current === id) return;
    lastCrisisIdRef.current = id;
    setToolsCollapsed(false);
    setToolsTab("tools");
    setToolsQuery("");
  }, [actorRole, crisisEvent]);

  const [recordAgreed, setRecordAgreed] = useState(false);
  const [recordingBusy, setRecordingBusy] = useState(false);

  const qualityLabel = useMemo(() => {
    if (quality === "good")
      return { label: "Good", variant: "secondary" as const };
    if (quality === "fair")
      return { label: "Fair", variant: "outline" as const };
    if (quality === "poor")
      return { label: "Poor", variant: "destructive" as const };
    return { label: "Checking", variant: "outline" as const };
  }, [quality]);

  const leave = useCallback(async () => {
    const call = callRef.current;
    if (call) {
      try {
        await call.leave();
      } catch {
        // ignore
      }
      try {
        call.destroy();
      } catch {
        // ignore
      }
    }
    callRef.current = null;
    try {
      await markLeave({ actorClerkUserId: clerkUserId, sessionId });
    } catch {
      // ignore
    }
    onLeave();
  }, [onLeave, markLeave, clerkUserId, sessionId]);

  useEffect(() => {
    if (!containerRef.current) return;
    if (callRef.current) return;

    const tryDestroyExisting = () => {
      try {
        const existing = (
          DailyIframe as unknown as {
            getCallInstance?: () => DailyCall | null | undefined;
          }
        ).getCallInstance?.();
        if (existing) {
          try {
            existing.destroy();
          } catch {
            // ignore
          }
        }
      } catch {
        // ignore
      }
      // Belt-and-suspenders: also remove any orphan Daily iframes that
      // weren't tracked by the SDK (StrictMode double-invoke leaves these).
      try {
        document
          .querySelectorAll<HTMLIFrameElement>("iframe[data-daily-iframe]")
          .forEach((node) => node.remove());
      } catch {
        // ignore
      }
    };

    const iframeOptions = {
      showLeaveButton: false,
      iframeStyle: {
        width: "100%",
        height: "100%",
        border: "0",
        borderRadius: "0",
      },
    };

    let call: DailyCall;
    try {
      tryDestroyExisting();
      call = DailyIframe.createFrame(
        containerRef.current,
        iframeOptions,
      ) as DailyCall;
    } catch (err) {
      // Duplicate-instance race: destroy whatever's there and retry once.
      tryDestroyExisting();
      try {
        call = DailyIframe.createFrame(
          containerRef.current,
          iframeOptions,
        ) as DailyCall;
      } catch {
        throw err;
      }
    }
    callRef.current = call;

    call.on("joined-meeting", () => {
      setJoined(true);
      void markJoin({ actorClerkUserId: clerkUserId, sessionId });
    });
    call.on("left-meeting", () => {
      setJoined(false);
      void markLeave({ actorClerkUserId: clerkUserId, sessionId });
    });
    call.on("error", () => {
      // keep UI responsive even on transient errors
    });

    void call.join({ url: roomUrl, token });

    const interval = window.setInterval(async () => {
      try {
        const s: unknown = await call.getNetworkStats();
        const maybe = s as {
          recvBitsPerSecond?: number | null;
          sendBitsPerSecond?: number | null;
        };
        const q = classifyQuality(
          typeof maybe === "object" && maybe
            ? {
                recvBitsPerSecond: maybe.recvBitsPerSecond ?? undefined,
                sendBitsPerSecond: maybe.sendBitsPerSecond ?? undefined,
              }
            : undefined,
        );
        setQuality(q);
        setPoorStreak((prev) => {
          const next =
            q === "poor" ? Math.min(10, prev + 1) : Math.max(0, prev - 1);
          return next;
        });
      } catch {
        // ignore
      }
    }, 2500);

    return () => {
      window.clearInterval(interval);
      try {
        call.destroy();
      } catch {
        // ignore
      }
      callRef.current = null;
    };
  }, [roomUrl, token, clerkUserId, sessionId, markJoin, markLeave]);

  // Session timer: gentle hints and auto-end at scheduled stop + 5 min grace (or extended time).
  useEffect(() => {
    if (!status?.scheduledEndsAt) return;
    const graceMs = 5 * 60 * 1000;
    const endAt = status.extendedUntil ?? status.scheduledEndsAt;

    const t = window.setInterval(() => {
      const remainingMs = endAt - Date.now();
      if (remainingMs <= 0 && !warnedEnd) {
        setWarnedEnd(true);
        setTimeHint("Session time reached. Wrapping up soon.");
      }
      if (remainingMs <= 5 * 60 * 1000 && remainingMs > 0 && !warnedFive) {
        setWarnedFive(true);
        setTimeHint("We have about 5 minutes left.");
      } else if (
        remainingMs <= 10 * 60 * 1000 &&
        remainingMs > 5 * 60 * 1000 &&
        !warnedTen
      ) {
        setWarnedTen(true);
        setTimeHint("We have about 10 minutes left.");
      }

      // Auto-end after grace.
      if (Date.now() >= endAt + graceMs) {
        void leave();
      }
    }, 15000);

    return () => window.clearInterval(t);
  }, [
    status?.scheduledEndsAt,
    status?.extendedUntil,
    leave,
    warnedFive,
    warnedTen,
    warnedEnd,
  ]);

  // Initialize panel state from settings once.
  useEffect(() => {
    const collapsed = Boolean(settings?.settings?.therapistToolsPanelCollapsed);
    setToolsCollapsed(collapsed);
  }, [settings?.settings?.therapistToolsPanelCollapsed]);

  useEffect(() => {
    setJot(scratchpadRow?.body ?? "");
  }, [scratchpadRow?._id, scratchpadRow?.body]);

  useEffect(() => {
    if (actorRole !== "therapist") return;
    const q = toolsQuery.trim();
    if (q === "") return;
    // Ctrl/Cmd+K focuses search (handled by browser default focus in most cases, but we provide a handler anyway).
  }, [toolsQuery, actorRole]);

  // Auto-save jot notes with a small debounce.
  useEffect(() => {
    if (actorRole !== "therapist") return;
    setJotStatus("saving");
    const t = window.setTimeout(() => {
      void saveScratchpad({
        actorClerkUserId: clerkUserId,
        sessionId,
        body: jot,
      }).then(() => setJotStatus("saved"));
    }, 800);
    return () => window.clearTimeout(t);
  }, [jot, actorRole, clerkUserId, saveScratchpad, sessionId]);

  // Contextual nudge: if transcript contains suicide keywords, suggest C-SSRS.
  const crisisNudge = useMemo(() => {
    if (actorRole !== "therapist") return null;
    const recent = segments
      .slice(-20)
      .map((s) => (s.editedText ?? s.text).toLowerCase())
      .join(" ");
    if (!recent) return null;
    if (
      recent.includes("suicid") ||
      recent.includes("kill myself") ||
      recent.includes("end my life")
    ) {
      return {
        id: "cssrs",
        title: "Consider C-SSRS",
        body: "Recent language suggests suicide risk. Consider administering the C-SSRS and following crisis protocol.",
      };
    }
    return null;
  }, [segments, actorRole]);

  const normalizedQuery = toolsQuery.trim().toLowerCase();
  const toolItems = useMemo(() => {
    const all = [...DSM5TR_SNIPPETS, ...INTERVENTIONS, ...CRISIS_CHECKLIST].map(
      (x) => ({ kind: "ref" as const, ...x }),
    );
    const ws = WORKSHEETS.map((w) => ({
      kind: "worksheet" as const,
      id: w.id,
      title: w.title,
      tags: w.tags,
      body: w.shareText,
    }));
    const merged = [...all, ...ws];
    if (!normalizedQuery) return merged;
    return merged.filter((i) => {
      const hay = `${i.title} ${i.tags.join(" ")} ${i.body}`.toLowerCase();
      return hay.includes(normalizedQuery);
    });
  }, [normalizedQuery]);

  // Auto-offer audio-only if we see sustained poor network quality while video is on.
  useEffect(() => {
    const shouldOffer = !audioOnly && camOn && poorStreak >= 3; // ~7.5s of poor
    setShowAudioOffer(shouldOffer);
  }, [poorStreak, audioOnly, camOn]);

  const recordingActive = Boolean(status?.recordingActive);
  const dualConsentOk = Boolean(
    status?.patientRecordingConsentedAt &&
    status?.therapistRecordingConsentedAt,
  );
  const iConsented =
    actorRole === "patient"
      ? Boolean(status?.patientRecordingConsentedAt)
      : Boolean(status?.therapistRecordingConsentedAt);

  const transcriptDualConsentOk = Boolean(
    status?.patientTranscriptionConsentedAt &&
    status?.therapistTranscriptionConsentedAt,
  );
  const iTranscriptConsented =
    actorRole === "patient"
      ? Boolean(status?.patientTranscriptionConsentedAt)
      : Boolean(status?.therapistTranscriptionConsentedAt);

  async function confirmRecordingConsent() {
    if (!recordAgreed) return;
    await recordRecordingConsent({
      actorClerkUserId: clerkUserId,
      sessionId,
      agreed: true,
    });
  }

  async function revoke() {
    await revokeRecordingConsent({ actorClerkUserId: clerkUserId, sessionId });
  }

  async function startStopRecording() {
    setRecordingBusy(true);
    try {
      if (recordingActive) {
        await stopRecording({ actorClerkUserId: clerkUserId, sessionId });
      } else {
        await startRecording({ actorClerkUserId: clerkUserId, sessionId });
      }
    } finally {
      setRecordingBusy(false);
    }
  }

  async function confirmTranscriptionConsent() {
    if (!transcriptionAgreed) return;
    await recordTranscriptConsent({
      actorClerkUserId: clerkUserId,
      sessionId,
      agreed: true,
    });
  }

  async function startLiveTranscription() {
    if (transcribing) return;
    setTranscribing(true);
    try {
      await setTranscriptionEnabled({
        actorClerkUserId: clerkUserId,
        sessionId,
        enabled: true,
      });

      // Fetch a short-lived token and connect from the browser without exposing the API key.
      const resp = await fetch("/api/transcription/assemblyai-token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expiresInSeconds: 120,
          maxSessionDurationSeconds: 3600,
        }),
      });
      const json = (await resp.json().catch(() => null)) as
        | { ok: true; token: string }
        | { ok: false; error: string }
        | null;
      if (!resp.ok || !json || !json.ok) throw new Error("token_failed");

      // Realtime WebSocket (16kHz PCM16 mono).
      const ws = new WebSocket(
        `wss://streaming.assemblyai.com/v3/ws?sample_rate=16000&diarization=true&token=${encodeURIComponent(json.token)}`,
      );
      wsRef.current = ws;

      ws.onmessage = (evt) => {
        try {
          const data: unknown = JSON.parse(String(evt.data));
          if (!data || typeof data !== "object") return;
          const obj = data as Record<string, unknown>;
          // Only store final transcript chunks to keep it clean.
          const type = (obj["message_type"] ?? obj["type"]) as unknown;
          const text = (obj["text"] ?? obj["transcript"] ?? "") as unknown;
          if (!text || typeof text !== "string") return;
          if (type && String(type).toLowerCase().includes("partial")) return;

          const speakerRaw = obj["speaker"];
          const speakerLabel =
            typeof speakerRaw === "string"
              ? speakerRaw
              : `Speaker ${typeof speakerRaw === "number" ? speakerRaw : "?"}`;
          const confidence =
            typeof obj["confidence"] === "number"
              ? (obj["confidence"] as number)
              : undefined;
          const startMs =
            typeof obj["start"] === "number"
              ? (obj["start"] as number)
              : undefined;
          const endMs =
            typeof obj["end"] === "number" ? (obj["end"] as number) : undefined;

          void upsertSegment({
            actorClerkUserId: clerkUserId,
            sessionId,
            speakerLabel: speakerLabel.slice(0, 40),
            speakerRole: undefined,
            text,
            confidence,
            startMs,
            endMs,
          });
        } catch {
          // ignore parsing errors
        }
      };

      ws.onclose = () => {
        wsRef.current = null;
        setTranscribing(false);
      };

      // Start sending microphone audio. (Initial implementation uses the therapist mic only; we will extend to mix remote audio tracks next.)
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const audioCtx = new AudioContext();
      const source = audioCtx.createMediaStreamSource(stream);
      const processor = audioCtx.createScriptProcessor(4096, 1, 1);

      source.connect(processor);
      processor.connect(audioCtx.destination);

      processor.onaudioprocess = (e) => {
        if (ws.readyState !== WebSocket.OPEN) return;
        // downsample to 16k
        const input = e.inputBuffer.getChannelData(0);
        const sampleRate = audioCtx.sampleRate;
        const outRate = 16000;
        const ratio = sampleRate / outRate;
        const outLength = Math.floor(input.length / ratio);
        const out = new Int16Array(outLength);
        for (let i = 0; i < outLength; i++) {
          const idx = Math.floor(i * ratio);
          const s = Math.max(-1, Math.min(1, input[idx] ?? 0));
          out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
        }
        ws.send(out.buffer);
      };
    } catch {
      setTranscribing(false);
    }
  }

  async function stopLiveTranscription() {
    try {
      wsRef.current?.close();
    } catch {}
    wsRef.current = null;
    setTranscribing(false);
    await setTranscriptionEnabled({
      actorClerkUserId: clerkUserId,
      sessionId,
      enabled: false,
    });
  }

  async function toggleMic() {
    const call = callRef.current;
    if (!call) return;
    const next = !micOn;
    setMicOn(next);
    await call.setLocalAudio(next);
  }

  async function toggleCam() {
    const call = callRef.current;
    if (!call) return;
    const next = !camOn;
    setCamOn(next);
    await call.setLocalVideo(next);
  }

  async function toggleScreen() {
    const call = callRef.current;
    if (!call) return;
    const next = !screenOn;
    setScreenOn(next);
    if (next) {
      await call.startScreenShare();
    } else {
      await call.stopScreenShare();
    }
  }

  async function switchToAudioOnly() {
    const call = callRef.current;
    if (!call) return;
    setAudioOnly(true);
    setShowAudioOffer(false);
    setCamOn(false);
    try {
      await call.setLocalVideo(false);
    } catch {
      // ignore
    }
    await setCallMode({
      actorClerkUserId: clerkUserId,
      sessionId,
      mode: "audio_only",
    });
    window.posthog?.capture?.("session_audio_only_enabled", {
      sessionId,
      actorRole,
    });
  }

  async function switchToVideo() {
    const call = callRef.current;
    if (!call) return;
    setAudioOnly(false);
    setCamOn(true);
    try {
      await call.setLocalVideo(true);
    } catch {
      // ignore
    }
    await setCallMode({
      actorClerkUserId: clerkUserId,
      sessionId,
      mode: "video",
    });
    window.posthog?.capture?.("session_audio_only_disabled", {
      sessionId,
      actorRole,
    });
  }

  return (
    <div className="grid h-full min-h-0 grid-rows-[auto_1fr] gap-2 overflow-hidden bg-background p-2 sm:p-3">
      <div className="flex min-h-0 flex-wrap items-center justify-between gap-2 rounded-md border bg-card px-3 py-2 shadow-sm">
        <div className="flex items-center gap-2">
          <Wifi className="size-4 text-muted-foreground" aria-hidden="true" />
          <Badge variant={qualityLabel.variant} className="whitespace-nowrap">
            {qualityLabel.label}
          </Badge>
          <span
            className={cn(
              "text-xs text-muted-foreground",
              joined ? "" : "text-destructive",
            )}
          >
            {joined ? "Connected" : "Connecting"}
          </span>
          {timeHint ? (
            <span className="ml-2 text-xs text-muted-foreground">
              {timeHint}
            </span>
          ) : null}
          {audioOnly ? (
            <Badge
              variant="secondary"
              className="ml-2 inline-flex items-center gap-2"
            >
              <Headphones className="size-3" aria-hidden="true" />
              Audio-only
            </Badge>
          ) : null}
          {recordingActive ? (
            <Badge
              variant="destructive"
              className="ml-2 inline-flex items-center gap-2"
            >
              <CircleDot className="size-3" aria-hidden="true" />
              Recording
            </Badge>
          ) : null}
          {actorRole === "therapist" && crisisEvent ? (
            <Badge
              variant="destructive"
              className="ml-2 inline-flex items-center gap-2"
            >
              <ShieldAlert className="size-3" aria-hidden="true" />
              Crisis
            </Badge>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => void toggleMic()}>
            {micOn ? (
              <Mic className="mr-2 size-4" aria-hidden="true" />
            ) : (
              <MicOff className="mr-2 size-4" aria-hidden="true" />
            )}
            {micOn ? "Mute" : "Unmute"}
          </Button>
          <Button size="sm" variant="outline" onClick={() => void toggleCam()}>
            {camOn ? (
              <Video className="mr-2 size-4" aria-hidden="true" />
            ) : (
              <VideoOff className="mr-2 size-4" aria-hidden="true" />
            )}
            {camOn ? "Camera" : "Camera off"}
          </Button>
          {audioOnly ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => void switchToVideo()}
            >
              <Video className="mr-2 size-4" aria-hidden="true" />
              Return to video
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              onClick={() => void switchToAudioOnly()}
            >
              <Headphones className="mr-2 size-4" aria-hidden="true" />
              Audio-only
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            onClick={() => void toggleScreen()}
          >
            <MonitorUp className="mr-2 size-4" aria-hidden="true" />
            {screenOn ? "Stop share" : "Share"}
          </Button>
          <Button size="sm" variant="destructive" onClick={() => void leave()}>
            <PhoneOff className="mr-2 size-4" aria-hidden="true" />
            Leave
          </Button>
          {actorRole === "therapist" ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                const reason = window.prompt(
                  "Reason for extension (required):",
                  "Clinically necessary",
                );
                if (!reason) return;
                void extendSession({
                  actorClerkUserId: clerkUserId,
                  sessionId,
                  extendMinutes: 5,
                  reason,
                });
                setWarnedEnd(false);
                setWarnedFive(false);
                setWarnedTen(false);
                setTimeHint("Session extended by 5 minutes.");
              }}
            >
              Extend +5
            </Button>
          ) : null}
        </div>
      </div>

      <div className="grid min-h-0 grid-cols-1 gap-2 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="relative min-h-[360px] overflow-hidden rounded-md border bg-black lg:min-h-0">
          {showAudioOffer ? (
            <div className="absolute left-3 top-3 z-10 rounded-md border bg-background/95 p-3 text-sm shadow-sm backdrop-blur">
              <p className="font-medium">Connection looks weak</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Switch to audio-only for a steadier call.
              </p>
              <div className="mt-2 flex items-center gap-2">
                <Button size="sm" onClick={() => void switchToAudioOnly()}>
                  Switch
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setShowAudioOffer(false)}
                >
                  Not now
                </Button>
              </div>
            </div>
          ) : null}

          <div
            ref={containerRef}
            className={cn("h-full w-full", audioOnly ? "hidden" : "")}
          />

          {audioOnly ? (
            <div className="flex h-full items-center justify-center p-8">
              <div className="text-center">
                <Avatar className="mx-auto size-20">
                  <AvatarFallback className="bg-primary/10 text-primary">
                    {actorRole === "therapist" ? "T" : "P"}
                  </AvatarFallback>
                </Avatar>
                <p className="mt-4 text-sm font-semibold">Audio-only mode</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Video is paused to improve stability. Chat stays available.
                </p>
                <div className="mt-4 flex items-center justify-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void toggleMic()}
                  >
                    {micOn ? (
                      <Mic className="mr-2 size-4" aria-hidden="true" />
                    ) : (
                      <MicOff className="mr-2 size-4" aria-hidden="true" />
                    )}
                    {micOn ? "Mute" : "Unmute"}
                  </Button>
                </div>
              </div>
            </div>
          ) : null}
        </div>
        <div className="min-h-0 space-y-3 overflow-y-auto pr-1">
          <div className="rounded-md border bg-card p-3 text-sm">
            <p className="text-sm font-medium">Session recording</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Recording requires consent from both you and your clinician. You
              can revoke consent at any time.
            </p>

            <div className="mt-3 flex items-start gap-3">
              <Checkbox
                id="recording-consent"
                checked={recordAgreed}
                onCheckedChange={(v) => setRecordAgreed(Boolean(v))}
              />
              <label htmlFor="recording-consent" className="text-sm">
                I consent to recording this session.
              </label>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={!recordAgreed || iConsented}
                onClick={() => void confirmRecordingConsent()}
              >
                I consent
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={!iConsented}
                onClick={() => void revoke()}
              >
                Revoke consent
              </Button>
              <span className="text-xs text-muted-foreground">
                {dualConsentOk
                  ? "Dual consent captured."
                  : "Waiting for both consents."}
              </span>
            </div>

            {actorRole === "therapist" ? (
              <div className="mt-3 flex items-center gap-2">
                <Button
                  size="sm"
                  disabled={!dualConsentOk || recordingBusy}
                  onClick={() => void startStopRecording()}
                >
                  {recordingActive ? "Stop recording" : "Start recording"}
                </Button>
                {recordingActive ? (
                  <span className="text-xs text-muted-foreground">
                    Visible indicator is shown during recording.
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="rounded-md border bg-card p-3 text-sm">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-medium">Live transcript</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Transcription is PHI. It requires patient opt-in consent.
                </p>
              </div>
              {actorRole === "therapist" ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setTranscriptOpen((v) => !v)}
                >
                  {transcriptOpen ? "Hide" : "Show"}
                </Button>
              ) : null}
            </div>

            <div className="mt-3 flex items-start gap-3">
              <Checkbox
                id="transcription-consent"
                checked={transcriptionAgreed}
                onCheckedChange={(v) => setTranscriptionAgreed(Boolean(v))}
              />
              <label htmlFor="transcription-consent" className="text-sm">
                I consent to live transcription for this session.
              </label>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={!transcriptionAgreed || iTranscriptConsented}
                onClick={() => void confirmTranscriptionConsent()}
              >
                I consent
              </Button>
              <span className="text-xs text-muted-foreground">
                {transcriptDualConsentOk
                  ? "Dual consent captured."
                  : "Waiting for both consents."}
              </span>
            </div>

            {actorRole === "therapist" ? (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  disabled={!transcriptDualConsentOk || transcribing}
                  onClick={() => void startLiveTranscription()}
                >
                  Start
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!transcribing}
                  onClick={() => void stopLiveTranscription()}
                >
                  Stop
                </Button>
              </div>
            ) : null}

            {transcriptOpen ? (
              <div className="mt-3 max-h-56 overflow-auto rounded-md border bg-background p-2 text-xs">
                {segments.length === 0 ? (
                  <p className="text-muted-foreground">No transcript yet.</p>
                ) : (
                  segments.slice(-200).map((s) => {
                    const confidence =
                      typeof s.confidence === "number" ? s.confidence : null;
                    const low = confidence !== null && confidence < 0.8;
                    return (
                      <div
                        key={String(s._id)}
                        className="border-b py-2 last:border-b-0"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="font-semibold">{s.speakerLabel}</p>
                          {low ? (
                            <span className="text-[10px] text-destructive">
                              Low confidence
                            </span>
                          ) : null}
                        </div>
                        {editingId === String(s._id) ? (
                          <div className="mt-2 space-y-2">
                            <Textarea
                              value={editingText}
                              onChange={(e) => setEditingText(e.target.value)}
                              rows={3}
                              className="text-sm"
                            />
                            <div className="flex items-center gap-2">
                              <Button
                                size="sm"
                                onClick={() => {
                                  void editSegment({
                                    actorClerkUserId: clerkUserId,
                                    segmentId: s._id,
                                    editedText: editingText,
                                  }).then(() => setEditingId(null));
                                }}
                              >
                                Save
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setEditingId(null)}
                              >
                                Cancel
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <p className="mt-1 whitespace-pre-wrap text-sm">
                            {s.editedText ?? s.text}
                          </p>
                        )}

                        {actorRole === "therapist" &&
                        editingId !== String(s._id) ? (
                          <div className="mt-2 flex items-center gap-2">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                const note = window.prompt(
                                  "Marker note (shown to staff):",
                                  "Important moment",
                                );
                                if (!note) return;
                                void addMarker({
                                  actorClerkUserId: clerkUserId,
                                  sessionId,
                                  segmentId: s._id,
                                  note,
                                });
                              }}
                            >
                              Mark
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setEditingId(String(s._id));
                                setEditingText(s.editedText ?? s.text);
                              }}
                            >
                              Edit
                            </Button>
                          </div>
                        ) : null}
                      </div>
                    );
                  })
                )}
              </div>
            ) : null}
          </div>

          <div className="h-[360px] min-h-0 lg:h-[420px]">
            <SessionChat clerkUserId={clerkUserId} sessionId={sessionId} />
          </div>

          {actorRole === "therapist" ? (
            <div className="rounded-md border bg-card">
              <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-muted-foreground">
                    Quick tools
                  </span>
                  {crisisNudge ? (
                    <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-[10px] font-semibold text-destructive">
                      Suggested
                    </span>
                  ) : null}
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const next = !toolsCollapsed;
                      setToolsCollapsed(next);
                      void updateSettings({
                        clerkUserId: clerkUserId,
                        patch: { therapistToolsPanelCollapsed: next },
                      });
                    }}
                  >
                    {toolsCollapsed ? "Open" : "Collapse"}
                  </Button>
                </div>
              </div>

              {!toolsCollapsed ? (
                <div className="space-y-3 p-3">
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant={toolsTab === "tools" ? "default" : "outline"}
                      onClick={() => setToolsTab("tools")}
                    >
                      Library
                    </Button>
                    <Button
                      size="sm"
                      variant={toolsTab === "jot" ? "default" : "outline"}
                      onClick={() => setToolsTab("jot")}
                    >
                      Quick jot
                    </Button>
                    <Button
                      size="sm"
                      variant={toolsTab === "moments" ? "default" : "outline"}
                      onClick={() => setToolsTab("moments")}
                    >
                      Moments
                    </Button>
                  </div>

                  {toolsTab === "tools" ? (
                    <div className="space-y-3">
                      {actorRole === "therapist" && crisisEvent ? (
                        <div className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-semibold text-destructive">
                                Crisis escalation detected
                              </p>
                              <p className="mt-1 text-xs text-muted-foreground">
                                Category:{" "}
                                <span className="font-medium">
                                  {crisisEvent.category}
                                </span>{" "}
                                {typeof crisisEvent.confidence === "number" ? (
                                  <span className="text-muted-foreground">
                                    ({Math.round(crisisEvent.confidence * 100)}%
                                    signal)
                                  </span>
                                ) : null}
                              </p>
                            </div>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                const reason = window.prompt(
                                  "Mark as non-crisis. Why?",
                                  "Context / negation / false positive",
                                );
                                if (!reason) return;
                                void dismissCrisis({
                                  actorClerkUserId: clerkUserId,
                                  crisisEventId: crisisEvent.crisisEventId,
                                  reason,
                                });
                              }}
                            >
                              Mark non-crisis
                            </Button>
                          </div>

                          <p className="mt-2 text-xs text-muted-foreground">
                            Context snippet (PHI):
                          </p>
                          <p className="mt-1 line-clamp-4 text-xs">
                            {crisisEvent.snippet}
                          </p>

                          <div className="mt-3 flex flex-wrap gap-2">
                            <Button
                              size="sm"
                              variant="destructive"
                              onClick={() =>
                                void addCrisisAction({
                                  actorClerkUserId: clerkUserId,
                                  crisisEventId: crisisEvent.crisisEventId,
                                  actionType: "called_988",
                                })
                              }
                            >
                              Called 988
                            </Button>
                            <Button
                              size="sm"
                              variant="destructive"
                              onClick={() =>
                                void addCrisisAction({
                                  actorClerkUserId: clerkUserId,
                                  crisisEventId: crisisEvent.crisisEventId,
                                  actionType: "called_911",
                                })
                              }
                            >
                              Called 911
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                void addCrisisAction({
                                  actorClerkUserId: clerkUserId,
                                  crisisEventId: crisisEvent.crisisEventId,
                                  actionType: "safety_plan_completed",
                                })
                              }
                            >
                              Safety plan done
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                void addCrisisAction({
                                  actorClerkUserId: clerkUserId,
                                  crisisEventId: crisisEvent.crisisEventId,
                                  actionType: "sent_to_er",
                                })
                              }
                            >
                              Sent to ER
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                void addCrisisAction({
                                  actorClerkUserId: clerkUserId,
                                  crisisEventId: crisisEvent.crisisEventId,
                                  actionType: "welfare_check_requested",
                                })
                              }
                            >
                              Welfare check
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                void addCrisisAction({
                                  actorClerkUserId: clerkUserId,
                                  crisisEventId: crisisEvent.crisisEventId,
                                  actionType: "mandatory_report_filed",
                                })
                              }
                            >
                              Report filed
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                const note = window.prompt(
                                  "Other action (optional note):",
                                  "",
                                );
                                void addCrisisAction({
                                  actorClerkUserId: clerkUserId,
                                  crisisEventId: crisisEvent.crisisEventId,
                                  actionType: "other",
                                  note: note ? note.slice(0, 2000) : undefined,
                                });
                              }}
                            >
                              Other
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                const outcomeRaw = window.prompt(
                                  "Resolve crisis event. Outcome (resolved_in_session / hospitalized / er_referred / welfare_check / follow_up_scheduled / unknown):",
                                  "resolved_in_session",
                                );
                                if (!outcomeRaw) return;
                                const allowedOutcomes = [
                                  "resolved_in_session",
                                  "hospitalized",
                                  "er_referred",
                                  "welfare_check",
                                  "follow_up_scheduled",
                                  "unknown",
                                ] as const;
                                type Outcome = (typeof allowedOutcomes)[number];
                                if (
                                  !allowedOutcomes.includes(
                                    outcomeRaw as Outcome,
                                  )
                                ) {
                                  window.alert("Invalid outcome.");
                                  return;
                                }
                                const outcome = outcomeRaw as Outcome;
                                const note = window.prompt(
                                  "Resolution note (optional):",
                                  "",
                                );
                                void resolveCrisis({
                                  actorClerkUserId: clerkUserId,
                                  crisisEventId: crisisEvent.crisisEventId,
                                  outcome,
                                  note: note ? note.slice(0, 2000) : undefined,
                                });
                              }}
                            >
                              Resolve
                            </Button>
                          </div>

                          <p className="mt-3 text-xs text-muted-foreground">
                            Crisis checklist is shown below. Document actions as
                            you go.
                          </p>
                        </div>
                      ) : null}

                      <input
                        value={toolsQuery}
                        onChange={(e) => setToolsQuery(e.target.value)}
                        placeholder="Search tools (Ctrl/Cmd+K)…"
                        className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        onKeyDown={(e) => {
                          if (
                            (e.ctrlKey || e.metaKey) &&
                            e.key.toLowerCase() === "k"
                          ) {
                            e.preventDefault();
                          }
                        }}
                      />

                      {crisisNudge ? (
                        <div className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm">
                          <p className="font-medium text-destructive">
                            {crisisNudge.title}
                          </p>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {crisisNudge.body}
                          </p>
                        </div>
                      ) : null}

                      <div className="max-h-64 space-y-2 overflow-auto">
                        {toolItems.slice(0, 40).map((i) => (
                          <div key={i.id} className="rounded-md border p-3">
                            <p className="text-sm font-semibold">{i.title}</p>
                            <p className="mt-1 text-xs text-muted-foreground">
                              {i.body}
                            </p>
                            {i.kind === "worksheet" ? (
                              <div className="mt-2">
                                <Button
                                  size="sm"
                                  onClick={() =>
                                    void sendChat({
                                      actorClerkUserId: clerkUserId,
                                      sessionId,
                                      body: `Worksheet: ${i.title}\n\n${i.body}`,
                                    })
                                  }
                                >
                                  Share with patient
                                </Button>
                              </div>
                            ) : null}
                          </div>
                        ))}
                        {toolItems.length === 0 ? (
                          <p className="text-sm text-muted-foreground">
                            No matches.
                          </p>
                        ) : null}
                      </div>
                    </div>
                  ) : null}

                  {toolsTab === "jot" ? (
                    <div className="space-y-2">
                      <Textarea
                        value={jot}
                        onChange={(e) => setJot(e.target.value)}
                        rows={8}
                        placeholder="Quick jot notes (auto-saved)…"
                      />
                      <p className="text-xs text-muted-foreground">
                        {jotStatus === "saving"
                          ? "Saving…"
                          : jotStatus === "saved"
                            ? "Saved"
                            : ""}
                      </p>
                    </div>
                  ) : null}

                  {toolsTab === "moments" ? (
                    <div className="space-y-2">
                      <Button
                        size="sm"
                        onClick={() => {
                          const title = window.prompt(
                            "Moment title:",
                            "Key moment",
                          );
                          if (!title) return;
                          void addMoment({
                            actorClerkUserId: clerkUserId,
                            sessionId,
                            title,
                          });
                        }}
                      >
                        Add moment
                      </Button>

                      <div className="max-h-64 space-y-2 overflow-auto">
                        {moments.map((m) => (
                          <div
                            key={String(m._id)}
                            className="flex items-start justify-between gap-2 rounded-md border p-3"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold">
                                {m.title}
                              </p>
                              {m.note ? (
                                <p className="mt-1 text-xs text-muted-foreground">
                                  {m.note}
                                </p>
                              ) : null}
                            </div>
                            <Button
                              size="icon"
                              variant="outline"
                              onClick={() =>
                                void deleteMoment({
                                  actorClerkUserId: clerkUserId,
                                  momentId: m._id,
                                })
                              }
                            >
                              ×
                            </Button>
                          </div>
                        ))}
                        {moments.length === 0 ? (
                          <p className="text-sm text-muted-foreground">
                            No moments yet.
                          </p>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
