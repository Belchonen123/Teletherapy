"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ExternalLink,
  PhoneCall,
  PlugZap,
  Send,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

type CallSession = {
  _id: string;
  leadId?: string;
  phone: string;
  startedAt: number;
  endedAt?: number;
  summaryText?: string;
  riskClassification: "green" | "yellow" | "red" | "unknown";
  retellCallId?: string;
  escalationId?: string;
  createdAt: number;
};

type Lead = {
  _id: string;
  phone: string;
  displayName?: string;
  source: "call" | "web" | "referral";
  status: "new" | "intake_sent" | "intake_started" | "converted" | "lost";
  riskFlag?: "green" | "yellow" | "red" | "unknown";
  lastContactedAt?: number;
  updatedAt: number;
};

type RetellStatus = {
  readyToConnect: boolean;
  apiKeyPresent: boolean;
  phoneNumber?: string;
  agentIdPresent: boolean;
  publicBaseUrl?: string;
  webhookUrl?: string;
  baaConfirmed: boolean;
  retellReachable: boolean;
  phoneFound: boolean;
  phonePretty?: string;
  inboundAgentConnected: boolean;
  outboundAgentConnected: boolean;
  inboundWebhookConnected: boolean;
  reasons: string[];
};

export function MayaUi({
  role,
  initialSessions,
  initialLeads,
}: {
  actorClerkUserId: string;
  role: string;
  initialSessions: CallSession[];
  initialLeads: Lead[];
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [retellStatus, setRetellStatus] = useState<RetellStatus | null>(null);
  const [retellLoading, setRetellLoading] = useState(true);
  const [retellMessage, setRetellMessage] = useState<string | null>(null);
  const canCreateTest = role === "admin";
  const canConnectRetell = role === "admin";

  async function refreshRetellStatus() {
    setRetellLoading(true);
    try {
      const response = await fetch("/api/retell/status", { cache: "no-store" });
      const json = (await response.json()) as RetellStatus | { error?: string };
      if (!response.ok || "error" in json) {
        setRetellMessage(json.error ?? "Unable to load Retell status.");
        return;
      }
      setRetellStatus(json);
    } finally {
      setRetellLoading(false);
    }
  }

  useEffect(() => {
    void refreshRetellStatus();
  }, []);

  async function createTestCall(kind: "green" | "red") {
    setMessage(null);
    const transcript =
      kind === "red"
        ? "Caller says they are thinking about suicide and need help right now."
        : "Caller is looking for teletherapy for anxiety and asks if Medicaid is accepted.";

    const response = await fetch("/api/retell/inbound-webhook", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        call_id: `sandbox_${Date.now()}`,
        phone: "+15555550100",
        transcript,
        durationSeconds: 92,
      }),
    });
    const json = (await response.json()) as { ok?: boolean; error?: string };
    if (!response.ok || !json.ok) {
      setMessage(json.error ?? "Test call failed.");
      return;
    }
    setMessage("Sandbox call created.");
    startTransition(() => router.refresh());
  }

  async function connectRetell() {
    setRetellMessage(null);
    const response = await fetch("/api/retell/connect-phone", {
      method: "POST",
    });
    const json = (await response.json()) as {
      ok?: boolean;
      error?: string;
      status?: RetellStatus;
    };
    if (!response.ok || !json.ok) {
      setRetellMessage(json.error ?? "Retell connection failed.");
      await refreshRetellStatus();
      return;
    }
    setRetellMessage("Retell number connected to Maya.");
    setRetellStatus(json.status ?? null);
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(320px,0.8fr)]">
      <section className="rounded-lg border bg-card p-4">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold">Recent call sessions</h2>
            <p className="text-sm text-muted-foreground">
              Retell inbound webhook fixtures and Maya sandbox outcomes.
            </p>
          </div>
          {canCreateTest ? (
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => void createTestCall("green")}
                disabled={isPending}
              >
                <Send className="size-4" aria-hidden="true" />
                Test call
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={() => void createTestCall("red")}
                disabled={isPending}
              >
                <AlertTriangle className="size-4" aria-hidden="true" />
                Crisis test
              </Button>
            </div>
          ) : null}
        </div>

        {message ? (
          <div className="mb-4 rounded-md border bg-muted px-3 py-2 text-sm">
            {message}
          </div>
        ) : null}

        <div className="divide-y rounded-md border">
          {initialSessions.length ? (
            initialSessions.map((session) => (
              <article key={session._id} className="p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <PhoneCall className="size-4 text-muted-foreground" />
                      <span className="font-medium">{session.phone}</span>
                      <RiskBadge value={session.riskClassification} />
                    </div>
                    <p className="mt-2 text-sm leading-6 text-muted-foreground">
                      {session.summaryText ?? "No summary available."}
                    </p>
                    <p className="mt-2 text-xs text-muted-foreground">
                      {new Date(session.createdAt).toLocaleString()}
                      {session.retellCallId ? ` - ${session.retellCallId}` : ""}
                    </p>
                  </div>
                  {session.escalationId ? (
                    <Button asChild size="sm" variant="outline">
                      <a href="/staff/agent-inbox">
                        <ExternalLink className="size-4" aria-hidden="true" />
                        Inbox
                      </a>
                    </Button>
                  ) : null}
                </div>
              </article>
            ))
          ) : (
            <div className="p-6 text-sm text-muted-foreground">
              No Maya call sessions yet.
            </div>
          )}
        </div>
      </section>

      <aside className="space-y-5">
        <section className="rounded-lg border bg-card p-4">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <PlugZap className="size-5 text-muted-foreground" aria-hidden="true" />
                <h2 className="text-base font-semibold">Retell connection</h2>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                Connect the configured phone number to Maya&apos;s inbound webhook.
              </p>
            </div>
            <ConnectionBadge status={retellStatus} loading={retellLoading} />
          </div>

          <div className="space-y-2 text-sm">
            <StatusRow label="API key" ok={Boolean(retellStatus?.apiKeyPresent)} />
            <StatusRow
              label="Phone number"
              ok={Boolean(retellStatus?.phoneFound)}
              detail={retellStatus?.phonePretty ?? retellStatus?.phoneNumber}
            />
            <StatusRow
              label="Front-desk agent"
              ok={Boolean(retellStatus?.agentIdPresent)}
            />
            <StatusRow
              label="Public webhook"
              ok={Boolean(
                retellStatus?.webhookUrl?.startsWith("https://") &&
                  retellStatus.inboundWebhookConnected,
              )}
              detail={retellStatus?.webhookUrl}
            />
            <StatusRow
              label="BAA confirmed"
              ok={Boolean(retellStatus?.baaConfirmed)}
            />
            <StatusRow
              label="Inbound agent bound"
              ok={Boolean(retellStatus?.inboundAgentConnected)}
            />
          </div>

          {retellStatus?.reasons.length ? (
            <div className="mt-4 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-950">
              {retellStatus.reasons.map((reason) => (
                <p key={reason}>{reason}</p>
              ))}
            </div>
          ) : null}

          {retellMessage ? (
            <div className="mt-4 rounded-md border bg-muted px-3 py-2 text-sm">
              {retellMessage}
            </div>
          ) : null}

          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => void refreshRetellStatus()}
              disabled={retellLoading}
            >
              Refresh
            </Button>
            <Button
              type="button"
              onClick={() => void connectRetell()}
              disabled={
                !canConnectRetell ||
                !retellStatus?.readyToConnect ||
                retellLoading
              }
            >
              <PlugZap className="size-4" aria-hidden="true" />
              {canConnectRetell ? "Connect number" : "Admin required"}
            </Button>
            {!canConnectRetell ? (
              <Button asChild type="button" variant="ghost">
                <Link href="/staff/open/admin?next=/staff/maya">
                  Open admin view
                </Link>
              </Button>
            ) : null}
          </div>
        </section>

        <section className="rounded-lg border bg-card p-4">
          <div className="mb-4 flex items-center gap-2">
            <Bot className="size-5 text-muted-foreground" aria-hidden="true" />
            <h2 className="text-base font-semibold">Leads</h2>
          </div>
          <div className="space-y-3">
            {initialLeads.length ? (
              initialLeads.map((lead) => (
                <div key={lead._id} className="rounded-md border p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">
                      {lead.displayName ?? lead.phone}
                    </span>
                    <Badge variant="outline">{lead.status}</Badge>
                  </div>
                  <div className="mt-2 flex items-center justify-between text-xs text-muted-foreground">
                    <span>{lead.source}</span>
                    <span>{new Date(lead.updatedAt).toLocaleDateString()}</span>
                  </div>
                </div>
              ))
            ) : (
              <p className="text-sm text-muted-foreground">No leads yet.</p>
            )}
          </div>
        </section>
      </aside>
    </div>
  );
}

function RiskBadge({ value }: { value: CallSession["riskClassification"] }) {
  const variant =
    value === "red" ? "destructive" : value === "yellow" ? "secondary" : "outline";
  return <Badge variant={variant}>{value}</Badge>;
}

function ConnectionBadge({
  status,
  loading,
}: {
  status: RetellStatus | null;
  loading: boolean;
}) {
  if (loading) return <Badge variant="secondary">checking</Badge>;
  if (
    status?.inboundAgentConnected &&
    status.outboundAgentConnected &&
    status.inboundWebhookConnected
  ) {
    return <Badge variant="outline">connected</Badge>;
  }
  if (status?.readyToConnect) return <Badge variant="secondary">ready</Badge>;
  return <Badge variant="secondary">not ready</Badge>;
}

function StatusRow({
  label,
  ok,
  detail,
}: {
  label: string;
  ok: boolean;
  detail?: string;
}) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-md border px-3 py-2">
      <div className="min-w-0">
        <p className="font-medium">{label}</p>
        {detail ? (
          <p className="truncate text-xs text-muted-foreground">{detail}</p>
        ) : null}
      </div>
      {ok ? (
        <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" />
      ) : (
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />
      )}
    </div>
  );
}
