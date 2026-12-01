import { expect, it } from "vitest";
import { tool, type ToolSet } from "ai";
import { Experimental_ExtractionMockModelV4, MockLanguageModelV4 } from "ai/test";
import { z } from "zod";
import type { Attachment } from "../src/erp/lib/attachments";
import type { ErpData } from "../src/erp/lib/types";
import { createReadOnlyAgent } from "../src/server/agent/agent";
import { analysisTools } from "../src/server/agent/analysis-tools";
import { agentModels } from "../src/server/agent/models";
import { extraReadTools } from "../src/server/agent/read-tools";

const call = { toolCallId: "fixture", messages: [], context: {} };

it("writes a final answer after using the last available tool round", async () => {
  const usage = {
    inputTokens: { total: 5, noCache: 5, cacheRead: undefined, cacheWrite: undefined },
    outputTokens: { total: 5, text: 5, reasoning: undefined },
  };
  let round = 0;
  const chat = new MockLanguageModelV4({
    doGenerate: async ({ tools }) => {
      if (round++ === 0) {
        expect(tools).toHaveLength(1);
        return {
          content: [{ type: "tool-call", toolCallId: "lookup", toolName: "lookup_row", input: "{}" }],
          finishReason: { unified: "tool-calls", raw: undefined }, usage, warnings: [],
        };
      }
      expect(tools ?? []).toHaveLength(0);
      return {
        content: [{ type: "text", text: "PTCL Internet was a PKR 18,500.00 outflow." }],
        finishReason: { unified: "stop", raw: undefined }, usage, warnings: [],
      };
    },
  });
  const agent = createReadOnlyAgent({
    models: { ...agentModels("openai", "gpt-5.4-mini-2026-03-17", "fixture"), chat },
    books: undefined, maxSteps: 1, maxOutputTokens: 500, extraInstructions: "", onTool: () => {},
    externalTools: { lookup_row: tool({ inputSchema: z.object({}), execute: async () => ({ amount: "-18500.00" }) }) },
  });
  const result = await agent.generate({ prompt: "How much was the PTCL Internet bank payment?" });
  expect(result.text).toContain("PKR 18,500.00");
  expect(round).toBe(2);
});

it("only exposes read tools and honors the read tool switch", () => {
  const options = {
    models: agentModels("openai", "gpt-5.4-mini-2026-03-17", "fixture"),
    maxSteps: 3,
    maxOutputTokens: 2000,
    extraInstructions: "",
    onTool: () => {},
  };
  expect(Object.keys(createReadOnlyAgent({ ...options, books: undefined }).tools)).toEqual([]);
  expect(Object.keys(createReadOnlyAgent({ ...options, books: {} as ErpData }).tools).sort()).toEqual([
    "account_balances", "accounting_checks", "bank_review", "budget_vs_actual", "check_journal_draft", "contacts",
    "draft_expense", "draft_journal_entry", "get_transaction", "lookup_products", "reconciliation_status", "run_report", "search_transactions",
  ]);
  // The receipt reader is offered only when stored files can be loaded.
  const withFiles = createReadOnlyAgent({ ...options, books: {} as ErpData, readFile: async () => new Uint8Array() });
  expect(Object.keys(withFiles.tools)).toContain("read_attachment");
});

it("builds chat and extraction models for both providers", () => {
  expect(agentModels("openai", "gpt-5.4-mini-2026-03-17", "fixture")).toMatchObject({ provider: "openai", providerOptions: { openai: { store: false } } });
  const anthropic = agentModels("anthropic", "claude-sonnet-5-5", "fixture");
  expect(anthropic.provider).toBe("anthropic");
  expect(anthropic.providerOptions).toEqual({ anthropic: { effort: "medium" } }); // default effort
  // The chat's effort picker reaches both providers.
  expect(agentModels("anthropic", "claude-sonnet-5-5", "fixture", "high").providerOptions).toEqual({ anthropic: { effort: "high" } });
  expect(agentModels("openai", "gpt-5.4-mini-2026-03-17", "fixture", "low").providerOptions).toMatchObject({ openai: { reasoningEffort: "low" } });
  expect(typeof anthropic.extraction).toBe("object");
});

it("reports an unbalanced journal without modifying book data", async () => {
  const books = {
    accounts: [{ id: "1000", active: true }, { id: "3000", active: true }],
  } as ErpData;
  const tool = extraReadTools(books, () => {}).check_journal_draft;
  const result = await tool.execute!(
    { lines: [{ account: "1000", debit: "12.35", credit: "0" }, { account: "3000", debit: "0", credit: "12.34" }] },
    { toolCallId: "fixture", messages: [], context: {} },
  );
  expect(result).toEqual({ valid: false, debit_pkr: "12.35", credit_pkr: "12.34", issues: ["Debits and credits do not balance"] });
});

