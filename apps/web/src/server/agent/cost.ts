/** Prices are in micro-USD per million tokens. Reasoning tokens are a subset of output. */
export type TokenPrices = {
  input: number;
  cachedInput: number;
  output: number;
  reasoning?: number;
};

export type TokenUsage = {
  input: number;
  cachedInput: number;
  output: number;
  reasoning: number;
};

const TOKENS_PER_MILLION = 1_000_000n;

function asNonnegativeInteger(value: number): bigint {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError("Agent usage, prices and budgets require nonnegative safe integers");
  }
  return BigInt(value);
}

export function tokenCostMicroUsd(usage: TokenUsage, prices: TokenPrices): bigint {
  const input = asNonnegativeInteger(usage.input);
  const cachedInput = asNonnegativeInteger(usage.cachedInput);
  const output = asNonnegativeInteger(usage.output);
  const reasoning = asNonnegativeInteger(usage.reasoning);
  if (cachedInput > input || reasoning > output) {
    throw new RangeError("Token breakdown exceeds total usage");
  }
  const weighted =
    (input - cachedInput) * asNonnegativeInteger(prices.input) +
    cachedInput * asNonnegativeInteger(prices.cachedInput) +
    (output - reasoning) * asNonnegativeInteger(prices.output) +
    reasoning * asNonnegativeInteger(prices.reasoning ?? prices.output);
  return (weighted + TOKENS_PER_MILLION - 1n) / TOKENS_PER_MILLION;
}

type Budget = { limit: bigint; used: bigint; reserved: bigint };

export function wouldExceedAgentBudget(budget: Budget, estimatedCost: bigint): boolean {
  if (budget.limit < 0n || budget.used < 0n || budget.reserved < 0n || estimatedCost < 0n) {
    throw new RangeError("Agent budget amounts must be nonnegative");
  }
  const committed = budget.used + budget.reserved;
  return committed >= budget.limit || committed + estimatedCost > budget.limit;
}
