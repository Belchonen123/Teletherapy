import { AlertTriangle, CheckCircle2, CircleDollarSign } from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatCents } from "@/lib/compliance/evidence-pack";

type OutcomeCounts = {
  ok: number;
  error: number;
  escalated: number;
  skipped: number;
};

type CostOutcomeCounts = {
  success: number;
  failed: number;
  escalated: number;
  human_review: number;
  avoided: number;
};

type WorkerLedgerRow = {
  workerSlug: string;
  displayName: string;
  status: string;
  actionCount: number;
  totalCostCents: number;
  todayCostCents: number;
  costCeilingCentsDaily?: number;
  outcomeCounts: OutcomeCounts;
  costOutcomeCounts: CostOutcomeCounts;
  modelCalls: number;
  toolCalls: number;
  lastActionAt?: number;
  openEscalationCount: number;
  costCeilingBreached: boolean;
};

type WorkflowLedgerRow = {
  workflowKey: string;
  actionCount: number;
  totalCostCents: number;
  outcomeCounts: OutcomeCounts;
  costOutcomeCounts: CostOutcomeCounts;
  lastActionAt?: number;
};

type CostOutcomeRow = {
  outcome: string;
  count: number;
  totalCostCents: number;
};

type VendorModelCostRow = {
  vendor: string;
  model: string;
  count: number;
  totalCostCents: number;
  avgLatencyMs: number | null;
};

type Ledger = {
  sinceMs: number;
  throughMs: number;
  totalCostCents: number;
  totalCostRowCount: number;
  totalActionCount: number;
  openEscalationCount: number;
  urgentEscalationCount: number;
  humanReviewCount: number;
  humanReviewMinutes: number | null;
  workers: WorkerLedgerRow[];
  workflows: WorkflowLedgerRow[];
  costByOutcome: CostOutcomeRow[];
  costByVendorModel: VendorModelCostRow[];
};

function formatWhen(ms?: number) {
  if (!ms) return "No activity";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(ms));
}

