"use client";

import { useEffect, useRef, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

function formatWait(sinceMs: number | null) {
  if (!sinceMs) return "";
  const seconds = Math.max(0, Math.floor((Date.now() - sinceMs) / 1000));
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (mins <= 0) return `${secs}s`;
  return `${mins}m ${secs.toString().padStart(2, "0")}s`;
}

type AmbientHandle = { stop: () => void };

function startAmbient(): AmbientHandle {
  const AudioCtx =
    window.AudioContext ||
    (window as Window & { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) {
    return { stop: () => {} };
  }
  const ctx = new AudioCtx();

  const oscillator = ctx.createOscillator();
  oscillator.type = "sine";
  oscillator.frequency.value = 110;

  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 280;

  const gain = ctx.createGain();
  gain.gain.value = 0.02;

  oscillator.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);

  oscillator.start();

  return {
    stop: () => {
      try {
        oscillator.stop();
      } catch {}
      try {
        ctx.close();
      } catch {}
    },
  };
}

export function WaitingRoom({
  therapistDisplayName,
  therapistCredentials,
  statusMessage,
  waitingSince,
  admitted,
  onLeave,
  onSendMessage,
  canSendMessage,
}: {
  therapistDisplayName: string;
  therapistCredentials: string;
  statusMessage: string;
  waitingSince: number | null;
  admitted: boolean;
  onLeave: () => void;
  onSendMessage: (body: string) => Promise<void>;
  canSendMessage: boolean;
}) {
  const [, setNowTick] = useState(0);
  const [ambientOn, setAmbientOn] = useState(false);
  const ambientRef = useRef<AmbientHandle | null>(null);

  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    const t = setInterval(() => setNowTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!ambientOn) {
      ambientRef.current?.stop();
      ambientRef.current = null;
      return;
    }
    ambientRef.current?.stop();
    ambientRef.current = startAmbient();
    return () => {
      ambientRef.current?.stop();
      ambientRef.current = null;
    };
  }, [ambientOn]);

  // `nowTick` forces the displayed wait time to update once per second.
  const waitLabel = formatWait(waitingSince);

  async function send() {
    const trimmed = body.trim();
    if (!trimmed) return;
    setSending(true);
    try {
      await onSendMessage(trimmed);
      setBody("");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="relative overflow-hidden rounded-lg border bg-card">
      <div
        className={cn(
          "absolute inset-0 opacity-70",
          "bg-[radial-gradient(900px_circle_at_10%_10%,hsl(var(--primary)/0.18),transparent_60%),radial-gradient(700px_circle_at_80%_20%,hsl(var(--accent)/0.14),transparent_55%),linear-gradient(180deg,hsl(var(--background)),hsl(var(--muted)/0.25))]",
        )}
        aria-hidden="true"
      />

      <div className="relative grid gap-4 p-5 sm:p-6">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">Waiting room</p>
            <p className="mt-1 truncate text-lg font-semibold">
              {therapistDisplayName}{" "}
              {therapistCredentials ? `(${therapistCredentials})` : ""}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {statusMessage}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => setAmbientOn((v) => !v)}
              title={
                ambientOn ? "Turn off ambient sound" : "Turn on ambient sound"
              }
            >
              {ambientOn ? (
                <Volume2 className="size-4" aria-hidden="true" />
              ) : (
                <VolumeX className="size-4" aria-hidden="true" />
              )}
            </Button>
            <Button type="button" variant="outline" onClick={onLeave}>
              Leave waiting room
            </Button>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
          <Card className="relative overflow-hidden p-4">
            <p className="text-sm font-medium">A quick breath while you wait</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Inhale 4 seconds, hold 2, exhale 6. Repeat.
            </p>
            <div className="mt-4 flex items-center justify-center">
              <div className="relative flex size-36 items-center justify-center">
                <div className="absolute inset-0 rounded-full bg-primary/10 blur-[1px]" />
                <div className="breath-circle absolute inset-2 rounded-full bg-primary/15" />
                <div className="relative text-center">
                  <p className="text-xs text-muted-foreground">Wait time</p>
                  <p className="mt-1 text-lg font-semibold">
                    {waitLabel || "Just now"}
                  </p>
                </div>
              </div>
            </div>
            <style>{`
              @keyframes breathe {
                0% { transform: scale(0.86); opacity: 0.55; }
                45% { transform: scale(1.0); opacity: 0.75; }
                65% { transform: scale(1.0); opacity: 0.75; }
                100% { transform: scale(0.86); opacity: 0.55; }
              }
              .breath-circle { animation: breathe 12s ease-in-out infinite; }
            `}</style>
          </Card>

          <Card className="p-4">
            <p className="text-sm font-medium">What to expect</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Your therapist will admit you when they&apos;re ready. Most visits
              are about 50 minutes.
            </p>

            <div className="mt-4">
              <p className="text-xs font-medium text-muted-foreground">
                Message your therapist
              </p>
              <div className="mt-2 flex gap-2">
                <Input
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="Type a quick note (optional)"
                  disabled={!canSendMessage}
                  aria-label="Message your therapist"
                />
                <Button
                  type="button"
                  onClick={() => void send()}
                  disabled={!canSendMessage || sending || !body.trim()}
                >
                  Send
                </Button>
              </div>
              {!canSendMessage ? (
                <p className="mt-2 text-xs text-muted-foreground">
                  Messaging is unavailable.
                </p>
              ) : null}
            </div>

            {admitted ? (
              <div className="mt-4 rounded-md border border-primary/25 bg-primary/5 p-3 text-sm">
                <p className="font-medium text-foreground">
                  You&apos;re admitted.
                </p>
                <p className="mt-1 text-muted-foreground">
                  You can join the session now.
                </p>
              </div>
            ) : null}
          </Card>
        </div>
      </div>
    </div>
  );
}
