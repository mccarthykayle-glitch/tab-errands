// Prices in US dollars per million tokens, from
// https://platform.claude.com/docs/en/about-claude/pricing (checked 31 Dec 2026).
// They only feed the on-screen estimate. The Claude Console has the real bill.
export const MODELS = {
  "claude-opus-5-6": {
    label: "Claude Opus 5.6",
    note: "Most capable. $4 per million tokens read, $20 per million written.",
    price: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
    fallback: true,
  },
  "claude-sonnet-5-6": {
    label: "Claude Sonnet 5.6",
    note: "Half the price of Opus. $2 per million tokens read, $10 per million written.",
    price: { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
    fallback: true,
  },
  "claude-haiku-5-5": {
    label: "Claude Haiku 5.5",
    note: "Cheapest and fastest. From $0.10 per million tokens read, $0.50 per million written.",
    price: { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
    // Prompts over 100,000 tokens cost five times as much on this model.
    longPrompt: { over: 100_000, multiplier: 5 },
    fallback: false,
  },
};

export const DEFAULT_MODEL = "claude-opus-5-6";

export function estimateCost(modelId, usage) {
  const { price, longPrompt } = MODELS[modelId];
  const fresh = usage.input_tokens ?? 0;
  const read = usage.cache_read_input_tokens ?? 0;
  const written = usage.cache_creation_input_tokens ?? 0;
  const multiplier = longPrompt && fresh + read + written > longPrompt.over ? longPrompt.multiplier : 1;
  const dollars =
    fresh * price.input +
    read * price.cacheRead +
    written * price.cacheWrite +
    (usage.output_tokens ?? 0) * price.output;
  return (dollars * multiplier) / 1_000_000;
}
