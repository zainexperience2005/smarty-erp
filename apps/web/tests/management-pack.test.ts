import { describe, expect, it } from "vitest";
import { DEFAULT_PACK, PACK_REPORTS, packUrl, parsePackRequest } from "../src/erp/lib/management-pack";
import { renderPack } from "../src/server/reports/pack-pdf";

const q = (o: Record<string, string>) => new URLSearchParams(o);

describe("management reports pack", () => {
  it("accepts a valid request and fills defaults", () => {
    const r = parsePackRequest(q({ from: "2026-10-01", to: "2026-10-31", reports: DEFAULT_PACK.join(","), subtitle: "  Board pack " }), "Zain");
    expect(r).toEqual({ from: "2026-10-01", to: "2026-10-31", reports: DEFAULT_PACK, title: "Management report", subtitle: "Board pack", preparedBy: "Zain" });
    // The page's URL round-trips through the parser.
    const url = new URL(packUrl(r as Exclude<typeof r, string>, true), "http://x");
    expect(parsePackRequest(url.searchParams, "Zain")).toEqual(r);
    expect(url.searchParams.get("download")).toBe("1");
  });

  it("rejects bad periods, unknown, duplicate or customer-specific reports, and too many", () => {
    expect(parsePackRequest(q({ from: "2026-11-01", to: "2026-10-31", reports: "balance-sheet" }), "x")).toBe("Choose a valid period");
    expect(parsePackRequest(q({ from: "2026-10-01", to: "2026-10-31", reports: "" }), "x")).toMatch(/Choose 1 to 12/);
    expect(parsePackRequest(q({ from: "2026-10-01", to: "2026-10-31", reports: "balance-sheet,balance-sheet" }), "x")).toBe("Unknown report in the pack");
    expect(parsePackRequest(q({ from: "2026-10-01", to: "2026-10-31", reports: "customer-statement" }), "x")).toBe("Unknown report in the pack");
    expect(PACK_REPORTS.some((r) => r.slug === "customer-statement")).toBe(false);
    const thirteen = PACK_REPORTS.slice(0, 13).map((r) => r.slug).join(",");
    expect(parsePackRequest(q({ from: "2026-10-01", to: "2026-10-31", reports: thirteen }), "x")).toMatch(/Choose 1 to 12/);
  });

  it("renders a PDF with cover, contents and one page per short report, wide reports in landscape", async () => {
    const small = { cols: [{ label: "" }, { label: "Total", money: true }], rows: [{ kind: "section" as const, cells: ["Income", null] }, { indent: true, cells: ["Sales", 150000] }, { kind: "total" as const, cells: ["Net profit", -2500] }] };
    const wide = { cols: [{ label: "" }, ...Array.from({ length: 8 }, (_, i) => ({ label: `M${i + 1}`, money: true }))], rows: [{ cells: ["Hosting", ...Array.from({ length: 8 }, () => 1000)] }] };
    const pdf = await renderPack({
      company: "Crossy Games", title: "Board pack", subtitle: "October", preparedBy: "Zain", period: "1 October 2026 – 31 October 2026", generated: "27 November 2026", accent: "#ff4800",
      sections: [{ name: "Profit and Loss", period: "October", result: small }, { name: "Profit and Loss by Month", period: "FY", result: wide }],
    });
    const text = pdf.toString("latin1");
    expect(text.startsWith("%PDF-")).toBe(true);
    expect(text.match(/\/Type \/Page\b/g)).toHaveLength(4); // cover, contents, two reports
    expect(text).toMatch(/\/MediaBox \[0 0 841\.89 595\.28\]/); // the wide report is landscape
  });
});
