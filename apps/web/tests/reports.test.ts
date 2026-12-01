import { describe, expect, it } from "vitest";
import type { ErpData } from "../src/erp/lib/types";
import { REPORTS, SECTIONS, reportBySlug, type ReportResult } from "../src/erp/reports/reports";

/** Small hand-checkable books: capital, a USD-free sale paid in part, a bill, an expense and owner drawings. */
const doc = (id: string, type: string, date: string, extra: Record<string, unknown> = {}) => ({
  id, number: id, type, date, status: "Posted", currency: "PKR", amount: 0, base: 0, party: null, created: `${date}T09:00:00Z`, data: {}, document_lines: [], ...extra,
});
const line = (id: string, document: string, date: string, account: string, debit: number, credit: number) => ({ id, document, date, account, debit, credit, game: null, department: null });

const S = {
  accounts: [
    { id: "1000", name: "Bank", type: "Bank", currency: "PKR", active: true },
    { id: "1100", name: "Accounts receivable", type: "Asset", currency: null, active: true },
    { id: "2000", name: "Accounts payable", type: "Liability", currency: null, active: true },
    { id: "3000", name: "Owner capital", type: "Equity", currency: null, active: true },
    { id: "4000", name: "Game sales", type: "Revenue", currency: null, active: true },
    { id: "5000", name: "Hosting", type: "Expense", currency: null, active: true },
  ],
  parties: [
    { id: "c1", name: "Arcade Pub", type: "Customer", email: "pub@example.com", active: true },
    { id: "s1", name: "Cloud Host", type: "Supplier", email: null, active: true },
  ],
  items: [{ id: "i1", name: "Level pack", sku: "LP", type: "service", sales_price: 25000, purchase_cost: 0, income_account: "4000", expense_account: null, active: true }],
  documents: [
    doc("JV1", "Journal", "2025-09-01", { amount: 100000, base: 100000, data: { description: "Capital" } }),
    doc("INV1", "Invoice", "2026-10-05", { party: "c1", amount: 50000, base: 50000, data: { due: "2026-10-20", rate: "1" }, document_lines: [{ item: "i1", description: "Level pack", quantity: "2", rate: 25000, amount: 50000, account: "4000", game: "", position: 0 }] }),
    doc("REC1", "Receipt", "2026-11-02", { party: "c1", amount: 20000, base: 20000, data: { related: "INV1", bank: "1000" } }),
    doc("BILL1", "Bill", "2026-11-10", { party: "s1", amount: 8000, base: 8000, data: { due: "2026-11-25" } }),
    doc("EXP1", "Expense", "2026-10-15", { party: "s1", amount: 3000, base: 3000, data: { account: "5000", bank: "1000" } }),
  ],
  ledger: [
    line("a", "JV1", "2025-09-01", "1000", 100000, 0), line("b", "JV1", "2025-09-01", "3000", 0, 100000),
    line("c", "INV1", "2026-10-05", "1100", 50000, 0), line("d", "INV1", "2026-10-05", "4000", 0, 50000),
    line("e", "REC1", "2026-11-02", "1000", 20000, 0), line("f", "REC1", "2026-11-02", "1100", 0, 20000),
    line("g", "BILL1", "2026-11-10", "5000", 8000, 0), line("h", "BILL1", "2026-11-10", "2000", 0, 8000),
    line("i", "EXP1", "2026-10-15", "5000", 3000, 0), line("j", "EXP1", "2026-10-15", "1000", 0, 3000),
  ],
  allocations: [{ id: "al1", source: "REC1", target: "INV1", amount: 20000 }],
} as unknown as ErpData;

const run = (slug: string, p: { from?: string; to: string; party?: string }) => reportBySlug(slug)!.run(S, { from: p.from ?? "0000-01-01", to: p.to, party: p.party ?? "" });
const row = (r: ReportResult, label: string) => r.rows.find((x) => x.cells[0] === label)?.cells;

