import { AlertTriangle, CheckCircle2, CircleDashed } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { AI_WORKFORCE_EVIDENCE_GATES } from "@/lib/compliance/evidence-pack";

type LaunchGate = {
  key: string;
  title: string;
  status: "pass" | "warn" | "fail";
  detail: string;
  blockers: string[];
};

type LaunchReadiness = {
  checkedAt: number;
  overallStatus: "blocked" | "needs_review" | "ready";
  failedCount: number;
  warningCount: number;
  activeWorkerCount: number;
  autopilotWorkerCount: number;
  gates: LaunchGate[];
};

type VendorRow = {
  vendor: string;
  category: string;
  requiredFor: string;
  status: "ready" | "needs_review" | "blocked";
  evidence: string;
};

type ControlsSummary = {
  workerCount: number;
  activeWorkerCount: number;
  toolCount: number;
  approvalToolCount: number;
  activePromptCount: number;
  openEscalationCount: number;
  loggedActionCount: number;
  auditEvents: {
    _id: string;
    action: string;
    resourceType: string;
    resourceId: string;
    createdAt: number;
  }[];
};

function StatusIcon({ status }: { status: "pass" | "warn" | "fail" }) {
  if (status === "pass") {
    return <CheckCircle2 className="size-5 text-emerald-600" aria-hidden="true" />;
  }
  if (status === "warn") {
    return <CircleDashed className="size-5 text-amber-600" aria-hidden="true" />;
  }
  return <AlertTriangle className="size-5 text-destructive" aria-hidden="true" />;
}

function statusVariant(status: string) {
  if (status === "fail" || status === "blocked") return "destructive";
  if (status === "warn" || status === "needs_review") return "secondary";
  return "outline";
}

function formatWhen(ms: number) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(ms));
}

export function ComplianceConsole({
  readiness,
  vendors,
  controls,
}: {
  readiness: LaunchReadiness;
  vendors: VendorRow[];
  controls: ControlsSummary;
}) {
  return (
    <div className="space-y-5">
      <div className="grid gap-3 md:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Launch status</p>
          <div className="mt-2 flex items-center gap-2">
            <Badge variant={statusVariant(readiness.overallStatus)}>
              {readiness.overallStatus.replaceAll("_", " ")}
            </Badge>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Checked {formatWhen(readiness.checkedAt)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Workers</p>
          <p className="mt-1 text-2xl font-semibold">
            {controls.activeWorkerCount} / {controls.workerCount}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            active or staged for launch
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Tool approvals</p>
          <p className="mt-1 text-2xl font-semibold">
            {controls.approvalToolCount}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            approval-gated tools out of {controls.toolCount}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Evidence</p>
          <p className="mt-1 text-2xl font-semibold">
            {controls.loggedActionCount}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            logged agent actions
          </p>
        </Card>
      </div>

      <Card className="p-4">
        <h2 className="text-base font-semibold">Launch gates</h2>
        <div className="mt-4 grid gap-3 lg:grid-cols-2">
          {readiness.gates.map((gate) => (
            <div key={gate.key} className="rounded-md border p-3">
              <div className="flex items-start gap-3">
                <StatusIcon status={gate.status} />
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium">{gate.title}</p>
                    <Badge variant={statusVariant(gate.status)}>{gate.status}</Badge>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {gate.detail}
                  </p>
                  {gate.blockers.length ? (
                    <ul className="mt-2 space-y-1 text-xs text-destructive">
                      {gate.blockers.slice(0, 4).map((blocker) => (
                        <li key={blocker}>{blocker}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              </div>
            </div>
          ))}
        </div>
      </Card>

      <Card className="p-4">
        <h2 className="text-base font-semibold">Vendor matrix</h2>
        <div className="mt-4 divide-y rounded-md border">
          {vendors.map((vendor) => (
            <div
              key={vendor.vendor}
              className="grid gap-2 p-3 lg:grid-cols-[0.8fr_0.9fr_1.3fr_1fr]"
            >
              <div>
                <p className="text-sm font-medium">{vendor.vendor}</p>
                <p className="text-xs text-muted-foreground">{vendor.category}</p>
              </div>
              <p className="text-sm text-muted-foreground">{vendor.requiredFor}</p>
              <p className="text-sm">{vendor.evidence}</p>
              <Badge className="w-fit" variant={statusVariant(vendor.status)}>
                {vendor.status.replaceAll("_", " ")}
              </Badge>
            </div>
          ))}
        </div>
      </Card>

      <Card className="p-4">
        <h2 className="text-base font-semibold">Control evidence pack</h2>
        <div className="mt-4 grid gap-3 lg:grid-cols-2">
          {AI_WORKFORCE_EVIDENCE_GATES.map((item) => (
            <div key={item.key} className="rounded-md border p-3">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-medium">{item.title}</p>
                <Badge variant={statusVariant(item.severity)}>
                  {item.severity}
                </Badge>
              </div>
              <p className="mt-2 text-sm text-muted-foreground">
                {item.description}
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                Evidence: {item.evidence.join("; ")}
              </p>
            </div>
          ))}
        </div>
      </Card>

      <Card className="p-4">
        <h2 className="text-base font-semibold">Recent control audit events</h2>
        {controls.auditEvents.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">
            No audit events recorded yet.
          </p>
        ) : (
          <div className="mt-3 space-y-2">
            {controls.auditEvents.slice(0, 8).map((event) => (
              <div
                key={event._id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm"
              >
                <span>{event.action}</span>
                <span className="text-xs text-muted-foreground">
                  {event.resourceType} &middot; {formatWhen(event.createdAt)}
                </span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
