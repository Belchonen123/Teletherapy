"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { ClipboardList, Sparkles, Send, Save } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

type AppealStatus =
  | "draft"
  | "filed"
  | "awaiting_response"
  | "won"
  | "lost"
  | "partial"
  | "cancelled";

type DenialReplayOutcome = {
  category: string;
  recoveryLane: string;
  recommendationSummary: string;
  recommendedAction: string;
  humanOnlyReasons: string[];
  evidencePacket?: {
    references?: Array<{
      type: string;
      id: string;
      label: string;
      status?: string | null;
    }>;
    carcCodes?: string[];
    rarcCodes?: string[];
  };
};

export function DenialAppealClient(props: {
  clerkUserId: string;
  claimId: Id<"claims">;
}) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<string>("");
  const [selectedStatus, setSelectedStatus] = useState<AppealStatus>("draft");

  const appealRow = useQuery(api.appeals._getByClaimForStaff, {
    actorClerkUserId: props.clerkUserId,
    claimId: props.claimId,
  });
  const denialReplay = useQuery(api.denialReplay.getLatestForClaim, {
    actorClerkUserId: props.clerkUserId,
    claimId: props.claimId,
  }) as DenialReplayOutcome | null | undefined;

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

  useEffect(() => {
    if (appealRow?.status) {
      setSelectedStatus(appealRow.status as AppealStatus);
    }
  }, [appealRow?.status]);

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

  async function saveStatus() {
    setError(null);
    startTransition(() => {
      void (async () => {
        try {
          const appealId = await ensureAppeal();
          await update({
            actorClerkUserId: props.clerkUserId,
            appealId,
            status: selectedStatus,
          });
        } catch (e) {
          setError(e instanceof Error ? e.message : "Could not update status.");
        }
      })();
    });
  }

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card className="p-4 lg:col-span-2">
        <div className="flex items-center gap-2">
          <ClipboardList className="size-4" aria-hidden="true" />
          <p className="text-sm font-semibold">Dina denial replay</p>
        </div>
        {!denialReplay ? (
          <p className="mt-2 text-sm text-muted-foreground">
            No Dina replay outcome has been recorded for this claim yet.
            Ingest a denied or partially denied ERA line to create the handoff.
          </p>
        ) : (
          <div className="mt-3 grid gap-3 lg:grid-cols-3">
            <div className="rounded-md border p-3">
              <p className="text-xs font-medium text-muted-foreground">
                Category
              </p>
              <Badge className="mt-2" variant="secondary">
                {denialReplay.category}
              </Badge>
            </div>
            <div className="rounded-md border p-3">
              <p className="text-xs font-medium text-muted-foreground">
                Recovery lane
              </p>
              <Badge className="mt-2" variant="outline">
                {denialReplay.recoveryLane.replaceAll("_", " ")}
              </Badge>
            </div>
            <div className="rounded-md border p-3">
              <p className="text-xs font-medium text-muted-foreground">
                Human gates
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                {denialReplay.humanOnlyReasons.join(", ") || "Human approval required"}
              </p>
            </div>
            <div className="rounded-md border p-3 lg:col-span-2">
              <p className="text-xs font-medium text-muted-foreground">
                Recommendation
              </p>
              <p className="mt-2 text-sm">{denialReplay.recommendationSummary}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {denialReplay.recommendedAction}
              </p>
            </div>
            <div className="rounded-md border p-3">
              <p className="text-xs font-medium text-muted-foreground">
                ERA codes
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                CARC: {denialReplay.evidencePacket?.carcCodes?.join(", ") || "-"}
              </p>
              <p className="text-xs text-muted-foreground">
                RARC: {denialReplay.evidencePacket?.rarcCodes?.join(", ") || "-"}
              </p>
            </div>
            <div className="rounded-md border p-3 lg:col-span-3">
              <p className="text-xs font-medium text-muted-foreground">
                Evidence packet
              </p>
              <div className="mt-2 grid gap-2 md:grid-cols-2">
                {(denialReplay.evidencePacket?.references ?? []).slice(0, 10).map((ref) => (
                  <div key={`${ref.type}:${ref.id}`} className="rounded border bg-muted/20 p-2 text-xs">
                    <span className="font-medium">{ref.type}</span>{" "}
                    <span className="text-muted-foreground">
                      {ref.label}
                      {ref.status ? ` · ${ref.status}` : ""}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Card>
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
        <div className="mt-4 grid gap-2">
          <p className="text-xs font-medium text-muted-foreground">
            Workflow status
          </p>
          <div className="flex flex-wrap gap-2">
            <Select
              value={selectedStatus}
              onValueChange={(value) => setSelectedStatus(value as AppealStatus)}
            >
              <SelectTrigger className="min-w-52">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="draft">Draft</SelectItem>
                <SelectItem value="filed">Filed</SelectItem>
                <SelectItem value="awaiting_response">
                  Awaiting response
                </SelectItem>
                <SelectItem value="won">Won</SelectItem>
                <SelectItem value="partial">Partial</SelectItem>
                <SelectItem value="lost">Lost</SelectItem>
                <SelectItem value="cancelled">Cancelled</SelectItem>
              </SelectContent>
            </Select>
            <Button
              type="button"
              variant="outline"
              onClick={saveStatus}
              disabled={isPending}
            >
              Save status
            </Button>
          </div>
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
