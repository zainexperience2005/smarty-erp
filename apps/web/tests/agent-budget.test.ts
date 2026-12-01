import { expect, it } from "vitest";
import { crossed, hardBudgetExceeded } from "../src/server/agent/budget";

const b = (n: number) => BigInt(n);

it("reports each budget threshold once, when spend first reaches it", () => {
  const budget = b(10_000_000); // $10
  expect(crossed([50, 80, 100], budget, b(4_900_000), b(5_000_000))).toEqual([50]);
  expect(crossed([50, 80, 100], budget, b(5_000_000), b(5_100_000))).toEqual([]); // already past 50%
  expect(crossed([100, 50, 80], budget, b(4_000_000), b(12_000_000))).toEqual([50, 80, 100]); // one expensive run
  expect(crossed([50, 80, 100], b(0), b(0), b(1))).toEqual([]);
});

it("checks both budget scopes before a hard-stop run and allows warn-only requests", () => {
  const settings = { budgetMode: "hard-stop" as const, monthlyBudgetMicroUsd: 1000, perUserBudgetMicroUsd: 500 };
  expect(hardBudgetExceeded(settings, { company: "750", member: "200" }, 250n)).toBe(false);
  expect(hardBudgetExceeded(settings, { company: "750", member: "200" }, 251n)).toBe(true);
  expect(hardBudgetExceeded(settings, { company: "750", member: "490" }, 11n)).toBe(true);
  expect(hardBudgetExceeded({ ...settings, budgetMode: "warn" }, { company: "1000", member: "500" }, 11n)).toBe(false);
});
