import { getOptumCredentials } from "./config";
import type { OptumTokenResponse } from "./optum-types";

const TOKEN_URL = "https://sandbox-apigw.optum.com/apip/auth/v2/token";

export async function getOptumSandboxToken() {
  const creds = getOptumCredentials();
  if (creds.env !== "sandbox") {
    throw new Error("Optum token helper only supports OPTUM_ENV=sandbox.");
  }
  if (!creds.clientId || !creds.clientSecret) {
    throw new Error("Missing Optum sandbox credentials.");
  }

  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: {
      accept: "*/*",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      grant_type: "client_credentials",
    }),
    cache: "no-store",
  });

  const json = (await response.json().catch(() => ({}))) as OptumTokenResponse;
  if (!response.ok || !json.access_token) {
    throw new Error(
      `Optum sandbox token request failed (${response.status}): ${json.error_description ?? json.error ?? "unexpected response"}`,
    );
  }

  return json.access_token;
}
