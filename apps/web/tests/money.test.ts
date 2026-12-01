import { describe, expect, it } from "vitest";
import { convert, minor, posting } from "@/server/erp/money";

describe("money", () => {
  it("parses amounts into exact minor units", () => {
    expect(minor("1000")).toBe(100000);
    expect(minor("0.1")).toBe(10);
    expect(minor("12.34")).toBe(1234);
    expect(() => minor("1.234")).toThrow("at most two decimals");
    expect(() => minor("-5")).toThrow();
    expect(() => minor("10000000001")).toThrow("Amount too large");
  });
  it("converts with six-decimal rates and half-up rounding", () => {
    expect(convert(10000, "278")).toBe(2780000);
    expect(convert(1, "0.5")).toBe(1); // 0.5 rounds up
    expect(convert(333, "1.333333")).toBe(444);
    expect(() => convert(100, "0")).toThrow("Rate must be positive");
    expect(() => convert(100, "1.1234567")).toThrow("Invalid exchange rate");
  });
  it("builds balanced postings and rejects control accounts in journals", () => {
    expect(posting({ type: "Bill", base: 500, data: { account: "5000" } })).toEqual([["5000", 500, 0], ["2000", 0, 500]]);
    expect(() => posting({ type: "Journal", base: 0, data: { lines: [{ account: "1100", debit: "1", credit: "0" }, { account: "5000", debit: "0", credit: "1" }] } })).toThrow("Control accounts");
    expect(() => posting({ type: "Journal", base: 0, data: { lines: [{ account: "1000", debit: "2", credit: "0" }, { account: "5000", debit: "0", credit: "1" }] } })).toThrow("must balance");
    expect(() => posting({ type: "Order", base: 1, data: {} })).toThrow("does not post");
  });
});
