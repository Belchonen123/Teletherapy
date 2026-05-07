"use client";

import { useEffect, useMemo, useState } from "react";

type MediaStatus = "idle" | "ok" | "blocked" | "error";

export function PreJoinDeviceTest({
  onReadyChange,
}: {
  onReadyChange: (ready: boolean) => void;
}) {
  const [camStatus, setCamStatus] = useState<MediaStatus>("idle");
  const [micStatus, setMicStatus] = useState<MediaStatus>("idle");
  const [stream, setStream] = useState<MediaStream | null>(null);

  const ready = useMemo(
    () => camStatus === "ok" && micStatus === "ok",
    [camStatus, micStatus],
  );

  useEffect(() => {
    onReadyChange(ready);
  }, [onReadyChange, ready]);

  useEffect(() => {
    return () => {
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [stream]);

  async function requestDevices() {
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: true,
      });
      setStream(s);
      setCamStatus("ok");
      setMicStatus("ok");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "permission_error";
      if (
        msg.toLowerCase().includes("denied") ||
        msg.toLowerCase().includes("permission")
      ) {
        setCamStatus("blocked");
        setMicStatus("blocked");
      } else {
        setCamStatus("error");
        setMicStatus("error");
      }
    }
  }

  return (
    <div className="grid gap-3 rounded-md border bg-card p-4">
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm font-medium">Device check</p>
        <button
          type="button"
          className="rounded-md border border-input bg-background px-3 py-1 text-sm hover:bg-accent"
          onClick={() => void requestDevices()}
        >
          Test camera + mic
        </button>
      </div>

      <div className="grid gap-2 text-sm text-muted-foreground">
        <p>
          Camera:{" "}
          <span className={camStatus === "ok" ? "text-foreground" : ""}>
            {camStatus}
          </span>
        </p>
        <p>
          Microphone:{" "}
          <span className={micStatus === "ok" ? "text-foreground" : ""}>
            {micStatus}
          </span>
        </p>
        <p className="text-xs">
          If your browser asks for permissions, choose Allow. iOS Safari works
          best when you disable Low Power Mode.
        </p>
      </div>
    </div>
  );
}