describe("Phase 6.1 reports", () => {
  it("are registered once each, in QBO's sections", () => {
    const slugs = REPORTS.map((r) => r.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(SECTIONS).toEqual(["Business overview", "Who owes you", "Sales and customers", "What you owe", "Expenses and suppliers", "For my accountant"]);
    for (const r of REPORTS) expect(SECTIONS).toContain(r.section);
    expect(REPORTS.length).toBe(36);
  });

  it("splits profit by month and sums to the period total", () => {
    const r = run("profit-and-loss-by-month", { from: "2026-10-01", to: "2026-11-30" });
    expect(r.cols.map((c) => c.label)).toEqual(["", "Oct 2026", "Nov 2026", "Total"]);
    expect(row(r, "Game sales")).toEqual(["Game sales", 50000, 0, 50000]);
    expect(row(r, "Hosting")).toEqual(["Hosting", 3000, 8000, 11000]);
    expect(row(r, "Net profit")).toEqual(["Net profit", 47000, -8000, 39000]);
  });

  it("compares with the previous period of the same length", () => {
    const r = run("profit-and-loss-comparison", { from: "2026-11-01", to: "2026-11-30" });
    expect(r.cols[2].label).toBe("2026-10-02 – 2026-10-31");
    expect(row(r, "Net profit")).toEqual(["Net profit", -8000, 47000, -55000, "-117.0%"]);
  });

  it("builds a balanced balance sheet comparison a year apart", () => {
    const r = run("balance-sheet-comparison", { to: "2026-11-30" });
    expect(r.cols.map((c) => c.label)).toEqual(["", "As of 2026-11-30", "As of 2025-11-30", "Change"]);
    expect(row(r, "Total assets")).toEqual(["Total assets", 147000, 100000, 47000]);
    expect(row(r, "Total liabilities and equity")).toEqual(["Total liabilities and equity", 147000, 100000, 47000]);
  });

  it("reconciles the cash flow statement to the bank balances", () => {
    const r = run("statement-of-cash-flows", { from: "2026-10-01", to: "2026-11-30" });
    expect(row(r, "Net profit")?.[1]).toBe(39000);
    expect(row(r, "Change in Accounts receivable")?.[1]).toBe(-30000);
    expect(row(r, "Change in Accounts payable")?.[1]).toBe(8000);
    expect(row(r, "Net change in cash")?.[1]).toBe(17000);
    expect(row(r, "Cash at beginning of period")?.[1]).toBe(100000);
    expect(row(r, "Cash at end of period")?.[1]).toBe(117000);
    expect(r.note).not.toContain("does not match");
  });

  it("ages receivables and payables per party", () => {
    const ar = run("ar-ageing-summary", { to: "2026-11-30" });
    expect(row(ar, "Arcade Pub")).toEqual(["Arcade Pub", "PKR", 0, 0, 30000, 0, 0, 30000]); // due 20 Oct → 41 days
    const open = run("open-invoices", { to: "2026-11-30" });
    expect(open.rows[0].cells).toEqual(["2026-10-05", "INV1", "Arcade Pub", "2026-10-20", "41 days overdue", "PKR", 50000, 30000]);
    expect(run("unpaid-bills", { to: "2026-11-20" }).rows[0].cells.slice(4)).toEqual(["Not due", "PKR", 8000, 8000]);
    expect(row(run("supplier-balance-summary", { to: "2026-11-30" }), "Cloud Host")).toEqual(["Cloud Host", "PKR", 1, 8000]);
    // Before the receipt, the whole invoice was open.
    expect(row(run("customer-balance-summary", { to: "2026-10-31" }), "Arcade Pub")).toEqual(["Arcade Pub", "PKR", 1, 50000]);
  });

  it("attributes sales and expenses to customers, suppliers and products", () => {
    expect(row(run("sales-by-customer-summary", { from: "2026-10-01", to: "2026-11-30" }), "Arcade Pub")).toEqual(["Arcade Pub", 50000]);
    const spend = run("expenses-by-supplier-summary", { from: "2026-10-01", to: "2026-11-30" });
    expect(row(spend, "Cloud Host")).toEqual(["Cloud Host", 11000]);
    expect(row(run("sales-by-product-summary", { from: "2026-10-01", to: "2026-11-30" }), "Level pack")).toEqual(["Level pack", 2, 50000, 25000]);
    expect(row(run("customer-contact-list", { to: "2026-11-30" }), "Arcade Pub")).toEqual(["Arcade Pub", "pub@example.com", "Active", "PKR 300.00"]);
  });

  it("lists invoices with status and the journal in balance", () => {
    expect(run("invoice-list", { from: "2026-10-01", to: "2026-11-30" }).rows[0].cells.slice(5)).toEqual(["Overdue", "PKR", 50000, 30000]);
    const j = run("journal", { from: "2026-10-01", to: "2026-11-30" });
    expect(row(j, "Total")).toEqual(["Total", "", "", "", 81000, 81000]);
    expect(run("recent-transactions", { from: "2026-11-01", to: "2026-11-30" }).rows.map((r) => r.cells[2])).toEqual(["REC1", "BILL1"]);
    expect(row(run("account-list", { to: "2026-11-30" }), "2000")).toEqual(["2000", "Accounts payable", "Liability", "PKR", "Active", 8000]);
  });
});
