"use client";

import { FormEvent, useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { Calendar, Loader2, Send } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/convex/_generated/api";
import { type Id } from "@/convex/_generated/dataModel";

type RecipientKind = "therapist" | "supervisor" | "admin";

function formatMessageTime(timestamp: number) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(timestamp);
}

function parseRecipient(value: string) {
  const [kind, id] = value.split(":") as [RecipientKind | undefined, string?];

  if (!kind || !id) {
    return null;
  }

  if (kind === "therapist") {
    return {
      recipientKind: kind,
      therapistId: id as Id<"therapists">,
      staffClerkUserId: undefined,
    };
  }

  return {
    recipientKind: kind,
    therapistId: undefined,
    staffClerkUserId: id,
  };
}

export function PatientMessagesClient({
  actorClerkUserId,
}: {
  actorClerkUserId: string;
}) {
  const mailbox = useQuery(api.secureMessages.getPatientMailbox, {
    actorClerkUserId,
  });
  const sendMessage = useMutation(api.secureMessages.sendPatientMessage);
  const [recipientKey, setRecipientKey] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [isSending, setIsSending] = useState(false);

  const selectedRecipient = useMemo(
    () => mailbox?.recipients.find((recipient) => recipient.key === recipientKey),
    [mailbox?.recipients, recipientKey],
  );

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSent(false);

    const parsed = parseRecipient(recipientKey);
    if (!parsed) {
      setError("Choose who this message should go to.");
      return;
    }

    if (body.trim().length < 2) {
      setError("Write a message before sending.");
      return;
    }

    setIsSending(true);
    try {
      await sendMessage({
        actorClerkUserId,
        recipientKind: parsed.recipientKind,
        therapistId: parsed.therapistId,
        staffClerkUserId: parsed.staffClerkUserId,
        subject,
        body,
      });
      setSubject("");
      setBody("");
      setSent(true);
    } catch (sendError) {
      setError(
        sendError instanceof Error
          ? sendError.message
          : "Message could not be sent.",
      );
    } finally {
      setIsSending(false);
    }
  }

  if (mailbox === undefined) {
    return (
      <Card>
        <CardContent className="flex items-center gap-2 p-5 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          Loading messages...
        </CardContent>
      </Card>
    );
  }

  if (!mailbox) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>No patient context</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          Open your patient account before using secure messages.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>Compose secure message</CardTitle>
              <p className="mt-1 text-sm text-muted-foreground">
                Choose your therapist, a supervisor, or admin support.
              </p>
            </div>
            {selectedRecipient ? (
              <Badge variant="outline">{selectedRecipient.description}</Badge>
            ) : null}
          </div>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid gap-2">
              <label htmlFor="recipient" className="text-sm font-medium">
                Send to
              </label>
              <select
                id="recipient"
                value={recipientKey}
                onChange={(event) => setRecipientKey(event.target.value)}
                className="h-11 rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">Choose recipient...</option>
                {mailbox.recipients.map((recipient) => (
                  <option key={recipient.key} value={recipient.key}>
                    {recipient.label} - {recipient.description}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid gap-2">
              <label htmlFor="subject" className="text-sm font-medium">
                Subject
              </label>
              <input
                id="subject"
                value={subject}
                onChange={(event) => setSubject(event.target.value)}
                placeholder="Question about my care, appointment, or billing..."
                className="h-11 rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>

            <div className="grid gap-2">
              <label htmlFor="message" className="text-sm font-medium">
                Message
              </label>
              <textarea
                id="message"
                value={body}
                onChange={(event) => setBody(event.target.value)}
                rows={5}
                placeholder="Write your secure message..."
                className="min-h-32 rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>

            {error ? <p className="text-sm font-medium text-destructive">{error}</p> : null}
            {sent ? (
              <p className="text-sm font-medium text-primary">
                Message sent. It now appears in your inbox.
              </p>
            ) : null}

            <Button type="submit" disabled={isSending}>
              {isSending ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <Send className="size-4" aria-hidden="true" />
              )}
              Send secure message
            </Button>
          </form>
        </CardContent>
      </Card>

      <div className="space-y-3">
        <h2 className="text-xl font-semibold tracking-normal">Inbox</h2>
        {mailbox.threads.length > 0 ? (
          mailbox.threads.map((thread) => (
            <Card key={thread._id}>
              <CardHeader className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-base">{thread.subject}</CardTitle>
                    <p className="mt-1 text-sm text-muted-foreground">
                      To {thread.recipientLabel}
                    </p>
                  </div>
                  <Badge variant="outline">
                    {formatMessageTime(thread.lastMessageAt)}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm leading-6">
                  {thread.latestMessage?.body ?? "No message body."}
                </p>
                <Badge variant="secondary" className="capitalize">
                  {thread.recipientKind}
                </Badge>
              </CardContent>
            </Card>
          ))
        ) : (
          <Card>
            <CardHeader>
              <CardTitle>No messages yet</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-sm text-muted-foreground">
              <p>
                Use the compose form above to send a secure message to your
                therapist, a supervisor, or admin support.
              </p>
              <Button asChild variant="outline">
                <Link href="/patient/appointments">
                  <Calendar className="size-4" aria-hidden="true" />
                  Open visits
                </Link>
              </Button>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
