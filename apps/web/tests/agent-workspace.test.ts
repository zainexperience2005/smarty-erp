import { expect, it } from "vitest";
import { workspaceScopes } from "@/server/agent/workspace";
import { summarizeBooks } from "@/server/agent/scheduled";

it("requests Workspace scopes only for selected services", () => {
  expect(workspaceScopes({ drive: false, docs: false, sheets: true })).toEqual([
    "openid", "email", "https://www.googleapis.com/auth/spreadsheets",
  ]);
  expect(workspaceScopes({ drive: true, docs: true, sheets: false })).toContain("https://www.googleapis.com/auth/drive.file");
  expect(workspaceScopes({ drive: true, docs: false, sheets: false })).toContain("https://www.googleapis.com/auth/drive.file");
  expect(workspaceScopes({ gmail: true })).toEqual([
    "openid", "email", "https://www.googleapis.com/auth/gmail.readonly", "https://www.googleapis.com/auth/gmail.compose",
  ]);
});

it("computes closing cash and week movement from PKR bank ledger lines only", () => {
  const books: Parameters<typeof summarizeBooks>[1] = {
    documents: [], matches: [], bankCategories: [], statements: [], allocations: [],
    accounts: [{ id: "bank", name: "PKR bank", active: true, type: "Bank", currency: "PKR" }, { id: "dollars", name: "USD bank", active: true, type: "Bank", currency: "USD" }],
    ledger: [
      { id: "a", document: "a", game: null, department: null, account: "bank", date: "2026-11-19", debit: 20_000, credit: 0 },
      { id: "b", document: "b", game: null, department: null, account: "bank", date: "2026-11-25", debit: 0, credit: 2_500 },
      { id: "c", document: "c", game: null, department: null, account: "dollars", date: "2026-11-25", debit: 50_000, credit: 0 },
    ],
  };
  expect(summarizeBooks("cash", books, "2026-11-27", "2026-11-21").body)
    .toContain("Closing 175.00 · Net movement -25.00");
});
