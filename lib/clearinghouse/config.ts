export type ClearinghouseMode =
  | "disabled"
  | "mock"
  | "optum_sandbox"
  | "stedi_test"
  | "availity_demo"
  | "production";

export type ClearinghouseVendor =
  | "none"
  | "mock"
  | "optum"
  | "stedi"
  | "availity";

export type OptumSandboxReadinessState =
  | "mock_mode_active"
  | "optum_sandbox_ready"
  | "credentials_missing"
  | "unsafe_configuration"
  | "production_claims_blocked";

export type OptumSandboxReadiness = {
  ready: boolean;
  state: OptumSandboxReadinessState;
  mode: ClearinghouseMode;
  vendor: ClearinghouseVendor;
  claimsTestOnly: boolean;
  allowProductionClaims: boolean;
  productionBlocked: boolean;
  optumEnv?: string;
  clientIdPresent: boolean;
  clientSecretPresent: boolean;
  checks: Array<{
    key: string;
    label: string;
    ok: boolean;
    detail: string;
  }>;
  summary: string;
};

const CLEARINGHOUSE_MODES = new Set<ClearinghouseMode>([
  "disabled",
  "mock",
  "optum_sandbox",
  "stedi_test",
  "availity_demo",
  "production",
]);

const CLEARINGHOUSE_VENDORS = new Set<ClearinghouseVendor>([
  "none",
  "mock",
  "optum",
  "stedi",
  "availity",
]);

function readEnv(name: string) {
  const value = process.env[name];
  return value && value.trim() ? value.trim() : undefined;
}

function readBoolEnv(name: string, defaultValue: boolean) {
  const value = readEnv(name);
  if (value === undefined) return defaultValue;
  return value.toLowerCase() === "true";
}

function requireEnv(name: string, message: string) {
  const value = readEnv(name);
  if (!value) throw new Error(message);
  return value;
}

function normalizeMode(value?: string): ClearinghouseMode | undefined {
  if (!value) return undefined;
  const normalized = value.toLowerCase();
  return CLEARINGHOUSE_MODES.has(normalized as ClearinghouseMode)
    ? (normalized as ClearinghouseMode)
    : undefined;
}

function normalizeVendor(value?: string): ClearinghouseVendor | undefined {
  if (!value) return undefined;
  const normalized = value.toLowerCase();
  if (CLEARINGHOUSE_VENDORS.has(normalized as ClearinghouseVendor)) {
    return normalized as ClearinghouseVendor;
  }
  if (normalized.includes("optum")) return "optum";
  if (normalized.includes("stedi")) return "stedi";
  if (normalized.includes("availity")) return "availity";
  if (normalized.includes("mock")) return "mock";
  return undefined;
}

export function getClearinghouseMode(): ClearinghouseMode {
  return (
    normalizeMode(readEnv("CLEARINGHOUSE_MODE")) ??
    (process.env.NODE_ENV === "development" ? "mock" : "disabled")
  );
}

export function getConfiguredClearinghouseVendor(): ClearinghouseVendor {
  const explicit = normalizeVendor(
    readEnv("CLEARINGHOUSE_VENDOR") ?? readEnv("CLEARINGHOUSE_VENDOR_NAME"),
  );
  if (explicit) return explicit;

  const mode = getClearinghouseMode();
  if (mode === "mock") return "mock";
  if (mode === "optum_sandbox") return "optum";
  if (mode === "stedi_test") return "stedi";
  if (mode === "availity_demo") return "availity";
  return "none";
}

export function isClaimsTestOnly() {
  return readBoolEnv("CLAIMS_TEST_ONLY", true);
}

export function isProductionClaimAllowed() {
  if (process.env.NODE_ENV !== "production") return false;
  if (getClearinghouseMode() !== "production") return false;
  if (isClaimsTestOnly()) return false;
  if (!readBoolEnv("ALLOW_PRODUCTION_CLAIMS", false)) return false;
  if (!readBoolEnv("CLEARINGHOUSE_LAUNCH_READINESS_APPROVED", false))
    return false;

  const vendor = getConfiguredClearinghouseVendor();
  if (vendor === "optum") {
    return Boolean(
      readEnv("OPTUM_CLIENT_ID") && readEnv("OPTUM_CLIENT_SECRET"),
    );
  }
  if (vendor === "stedi") {
    return Boolean(readEnv("STEDI_API_KEY"));
  }
  if (vendor === "availity") {
    return Boolean(
      readEnv("AVAILITY_CLIENT_ID") && readEnv("AVAILITY_CLIENT_SECRET"),
    );
  }
  return false;
}

