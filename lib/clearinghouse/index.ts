import { AvailityDemoAdapter } from "./availity-adapter";
import { getClearinghouseMode } from "./config";
import { MockClearinghouseAdapter } from "./mock-adapter";
import { OptumSandboxAdapter } from "./optum-adapter";
import { StediTestAdapter } from "./stedi-adapter";
import type { ClearinghouseAdapter } from "./adapter";

export function getClearinghouseAdapter(): ClearinghouseAdapter {
  const mode = getClearinghouseMode();
  if (mode === "mock") return new MockClearinghouseAdapter();
  if (mode === "optum_sandbox") return new OptumSandboxAdapter();
  if (mode === "stedi_test") return new StediTestAdapter();
  if (mode === "availity_demo") return new AvailityDemoAdapter();
  throw new Error(`Clearinghouse mode ${mode} has no active adapter.`);
}