it("suggests a current bank rule and excludes matched statement rows", async () => {
  const row = { bank: "1000", date: "2026-11-26", amount: -1235, description: "Office shop", reference: "test" };
  const books = {
    accounts: [{ id: "5000", active: true }],
    statements: [{ ...row, id: "pending" }, { ...row, id: "matched" }],
    matches: [{ statement: "matched", ledger: "matched-line" }],
    bankCategories: [],
    bankRules: [{ name: "Supplies", account: "5000", active: true, direction: "out", operator: "contains", field: "description", value: "office" }],
    documents: [{ id: "expense", number: "EXP-1", type: "Expense", status: "Posted" }],
    ledger: [{ id: "available-line", document: "expense", account: "1000", date: row.date, debit: 0, credit: 1235 }],
  } as unknown as ErpData;
  const result = await extraReadTools(books, () => {}).bank_review.execute!(
    { limit: 20 }, { toolCallId: "fixture", messages: [], context: {} },
  );
  expect(result).toMatchObject({ total: 1, rows: [
    { amount: "-12.35", suggested_rule: { name: "Supplies", account: "5000" }, possible_matches: [{ number: "EXP-1", path: "/app/expense/expense" }] },
  ] });
  const searchResult = await extraReadTools(books, () => {}).bank_review.execute!({ search: "Office shop", limit: 20 }, call);
  expect(searchResult).toMatchObject({ total: 2, rows: [
    { id: "pending", status: "Uncategorised" },
    { id: "matched", status: "Matched", possible_matches: [] },
  ] });
});

it("compares budgets with posted actuals per account and game", async () => {
  const books = {
    accounts: [{ id: "5000", name: "Hosting", type: "Expense", active: true }, { id: "4000", name: "Sales", type: "Revenue", active: true }],
    budgets: [
      { id: "b1", month: "2026-10", account: "5000", game: null, amount: 100000 },
      { id: "b2", month: "2026-10", account: "5000", game: "Ludo", amount: 30000 },
      { id: "b3", month: "2026-10", account: "4000", game: null, amount: 500000 },
      { id: "b4", month: "2026-11", account: "5000", game: null, amount: 100000 },
    ],
    ledger: [
      { id: "l1", document: "d", account: "5000", date: "2026-10-05", debit: 60000, credit: 0, game: "Ludo", department: null },
      { id: "l2", document: "d", account: "5000", date: "2026-10-20", debit: 20000, credit: 5000, game: null, department: null },
      { id: "l3", document: "d", account: "4000", date: "2026-10-31", debit: 0, credit: 450000, game: null, department: null },
      { id: "l4", document: "d", account: "5000", date: "2026-11-01", debit: 99900, credit: 0, game: null, department: null },
    ],
  } as unknown as ErpData;
  const result = await analysisTools(books, () => {}).budget_vs_actual.execute!({ from_month: "2026-10" }, call);
  expect(result).toMatchObject({
    total: 3,
    rows: [
      { account: "4000 Sales", budget: "5000.00", actual: "4500.00", variance: "500.00", used_pct: 90 },
      { account: "5000 Hosting", game: "", budget: "1000.00", actual: "750.00", variance: "250.00", used_pct: 75 },
      { account: "5000 Hosting", game: "Ludo", budget: "300.00", actual: "600.00", variance: "-300.00", used_pct: 200 },
    ],
  });
});

it("reports reconciliation status per bank and card account", async () => {
  const books = {
    accounts: [
      { id: "1000", name: "Meezan", type: "Bank", currency: "PKR", active: true },
      { id: "1010", name: "USD bank", type: "Bank", currency: "USD", active: true },
      { id: "2150", name: "Card", type: "Liability", currency: "PKR", credit_card: true, active: true },
    ],
    reconciliations: [
      { id: "r1", account: "1000", statement_date: "2026-10-31", beginning: 0, ending: 50000, status: "Reconciled", cleared: ["a"] },
      { id: "r2", account: "1000", statement_date: "2026-11-30", beginning: 50000, ending: 0, status: "In progress", cleared: ["b"] },
    ],
    ledger: [
      { id: "a", account: "1000", date: "2026-10-10", debit: 50000, credit: 0 },
      { id: "b", account: "1000", date: "2026-11-02", debit: 0, credit: 12000 },
      { id: "c", account: "2150", date: "2026-11-03", debit: 0, credit: 4000 },
    ],
  } as unknown as ErpData;
  const result = (await analysisTools(books, () => {}).reconciliation_status.execute!({}, call)) as { accounts: unknown[] };
  expect(result.accounts).toEqual([
    {
      account: "1000 Meezan",
      last_reconciled: { statement_date: "2026-10-31", ending_balance: "500.00", path: "/app/reconcile/r1" },
      in_progress: { statement_date: "2026-11-30", ticked: 1, path: "/app/reconcile/r2" },
      unreconciled_transactions: 1,
      unreconciled_net: "-120.00",
    },
    { account: "2150 Card", last_reconciled: null, in_progress: null, unreconciled_transactions: 1, unreconciled_net: "40.00" },
  ]);
});