export function requireSyntheticClaimMode() {
  const mode = getClearinghouseMode();
  if (mode === "production" || !isClaimsTestOnly()) {
    throw new Error(
      "Synthetic claim mode required. Set CLAIMS_TEST_ONLY=true and use disabled, mock, optum_sandbox, stedi_test, or availity_demo.",
    );
  }
  return {
    mode,
    vendor: getConfiguredClearinghouseVendor(),
    claimsTestOnly: true,
  };
}

export function assertNoProductionSubmission() {
  const mode = getClearinghouseMode();
  if (
    mode === "production" ||
    !isClaimsTestOnly() ||
    readBoolEnv("ALLOW_PRODUCTION_CLAIMS", false)
  ) {
    throw new Error(
      "Production claim submission is blocked here. Use sandbox/test-only mode unless a separately reviewed production submission path explicitly verifies all launch gates.",
    );
  }
}

export function getOptumCredentials() {
  return {
    clientId:
      readEnv("OPTUM_CLIENT_ID") ??
      readEnv("OPTUM_SANDBOX_CLIENT_ID") ??
      readEnv("CLEARINGHOUSE_CLIENT_ID"),
    clientSecret:
      readEnv("OPTUM_CLIENT_SECRET") ??
      readEnv("OPTUM_SANDBOX_CLIENT_SECRET") ??
      readEnv("CLEARINGHOUSE_CLIENT_SECRET"),
    env: readEnv("OPTUM_ENV") ?? "sandbox",
  };
}

export function assertOptumSandboxConfig() {
  const mode = getClearinghouseMode();
  if (mode !== "optum_sandbox") {
    throw new Error("Optum sandbox requires CLEARINGHOUSE_MODE=optum_sandbox.");
  }
  requireSyntheticClaimMode();

  const creds = getOptumCredentials();
  if (creds.env !== "sandbox") {
    throw new Error("Optum sandbox mode requires OPTUM_ENV=sandbox.");
  }
  if (!creds.clientId || !creds.clientSecret) {
    throw new Error(
      "Optum sandbox credentials missing. Set OPTUM_CLIENT_ID and OPTUM_CLIENT_SECRET, or the OPTUM_SANDBOX_* aliases.",
    );
  }
  return creds;
}

