"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { Sparkles, Send, Save } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";

export function DenialAppealClient(props: {
  clerkUserId: string;
  claimId: Id<"claims">;
}) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<string>("");

  const appealRow = useQuery(api.appeals._getByClaimForStaff, {
    actorClerkUserId: props.clerkUserId,
    claimId: props.claimId,
  });

  const upsert = useMutation(api.appeals.upsertForDeniedClaim);
  const update = useMutation(api.appeals.updateAppeal);
  const gen = useAction(api.appeals.generateAppealDraft);

  useEffect(() => {
    if (
      appealRow?.draftLetterText !== undefined &&
      appealRow.draftLetterText !== null
    ) {
      setDraft(appealRow.draftLetterText);
    }
  }, [appealRow?.draftLetterText]);

  const deadline = appealRow?.timelyFilingDeadlineIso ?? null;
  const daysToDeadline = useMemo(() => {
    if (!deadline) return null;
    const ms = Date.parse(`${deadline}T00:00:00Z`);
    if (Number.isNaN(ms)) return null;
    return Math.floor((ms - Date.now()) / (24 * 60 * 60 * 1000));
  }, [deadline]);

  async function ensureAppeal() {
    if (appealRow) return appealRow._id as Id<"appeals">;
    const res = await upsert({
      actorClerkUserId: props.clerkUserId,
      claimId: props.claimId,
    });
    return res.appealId as Id<"appeals">;
  }

  async function generate() {
    setError(null);
    startTransition(() => {
      void (async () => {
        try {
          const appealId = await ensureAppeal();
          await gen({ actorClerkUserId: props.clerkUserId, appealId });
        } catch (e) {
          setError(
            e instanceof Error ? e.message : "Could not generate draft.",
          );
        }
      })();
    });
  }

  async function saveDraft() {
    setError(null);
    startTransition(() => {
      void (async () => {
        try {
          const appealId = await ensureAppeal();
          await update({
            actorClerkUserId: props.clerkUserId,
            appealId,
            draftLetterText: draft,
          });
        } catch (e) {
          setError(e instanceof Error ? e.message : "Could not save.");
        }
      })();
    });
  }

  async function markFiled() {
    setError(null);
    startTransition(() => {
      void (async () => {
        try {
          const appealId = await ensureAppeal();
          await update({
            actorClerkUserId: props.clerkUserId,
            appealId,
            status: "filed",
          });
        } catch (e) {
          setError(e instanceof Error ? e.message : "Could not update status.");
        }
      })();
    });
  }

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card className="p-4">
        <p className="text-sm font-semibold">Appeal status</p>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          <Badge variant="secondary">{appealRow?.status ?? "draft"}</Badge>
          {deadline ? (
            <Badge
              variant={
                daysToDeadline !== null && daysToDeadline <= 7
                  ? "destructive"
                  : "outline"
              }
            >
              Deadline: {deadline}
            </Badge>
          ) : null}
          {daysToDeadline !== null ? (
            <Badge variant="outline">{daysToDeadline}d remaining</Badge>
          ) : null}
        </div>
        {error ? (
          <p className="mt-3 text-sm text-destructive">{error}</p>
        ) : null}

        <div className="mt-4 flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={generate}
            disabled={isPending}
          >
            <Sparkles className="mr-2 size-4" aria-hidden="true" />
            Generate AI draft
          </Button>
          <Button type="button" onClick={saveDraft} disabled={isPending}>
            <Save className="mr-2 size-4" aria-hidden="true" />
            Save
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={markFiled}
            disabled={isPending}
          >
            <Send className="mr-2 size-4" aria-hidden="true" />
            Mark filed
          </Button>
        </div>

        <p className="mt-3 text-xs text-muted-foreground">
          AI drafts are gated by `ANTHROPIC_BAA_CONFIRMED=true`. When disabled,
          we generate a safe template draft.
        </p>
      </Card>

      <Card className="p-4">
        <p className="text-sm font-semibold">Appeal letter draft</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Always review and edit before sending. This is stored in Convex for
          audit/versioning.
        </p>
        <Textarea
          className="mt-3 min-h-[420px]"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
      </Card>
    </div>
  );
}
