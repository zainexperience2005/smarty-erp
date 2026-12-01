import { describe, expect, it } from "vitest";
import { cleanSettings, filterRows } from "../src/erp/lib/custom-reports";

describe("custom report settings", () => {
  it("keeps valid settings and drops what does not apply", () => {
    expect(cleanSettings({ range: { preset: "thisFY", from: "2026-01-01" }, party: "", hidden: [3, 2, 3], filter: "  Hosting " })).toEqual({ range: { preset: "thisFY" }, hidden: [2, 3], filter: "Hosting" });
    expect(cleanSettings({ range: { preset: "custom", from: "2026-07-01", to: "2026-09-30" } })).toEqual({ range: { preset: "custom", from: "2026-07-01", to: "2026-09-30" } });
    expect(cleanSettings({ asOf: "today", party: "c1" })).toEqual({ asOf: "today", party: "c1" });
  });

  it("rejects malformed settings", () => {
    expect(cleanSettings(null)).toBe("Invalid report settings");
    expect(cleanSettings({ range: { preset: "this FY!" } })).toBe("Invalid date range");
    expect(cleanSettings({ asOf: "yesterday" })).toBe("Invalid as-of date");
    expect(cleanSettings({ hidden: [0] })).toBe("Invalid hidden columns");
    expect(cleanSettings({ filter: "x".repeat(101) })).toMatch(/up to 100/);
  });

  it("filters rows by text but keeps sections and totals", () => {
    const rows = [{ kind: "section", cells: ["Expenses", null] }, { cells: ["Hosting", 300] }, { cells: ["Rent", 100] }, { kind: "total", cells: ["Total", 400] }];
    expect(filterRows(rows, "host").map((r) => r.cells[0])).toEqual(["Expenses", "Hosting", "Total"]);
    expect(filterRows(rows, " ")).toHaveLength(4);
  });
});
