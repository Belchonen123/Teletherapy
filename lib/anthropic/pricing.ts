type AnthropicPricing = {
  inputCentsPerM: number;
  outputCentsPerM: number;
  cachedInputCentsPerM: number;
};

export const PRICING: Record<string, AnthropicPricing> = {
  "claude-sonnet-4-5": {
    inputCentsPerM: 300,
    outputCentsPerM: 1500,
    cachedInputCentsPerM: 30,
  },
  "claude-haiku-4-5": {
    inputCentsPerM: 80,
    outputCentsPerM: 400,
    cachedInputCentsPerM: 8,
  },
};

export function estimateCostCents(args: {
  model?: string | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  cachedInputTokens?: number | null;
}) {
  if (!args.model) return 0;

  const p = PRICING[args.model];
  if (!p) return 0;

  const cents =
    ((args.inputTokens ?? 0) * p.inputCentsPerM +
      (args.outputTokens ?? 0) * p.outputCentsPerM +
      (args.cachedInputTokens ?? 0) * p.cachedInputCentsPerM) /
    1_000_000;

  return Math.ceil(cents);
}