export function AiWorkforceLedger({ ledger }: { ledger: Ledger }) {
  const blocked =
    ledger.urgentEscalationCount > 0 ||
    ledger.workers.some((row) => row.costCeilingBreached);

  return (
    <div className="space-y-5">
      <div className="grid gap-3 md:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Window spend</p>
          <p className="mt-1 text-2xl font-semibold">
            {formatCents(ledger.totalCostCents)}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {ledger.totalCostRowCount} cost rows &middot;{" "}
            {ledger.totalActionCount} actions
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Open escalations</p>
          <p className="mt-1 text-2xl font-semibold">
            {ledger.openEscalationCount}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {ledger.urgentEscalationCount} urgent or same-day
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Human review</p>
          <p className="mt-1 text-2xl font-semibold">
            {ledger.humanReviewCount}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {ledger.humanReviewMinutes === null
              ? "Minutes unavailable"
              : `${ledger.humanReviewMinutes} minutes`}
          </p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center gap-2">
            {blocked ? (
              <AlertTriangle className="size-5 text-amber-600" />
            ) : (
              <CheckCircle2 className="size-5 text-emerald-600" />
            )}
            <p className="text-sm font-medium">
              {blocked ? "Needs review" : "Within local gates"}
            </p>
          </div>
          <Button asChild className="mt-3 w-full" variant="outline">
            <Link href="/staff/agent-inbox">Open Agent Inbox</Link>
          </Button>
        </Card>
      </div>

      <Card className="overflow-hidden">
        <div className="border-b p-4">
          <h2 className="text-base font-semibold">Worker ledger</h2>
          <p className="text-sm text-muted-foreground">
            Spend is from {formatWhen(ledger.sinceMs)} through{" "}
            {formatWhen(ledger.throughMs)}.
          </p>
        </div>
        <div className="divide-y">
          {ledger.workers.map((worker) => (
            <div
              key={worker.workerSlug}
              className="grid gap-3 p-4 lg:grid-cols-[1.3fr_1fr_1fr_1fr]"
            >
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium">{worker.displayName}</p>
                  <Badge variant="outline">{worker.status}</Badge>
                  {worker.costCeilingBreached ? (
                    <Badge variant="destructive">cost ceiling</Badge>
                  ) : null}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {worker.workerSlug} &middot; last {formatWhen(worker.lastActionAt)}
                </p>
              </div>
              <div className="text-sm">
                <p className="font-medium">{formatCents(worker.totalCostCents)}</p>
                <p className="text-xs text-muted-foreground">
                  Today {formatCents(worker.todayCostCents)}
                  {typeof worker.costCeilingCentsDaily === "number"
                    ? ` / ${formatCents(worker.costCeilingCentsDaily)} ceiling`
                    : " / no ceiling"}
                </p>
              </div>
              <div className="text-sm">
                <p className="font-medium">{worker.actionCount} actions</p>
                <p className="text-xs text-muted-foreground">
                  {worker.modelCalls} model &middot; {worker.toolCalls} tool
                </p>
              </div>
              <div className="text-sm">
                <p className="font-medium">
                  {worker.outcomeCounts.ok} ok &middot;{" "}
                  {worker.outcomeCounts.error} error
                </p>
                <p className="text-xs text-muted-foreground">
                  {worker.outcomeCounts.escalated} escalated &middot;{" "}
                  {worker.openEscalationCount} open
                </p>
                <p className="text-xs text-muted-foreground">
                  {worker.costOutcomeCounts.human_review} review &middot;{" "}
                  {worker.costOutcomeCounts.avoided} avoided
                </p>
              </div>
            </div>
          ))}
        </div>
      </Card>

      <div className="grid gap-3 lg:grid-cols-2">
        <Card className="p-4">
          <div className="mb-3 flex items-center gap-2">
            <CircleDollarSign className="size-5" aria-hidden="true" />
            <h2 className="text-base font-semibold">Cost by outcome</h2>
          </div>
          {ledger.costByOutcome.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No cost ledger rows in this window.
            </p>
          ) : (
            <div className="space-y-2">
              {ledger.costByOutcome.map((row) => (
                <div
                  key={row.outcome}
                  className="flex items-center justify-between rounded-md border p-3"
                >
                  <div>
                    <p className="text-sm font-medium">
                      {row.outcome.replaceAll("_", " ")}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {row.count} ledger rows
                    </p>
                  </div>
                  <Badge variant="secondary">
                    {formatCents(row.totalCostCents)}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-4">
          <div className="mb-3 flex items-center gap-2">
            <CircleDollarSign className="size-5" aria-hidden="true" />
            <h2 className="text-base font-semibold">Cost by model/vendor</h2>
          </div>
          {ledger.costByVendorModel.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No model or vendor costs in this window.
            </p>
          ) : (
            <div className="space-y-2">
              {ledger.costByVendorModel.slice(0, 8).map((row) => (
                <div
                  key={`${row.vendor}:${row.model}`}
                  className="rounded-md border p-3"
                >
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-sm font-medium">
                      {row.vendor} / {row.model}
                    </p>
                    <Badge variant="secondary">
                      {formatCents(row.totalCostCents)}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {row.count} rows
                    {row.avgLatencyMs === null
                      ? ""
                      : ` / avg ${row.avgLatencyMs} ms`}
                  </p>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Card className="p-4">
        <div className="mb-3 flex items-center gap-2">
          <CircleDollarSign className="size-5" aria-hidden="true" />
          <h2 className="text-base font-semibold">Workflow cost rollup</h2>
        </div>
        {ledger.workflows.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No workflow actions logged in this window.
          </p>
        ) : (
          <div className="grid gap-2 md:grid-cols-2">
            {ledger.workflows.slice(0, 12).map((workflow) => (
              <div key={workflow.workflowKey} className="rounded-md border p-3">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm font-medium">{workflow.workflowKey}</p>
                  <Badge variant="secondary">
                    {formatCents(workflow.totalCostCents)}
                  </Badge>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {workflow.actionCount} actions &middot;{" "}
                  {workflow.outcomeCounts.escalated} escalated &middot; last{" "}
                  {formatWhen(workflow.lastActionAt)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {workflow.costOutcomeCounts.success} success &middot;{" "}
                  {workflow.costOutcomeCounts.human_review} review &middot;{" "}
                  {workflow.costOutcomeCounts.failed} failed
                </p>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
