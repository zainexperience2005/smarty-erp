import { expect, it } from "vitest";
import type { Doc, Party } from "@/erp/lib/types";
import { searchBankTransactions, searchTransactions } from "@/erp/shell/search-index";

const customer: Party = { id: "customer", name: "Café Studio", type: "Customer", email: null, address: "", active: true };
const invoice: Doc = {
  id: "invoice", number: "INV-102", type: "Invoice", date: "2026-11-30", status: "Posted",
  party: customer.id, currency: "PKR", amount: 15000000, base: 15000000, version: 1,
  data: { memo: "November milestone", reference: "PO-17" }, creator: "owner", invoice_key: null,
  created: "2026-11-30T12:00:00Z",
};

it("finds transactions by number, counterparty, memo, reference, and amount", () => {
  for (const query of ["inv102", "INV 102", "invoice cafe", "november milestone", "PO-17", "PKR 150000"])
    expect(searchTransactions(query, [invoice], [customer], 8), query).toEqual([invoice]);
});

it("prioritizes exact numbers and excludes deleted transactions", () => {
  const partial = { ...invoice, id: "partial", number: "INV-1020" };
  const deleted = { ...invoice, id: "deleted", status: "Deleted" as const };
  expect(searchTransactions("INV-102", [deleted, partial, invoice], [], 1)).toEqual([invoice]);
});

it("finds uncategorised bank feed rows before they become documents", () => {
  const row = { id: "ptcl", bank: "1000", date: "2026-11-09", description: "PTCL INTERNET", reference: "BS-0005", amount: -1850000 };
  const bank = { id: "1000", name: "PKR bank", type: "Bank", currency: "PKR" as const, active: true };
  for (const query of ["ptcl internet", "BS-0005", "PKR bank 18500"]) {
    expect(searchBankTransactions(query, [row], [bank], 6)).toEqual([row]);
  }
});