export function getOptumSandboxReadiness(): OptumSandboxReadiness {
  const mode = getClearinghouseMode();
  const vendor = getConfiguredClearinghouseVendor();
  const claimsTestOnly = isClaimsTestOnly();
  const allowProductionClaims = readBoolEnv("ALLOW_PRODUCTION_CLAIMS", false);
  const creds = getOptumCredentials();
  const clientIdPresent = Boolean(creds.clientId);
  const clientSecretPresent = Boolean(creds.clientSecret);
  const productionBlocked =
    mode !== "production" && claimsTestOnly && !allowProductionClaims;
  const checks = [
    {
      key: "mode",
      label: "Mode",
      ok: mode === "optum_sandbox",
      detail:
        mode === "optum_sandbox"
          ? "CLEARINGHOUSE_MODE=optum_sandbox"
          : `Current mode is ${mode}.`,
    },
    {
      key: "vendor",
      label: "Vendor",
      ok: vendor === "optum",
      detail:
        vendor === "optum"
          ? "CLEARINGHOUSE_VENDOR=optum"
          : `Current vendor is ${vendor}.`,
    },
    {
      key: "claims_test_only",
      label: "Test-only status",
      ok: claimsTestOnly,
      detail: claimsTestOnly
        ? "CLAIMS_TEST_ONLY=true"
        : "CLAIMS_TEST_ONLY must be true.",
    },
    {
      key: "production_blocked",
      label: "Production blocked",
      ok: productionBlocked,
      detail: productionBlocked
        ? "Production claim submission is blocked."
        : "Set CLEARINGHOUSE_MODE away from production, CLAIMS_TEST_ONLY=true, and ALLOW_PRODUCTION_CLAIMS=false.",
    },
    {
      key: "optum_env",
      label: "Optum environment",
      ok: creds.env === "sandbox",
      detail:
        creds.env === "sandbox"
          ? "OPTUM_ENV=sandbox"
          : `OPTUM_ENV is ${creds.env ?? "unset"}.`,
    },
    {
      key: "client_id",
      label: "Client ID",
      ok: clientIdPresent,
      detail: clientIdPresent
        ? "Client ID is present."
        : "Set OPTUM_CLIENT_ID or OPTUM_SANDBOX_CLIENT_ID.",
    },
    {
      key: "client_secret",
      label: "Client secret",
      ok: clientSecretPresent,
      detail: clientSecretPresent
        ? "Client secret is present."
        : "Set OPTUM_CLIENT_SECRET or OPTUM_SANDBOX_CLIENT_SECRET.",
    },
  ];

  const ready = checks.every((check) => check.ok);
  let state: OptumSandboxReadinessState = "optum_sandbox_ready";
  let summary = "Optum sandbox validation is configured and test-only.";
  if (ready) {
    state = "optum_sandbox_ready";
  } else if (mode === "mock" || mode === "disabled") {
    state = "mock_mode_active";
    summary = "Mock or disabled mode is active; Optum validation is unavailable.";
  } else if (mode === "production") {
    state = "production_claims_blocked";
    summary = "Production mode is active, so Optum sandbox validation is blocked.";
  } else if (!clientIdPresent || !clientSecretPresent) {
    state = "credentials_missing";
    summary = "Optum sandbox credentials are missing.";
  } else if (!productionBlocked) {
    state = "unsafe_configuration";
    summary =
      "Optum validation is blocked because production/test-only gates are unsafe.";
  } else {
    state = "unsafe_configuration";
    summary = "Optum sandbox readiness checks did not pass.";
  }

  return {
    ready,
    state,
    mode,
    vendor,
    claimsTestOnly,
    allowProductionClaims,
    productionBlocked,
    optumEnv: creds.env,
    clientIdPresent,
    clientSecretPresent,
    checks,
    summary,
  };
}

export function assertStediTestConfig() {
  if (getClearinghouseMode() !== "stedi_test") {
    throw new Error("Stedi test requires CLEARINGHOUSE_MODE=stedi_test.");
  }
  requireSyntheticClaimMode();
  if (readEnv("STEDI_ENV") !== "test") {
    throw new Error("Stedi test mode requires STEDI_ENV=test.");
  }
  requireEnv("STEDI_API_KEY", "Stedi test mode requires STEDI_API_KEY.");
}

export function assertAvailityDemoConfig() {
  if (getClearinghouseMode() !== "availity_demo") {
    throw new Error("Availity demo requires CLEARINGHOUSE_MODE=availity_demo.");
  }
  requireSyntheticClaimMode();
  if (readEnv("AVAILITY_ENV") !== "demo") {
    throw new Error("Availity demo mode requires AVAILITY_ENV=demo.");
  }
  requireEnv(
    "AVAILITY_CLIENT_ID",
    "Availity demo requires AVAILITY_CLIENT_ID.",
  );
  requireEnv(
    "AVAILITY_CLIENT_SECRET",
    "Availity demo requires AVAILITY_CLIENT_SECRET.",
  );
}

export function assertVendorCredentialsForMode() {
  const mode = getClearinghouseMode();
  if (mode === "disabled" || mode === "mock") return;
  if (mode === "optum_sandbox") {
    assertOptumSandboxConfig();
    return;
  }
  if (mode === "stedi_test") {
    assertStediTestConfig();
    return;
  }
  if (mode === "availity_demo") {
    assertAvailityDemoConfig();
    return;
  }

  if (!isProductionClaimAllowed()) {
    throw new Error(
      "Production clearinghouse mode fails closed. Required: NODE_ENV=production, CLEARINGHOUSE_MODE=production, CLAIMS_TEST_ONLY=false, ALLOW_PRODUCTION_CLAIMS=true, vendor credentials, and CLEARINGHOUSE_LAUNCH_READINESS_APPROVED=true.",
    );
  }
}

export function getClearinghouseConfig() {
  return {
    mode: getClearinghouseMode(),
    vendor: getConfiguredClearinghouseVendor(),
    claimsTestOnly: isClaimsTestOnly(),
    allowProductionClaims: readBoolEnv("ALLOW_PRODUCTION_CLAIMS", false),
    productionClaimAllowed: isProductionClaimAllowed(),
  };
}
