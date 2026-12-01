import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { tokenCostMicroUsd, wouldExceedAgentBudget } from "../src/server/agent/cost";
import { decryptAgentCredential, encryptAgentCredential } from "../src/server/agent/credentials";

afterEach(() => vi.unstubAllEnvs());

describe("agent accounting", () => {
  it("bills the cached and reasoning subsets once at their corresponding rates", () => {
    const usage = { input: 2000, cachedInput: 1000, output: 500, reasoning: 200 };
    const prices = { input: 750_000, cachedInput: 75_000, output: 4_500_000 };
    expect(tokenCostMicroUsd(usage, prices)).toBe(3_075n);
    expect(tokenCostMicroUsd(usage, { ...prices, reasoning: 1_000_000 })).toBe(2_375n);
  });

  it("rounds fractional micro-USD up and rejects impossible usage", () => {
    const prices = { input: 750_000, cachedInput: 75_000, output: 4_500_000 };
    expect(tokenCostMicroUsd({ input: 1, cachedInput: 0, output: 0, reasoning: 0 }, prices)).toBe(1n);
    expect(() => tokenCostMicroUsd({ input: 1, cachedInput: 2, output: 0, reasoning: 0 }, prices)).toThrow(RangeError);
    expect(() => tokenCostMicroUsd({ input: 1, cachedInput: 0, output: 1, reasoning: 2 }, prices)).toThrow(RangeError);
  });

  it("allows a reservation at the limit and blocks subsequent runs", () => {
    const budget = { limit: 100n, used: 50n, reserved: 30n };
    expect(wouldExceedAgentBudget(budget, 20n)).toBe(false);
    expect(wouldExceedAgentBudget(budget, 21n)).toBe(true);
    expect(wouldExceedAgentBudget({ ...budget, reserved: 50n }, 0n)).toBe(true);
    expect(() => wouldExceedAgentBudget(budget, -1n)).toThrow(RangeError);
  });
});

describe("agent credentials", () => {
  it("encrypts with unique nonces and binds the provider to the ciphertext", () => {
    vi.stubEnv("AGENT_KEYS_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
    const apiKey = "synthetic-key-xyz";
    const first = encryptAgentCredential("openai", apiKey);
    const second = encryptAgentCredential("openai", apiKey);
    expect(first).not.toContain(apiKey);
    expect(first).not.toBe(second);
    expect(decryptAgentCredential("openai", first)).toBe(apiKey);
    expect(() => decryptAgentCredential("anthropic", first)).toThrow("could not be decrypted");
  });

  it("rejects invalid encryption keys and altered ciphertext", () => {
    vi.stubEnv("AGENT_KEYS_ENCRYPTION_KEY", "invalid");
    expect(() => encryptAgentCredential("openai", "synthetic-key")).toThrow("32 base64-encoded bytes");
    vi.stubEnv("AGENT_KEYS_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
    const parts = encryptAgentCredential("openai", "synthetic-key").split(".");
    const bytes = Buffer.from(parts[3], "base64url");
    bytes[0] ^= 1;
    parts[3] = bytes.toString("base64url");
    expect(() => decryptAgentCredential("openai", parts.join("."))).toThrow("could not be decrypted");
  });
});
