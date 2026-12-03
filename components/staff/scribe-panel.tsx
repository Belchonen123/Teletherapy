"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { Loader2, Wand2 } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";

export function ScribePanel({
  clerkUserId,
  noteId,
  disabled,
}: {
  clerkUserId: string;
  noteId: Id<"notes">;
  disabled?: boolean;
}) {
  const createDraft = useMutation(api.scribe.createSandboxDraft);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  return (
    <div className="rounded-md border bg-card p-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold">Scribe sandbox draft</p>
          <p className="text-xs text-muted-foreground">
            Uses transcript evidence and leaves the note unsigned for clinician
            review.
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          disabled={disabled || busy}
          onClick={async () => {
            setBusy(true);
            setMessage(null);
            try {
              const result = await createDraft({
                actorClerkUserId: clerkUserId,
                noteId,
              });
              setMessage(
                result.noteVersionId
                  ? `Draft created (${result.confidence} transcript confidence).`
                  : "Scribe escalated this note for review.",
              );
            } catch (error) {
              setMessage(
                error instanceof Error ? error.message : "Could not draft note.",
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? (
            <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />
          ) : (
            <Wand2 className="mr-2 size-4" aria-hidden="true" />
          )}
          Scribe draft
        </Button>
      </div>
      {message ? (
        <p className="mt-3 text-xs text-muted-foreground">{message}</p>
      ) : null}
    </div>
  );
}
