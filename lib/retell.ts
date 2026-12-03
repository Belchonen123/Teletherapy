import crypto from "node:crypto";

const RETELL_API_BASE = "https://api.retellai.com";
const inboundWebhookPath = "/api/retell/inbound-webhook";

export type ParsedInboundWebhook = {
  callId?: string;
  phone: string;
  transcript: string;
  summary?: string;
  durationSeconds?: number;
  startedAt?: number;
  endedAt?: number;
};

export type RetellPhoneAgent = {
  agent_id: string;
  agent_version?: number;
  weight?: number;
};

export type RetellPhoneNumber = {
  phone_number: string;
  phone_number_pretty?: string;
  nickname?: string;
  inbound_webhook_url?: string;
  inbound_agents?: RetellPhoneAgent[];
  outbound_agents?: RetellPhoneAgent[];
};

export type RetellConnectionStatus = {
  configured: boolean;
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

type HeaderLike = Headers | Record<string, string | undefined>;

export function parseInboundWebhook(payload: unknown): ParsedInboundWebhook {
  const data = payload as Record<string, unknown>;
  const call = (data.call ?? data.call_detail ?? data) as Record<
    string,
    unknown
  >;

  const phone =
    stringValue(call.from_number) ??
    stringValue(call.from) ??
    stringValue(call.phone) ??
    stringValue(data.phone);
  if (!phone) throw new Error("Missing caller phone.");

  const transcript =
    stringValue(call.transcript) ??
    stringValue(data.transcript) ??
    transcriptFromTurns(call.transcript_object ?? data.transcript_object);

  return {
    callId:
      stringValue(call.call_id) ??
      stringValue(call.retell_call_id) ??
      stringValue(data.callId),
    phone: normalizePhone(phone),
    transcript,
    summary: stringValue(call.summary) ?? stringValue(data.summary),
    durationSeconds:
      numberValue(call.duration_seconds) ?? numberValue(data.durationSeconds),
    startedAt:
      numberValue(call.start_timestamp) ??
      numberValue(call.startedAt) ??
      numberValue(data.startedAt),
    endedAt:
      numberValue(call.end_timestamp) ??
      numberValue(call.endedAt) ??
      numberValue(data.endedAt),
  };
}

export function verifySignature(headers: HeaderLike, rawBody: string) {
  const secret = process.env.RETELL_WEBHOOK_SECRET;
  if (!secret) return true;

  const signature = getHeader(headers, "x-retell-signature");
  if (!signature) return false;

  const expected = crypto
    .createHmac("sha256", secret)
    .update(rawBody)
    .digest("hex");
  return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
}

export function createInboundAgentConfig() {
  return {
    mode: "manual_provisioning_required",
    worker: "maya",
    webhookPath: inboundWebhookPath,
    notes:
      "Provision the Retell inbound agent manually, then point its webhook to this route.",
  };
}

export function getRetellPublicBaseUrl(origin?: string | null) {
  return (
    stringValue(process.env.RETELL_PUBLIC_BASE_URL) ??
    stringValue(process.env.APP_BASE_URL) ??
    stringValue(process.env.NEXT_PUBLIC_APP_URL) ??
    stringValue(origin ?? undefined)
  )?.replace(/\/+$/, "");
}

export function getRetellWebhookUrl(origin?: string | null) {
  const baseUrl = getRetellPublicBaseUrl(origin);
  return baseUrl ? `${baseUrl}${inboundWebhookPath}` : undefined;
}

export async function getRetellConnectionStatus(origin?: string | null) {
  const apiKey = stringValue(process.env.RETELL_API_KEY);
  const phoneNumber = normalizeConfiguredPhone(process.env.RETELL_PHONE_NUMBER);
  const agentId = stringValue(process.env.RETELL_FRONTDESK_AGENT_ID);
  const publicBaseUrl = getRetellPublicBaseUrl(origin);
  const webhookUrl = getRetellWebhookUrl(origin);
  const baaConfirmed = process.env.RETELL_BAA_CONFIRMED === "true";
  const reasons: string[] = [];

  if (!apiKey) reasons.push("RETELL_API_KEY is missing.");
  if (!phoneNumber) reasons.push("RETELL_PHONE_NUMBER is missing.");
  if (!agentId) reasons.push("RETELL_FRONTDESK_AGENT_ID is missing.");
  if (!publicBaseUrl) reasons.push("RETELL_PUBLIC_BASE_URL or APP_BASE_URL is missing.");
  if (publicBaseUrl && !publicBaseUrl.startsWith("https://")) {
    reasons.push("Retell needs a public HTTPS base URL; localhost is not reachable by Retell.");
  }
  if (!baaConfirmed) reasons.push("RETELL_BAA_CONFIRMED must be true before live calls.");

  let retellReachable = false;
  let phoneFound = false;
  let phonePretty: string | undefined;
  let inboundAgentConnected = false;
  let outboundAgentConnected = false;
  let inboundWebhookConnected = false;

  if (apiKey && phoneNumber) {
    try {
      const numbers = await listRetellPhoneNumbers(apiKey);
      retellReachable = true;
      const configuredNumber = numbers.find(
        (number) => normalizeConfiguredPhone(number.phone_number) === phoneNumber,
      );
      phoneFound = Boolean(configuredNumber);
      phonePretty = configuredNumber?.phone_number_pretty;
      inboundAgentConnected = Boolean(
        agentId &&
          configuredNumber?.inbound_agents?.some(
            (agent) => agent.agent_id === agentId,
          ),
      );
      outboundAgentConnected = Boolean(
        agentId &&
          configuredNumber?.outbound_agents?.some(
            (agent) => agent.agent_id === agentId,
          ),
      );
      inboundWebhookConnected = Boolean(
        webhookUrl &&
          configuredNumber?.inbound_webhook_url?.replace(/\/+$/, "") ===
            webhookUrl.replace(/\/+$/, ""),
      );
      if (!configuredNumber) {
        reasons.push("RETELL_PHONE_NUMBER was not found in this Retell account.");
      }
    } catch (error) {
      reasons.push(
        error instanceof Error
          ? `Retell status check failed: ${error.message}`
          : "Retell status check failed.",
      );
    }
  }

  const readyToConnect = Boolean(
    apiKey &&
      phoneNumber &&
      agentId &&
      publicBaseUrl?.startsWith("https://") &&
      baaConfirmed &&
      retellReachable &&
      phoneFound,
  );

  return {
    configured: Boolean(apiKey && phoneNumber),
    readyToConnect,
    apiKeyPresent: Boolean(apiKey),
    phoneNumber,
    agentIdPresent: Boolean(agentId),
    publicBaseUrl,
    webhookUrl,
    baaConfirmed,
    retellReachable,
    phoneFound,
    phonePretty,
    inboundAgentConnected,
    outboundAgentConnected,
    inboundWebhookConnected,
    reasons,
  } satisfies RetellConnectionStatus;
}

export async function connectRetellFrontDoorNumber(origin?: string | null) {
  const apiKey = stringValue(process.env.RETELL_API_KEY);
  const phoneNumber = normalizeConfiguredPhone(process.env.RETELL_PHONE_NUMBER);
  const agentId = stringValue(process.env.RETELL_FRONTDESK_AGENT_ID);
  const webhookUrl = getRetellWebhookUrl(origin);

  if (!apiKey) throw new Error("RETELL_API_KEY is missing.");
  if (!phoneNumber) throw new Error("RETELL_PHONE_NUMBER is missing.");
  if (!agentId) throw new Error("RETELL_FRONTDESK_AGENT_ID is missing.");
  if (!webhookUrl?.startsWith("https://")) {
    throw new Error("Retell connection requires a public HTTPS webhook URL.");
  }
  if (process.env.RETELL_BAA_CONFIRMED !== "true") {
    throw new Error("RETELL_BAA_CONFIRMED must be true before live calls.");
  }

  const updateBody = {
    nickname: "Maya Front Door",
    inbound_webhook_url: webhookUrl,
    inbound_agents: [{ agent_id: agentId, agent_version: 0, weight: 1 }],
    outbound_agents: [{ agent_id: agentId, agent_version: 0, weight: 1 }],
  };
  let response = await updateRetellPhoneNumber(apiKey, phoneNumber, updateBody, true);
  if (response.status === 404) {
    response = await updateRetellPhoneNumber(apiKey, phoneNumber, updateBody, false);
  }

  if (!response.ok) {
    throw new Error(`Retell phone connection failed with HTTP ${response.status}.`);
  }

  return (await response.json()) as RetellPhoneNumber;
}

function transcriptFromTurns(value: unknown) {
  if (!Array.isArray(value)) return "";
  return value
    .map((turn) => {
      const row = turn as Record<string, unknown>;
      const speaker = stringValue(row.role) ?? stringValue(row.speaker) ?? "turn";
      const text = stringValue(row.content) ?? stringValue(row.text) ?? "";
      return text ? `${speaker}: ${text}` : "";
    })
    .filter(Boolean)
    .join("\n");
}

function normalizePhone(value: string) {
  return value.replace(/[^\d+]/g, "").slice(0, 32);
}

function normalizeConfiguredPhone(value: unknown) {
  return typeof value === "string" && value.trim()
    ? normalizePhone(value.trim())
    : undefined;
}

async function listRetellPhoneNumbers(apiKey: string) {
  const response = await fetch(`${RETELL_API_BASE}/v2/list-phone-numbers`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }

  const payload = (await response.json()) as { items?: RetellPhoneNumber[] };
  return Array.isArray(payload.items) ? payload.items : [];
}

async function updateRetellPhoneNumber(
  apiKey: string,
  phoneNumber: string,
  body: Record<string, unknown>,
  useV2Path: boolean,
) {
  const path = useV2Path ? "/v2/update-phone-number" : "/update-phone-number";
  return await fetch(
    `${RETELL_API_BASE}${path}/${encodeURIComponent(phoneNumber)}`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    },
  );
}

function stringValue(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function numberValue(value: unknown) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.floor(value)
    : undefined;
}

function getHeader(headers: HeaderLike, key: string) {
  if (headers instanceof Headers) return headers.get(key);
  return headers[key] ?? headers[key.toLowerCase()];
}
