import { describe, expect, it } from "vitest";
import type { ErpData } from "../src/erp/lib/types";
import { change, computeKpis, lastTwelveMonths, monthlyBurn, previousSpan } from "../src/erp/lib/kpis";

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


const kpi = (id: string) => computeKpis(S, { from: "2026-10-01", to: "2026-11-30" }).find((k) => k.id === id)!;

describe("KPIs", () => {
  it("compares with the previous period of the same length", () => {
    expect(previousSpan({ from: "2026-10-01", to: "2026-11-30" })).toEqual({ from: "2026-08-01", to: "2026-09-30" }); // 61 days each
    expect(lastTwelveMonths("2026-11-15").map((m) => m.label)).toEqual(["Dec 25", "Jan 26", "Feb 26", "Mar 26", "Apr 26", "May 26", "Jun 26", "Jul 26", "Aug 26", "Sep 26", "Oct 26", "Nov 26"]);
    expect(lastTwelveMonths("2026-11-15").at(-1)).toMatchObject({ from: "2026-11-01", to: "2026-11-15" });
  });

  it("computes profit, cash and balance-sheet measures that match the reports", () => {
    expect(kpi("revenue")).toMatchObject({ value: 50000, previous: 0 });
    expect(kpi("net_profit").value).toBe(39000);
    expect(kpi("net_margin")).toMatchObject({ value: 0.78, previous: null });
    expect(kpi("cash").value).toBe(117000);
    expect(kpi("operating_cash").value).toBe(17000); // equals the Statement of Cash Flows
    expect(kpi("current_ratio").value).toBeCloseTo(18.375);
    expect(kpi("debtor_days").value).toBeCloseTo(36.6);
    expect(kpi("creditor_days").value).toBeCloseTo((8000 / 11000) * 61);
    expect(kpi("overdue_share").value).toBe(1);
    expect(kpi("revenue").trend.at(-2)).toEqual({ month: "Oct 26", value: 50000 });
  });

  it("only reports burn and runway when cash is falling", () => {
    expect(kpi("burn").value).toBeNull();
    expect(kpi("runway").value).toBeNull();
    const spending = { ...S, ledger: [...S.ledger, { id: "x", document: "EXP1", date: "2026-11-20", account: "1000", debit: 0, credit: 90000, game: null, department: null }] } as ErpData;
    expect(monthlyBurn(spending, "2026-11-30")).toBe(Math.round(73000 / 3)); // 100,000 → 27,000 over 3 months
  });

  it("describes changes as percent for money and as differences otherwise", () => {
    expect(change({ format: "money", value: 150, previous: 100 })).toBe(0.5);
    expect(change({ format: "days", value: 30, previous: 45 })).toBe(-15);
    expect(change({ format: "money", value: 10, previous: 0 })).toBeNull();
    expect(change({ format: "ratio", value: null, previous: 2 })).toBeNull();
  });
});
