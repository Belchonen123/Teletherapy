"use client";

import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Send } from "lucide-react";
import { DateTime } from "luxon";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export function SessionChat({
  clerkUserId,
  sessionId,
}: {
  clerkUserId: string;
  sessionId: Id<"sessions">;
}) {
  const rawMessages = useQuery(api.video.listMessages, {
    actorClerkUserId: clerkUserId,
    sessionId,
  });
  const messages = useMemo(() => rawMessages ?? [], [rawMessages]);
  const send = useMutation(api.video.sendMessage);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);

  const items = useMemo(() => messages.slice(-200), [messages]);

  async function submit() {
    const body = text.trim();
    if (!body) return;
    setSending(true);
    try {
      await send({ actorClerkUserId: clerkUserId, sessionId, body });
      setText("");
      window.setTimeout(
        () =>
          endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }),
        50,
      );
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex h-full flex-col rounded-md border bg-card">
      <div className="border-b px-3 py-2 text-xs font-semibold text-muted-foreground">
        Chat
      </div>
      <div className="flex-1 space-y-2 overflow-auto px-3 py-3">
        {items.length === 0 ? (
          <p className="text-sm text-muted-foreground">No messages yet.</p>
        ) : (
          items.map((m) => {
            const mine = m.senderClerkUserId === clerkUserId;
            return (
              <div
                key={String(m._id)}
                className={cn("flex", mine ? "justify-end" : "justify-start")}
              >
                <div
                  className={cn(
                    "max-w-[85%] rounded-md px-3 py-2 text-sm",
                    mine ? "bg-primary text-primary-foreground" : "bg-muted",
                  )}
                >
                  <p className="whitespace-pre-wrap break-words">{m.body}</p>
                  <p
                    className={cn(
                      "mt-1 text-[10px] opacity-70",
                      mine
                        ? "text-primary-foreground"
                        : "text-muted-foreground",
                    )}
                  >
                    {DateTime.fromMillis(m.createdAt).toLocaleString(
                      DateTime.TIME_SIMPLE,
                    )}
                  </p>
                </div>
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>
      <div className="flex items-center gap-2 border-t p-2">
        <Input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Type a message…"
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void submit();
            }
          }}
        />
        <Button size="icon" onClick={() => void submit()} disabled={sending}>
          <Send className="size-4" aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}