it("reads an uploaded bill through the extraction model and reports its token use", async () => {
  const file = { id: "att-1", key: "attachments/2026-11/x.pdf", name: "hosting-nov.pdf", content_type: "application/pdf", size: 10, document: null, uploader: "u", created: "" } as Attachment;
  const answers: Awaited<ReturnType<Experimental_ExtractionMockModelV4["doExtract"]>>["answers"] = {
    supplier: { type: "text", value: "Cloud Host Ltd" }, invoice_number: { type: "text", value: "CH-77" },
    date: { type: "date", value: "2026-11-02" }, due_date: { type: "date", value: null }, currency: { type: "text", value: "USD" },
    total: { type: "number", value: 120.5 }, tax: { type: "number", value: null },
    line_descriptions: { type: "list", value: ["Server", "Backup"] }, line_amounts: { type: "list", value: [100, 20.5] },
  };
  let sentFile: unknown;
  const extraction = new Experimental_ExtractionMockModelV4({
    doExtract: async (options) => {
      sentFile = options.state;
      return { answers, usage: { inputTokens: 900, outputTokens: 60 }, warnings: [] };
    },
  });
  const used: number[] = [];
  const agent = createReadOnlyAgent({
    models: { ...agentModels("openai", "gpt-5.4-mini-2026-03-17", "fixture"), extraction },
    books: { attachments: [file], documents: [] } as unknown as ErpData,
    maxSteps: 3, maxOutputTokens: 2000, extraInstructions: "", onTool: () => {},
    onUsage: (input, output) => used.push(input, output),
    readFile: async (f) => new TextEncoder().encode(`%PDF ${f.key}`),
  });
  const tools = agent.tools as ToolSet;
  const result = await tools.read_attachment.execute!({ file: "HOSTING" }, call);
  expect(result).toMatchObject({
    file: "hosting-nov.pdf",
    linked_transaction: null,
    extracted: { supplier: "Cloud Host Ltd", invoice_number: "CH-77", currency: "USD", total: 120.5, due_date: null, line_amounts: [100, 20.5] },
  });
  expect(JSON.stringify(sentFile)).toContain("application/pdf");
  expect(used).toEqual([900, 60]);
  expect(await tools.read_attachment.execute!({ file: "missing" }, call)).toMatchObject({ error: 'No uploaded file matches "missing"' });
});

it("returns a draft for the review card without saving anything", async () => {
  const books = {
    accounts: [
      { id: "1000", name: "Meezan", type: "Bank", currency: "PKR", active: true },
      { id: "5000", name: "Hosting", type: "Expense", currency: null, active: true },
    ],
    parties: [], documents: [], ledger: [], allocations: [], items: [],
  } as unknown as ErpData;
  const agent = createReadOnlyAgent({ models: agentModels("openai", "gpt-5.4-mini-2026-03-17", "fixture"), books, maxSteps: 3, maxOutputTokens: 2000, extraInstructions: "", onTool: () => {} });
  const tools = agent.tools as ToolSet;
  const result = (await tools.draft_expense.execute!({ date: "2026-11-27", amount: "120.50", account: "Hosting", bank: "1000", description: "Server" }, call)) as { saved: boolean; draft: { kind: string; fields: Record<string, string> } };
  expect(result.saved).toBe(false);
  expect(result.draft).toMatchObject({ kind: "expense", fields: { account: "5000", bank: "1000", amount: "120.50", currency: "PKR" } });
  // A failed draft returns the error and no draft.
  expect(await tools.draft_expense.execute!({ date: "2026-11-27", amount: "1", account: "Nope", bank: "1000", description: "x" }, call)).not.toHaveProperty("draft");
});
