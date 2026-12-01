import { describe, expect, it } from "vitest";
import type { ErpData } from "../src/erp/lib/types";
import type { RecurringTemplate } from "../src/erp/lib/recurring";
import { firstShortfall, forecast, forecastEvents, type PlanItem } from "../src/erp/lib/cash-forecast";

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


const rent = { id: "t1", name: "Office rent", type: "Expense", mode: "scheduled", interval: "monthly", every: 1, start_date: "2026-11-05", next_date: "2026-12-05", end_date: null, active: true, template: { amount: "500.00", rate: "1" } } as unknown as RecurringTemplate;
const advance: PlanItem = { id: "p1", date: "2026-12-10", description: "Publisher advance", amount: 200000, direction: "in", repeat: "none", until: null };
const payroll: PlanItem = { id: "p2", date: "2026-12-01", description: "Payroll", amount: 60000, direction: "out", repeat: "weekly", until: "2026-12-15" };

describe("cash flow planner", () => {
  it("lists overdue items in the first week and future ones on their due dates", () => {
    const ev = forecastEvents(S, "2026-12-01", "2026-12-31", [rent], [advance, payroll]);
    expect(ev.map((e) => [e.date, e.source, e.label, e.amount])).toEqual([
      ["2026-12-01", "invoices", "INV1 (overdue)", 30000],
      ["2026-12-01", "bills", "BILL1 (overdue)", -8000],
      ["2026-12-01", "planned", "Payroll", -60000],
      ["2026-12-05", "recurring", "Office rent", -50000],
      ["2026-12-08", "planned", "Payroll", -60000],
      ["2026-12-10", "planned", "Publisher advance", 200000],
      ["2026-12-15", "planned", "Payroll", -60000],
    ]);
  });

  it("rolls the balance forward week by week from today's bank balance", () => {
    const weeks = forecast(S, "2026-12-01", 3, [rent], [advance, payroll]);
    expect(weeks.map((w) => [w.start, w.opening, w.in, w.out, w.closing])).toEqual([
      ["2026-12-01", 117000, 30000, 118000, 29000],
      ["2026-12-08", 29000, 200000, 60000, 169000],
      ["2026-12-15", 169000, 0, 60000, 109000],
    ]);
    expect(firstShortfall(weeks)).toBeUndefined();
    // Without the publisher advance, the second week runs short.
    const tight = forecast(S, "2026-12-01", 3, [rent], [payroll]);
    expect(firstShortfall(tight)?.start).toBe("2026-12-08");
    // Sources can be switched off.
    expect(forecast(S, "2026-12-01", 1, [rent], [advance, payroll], ["invoices"])[0]).toMatchObject({ in: 30000, out: 0 });
  });
});
