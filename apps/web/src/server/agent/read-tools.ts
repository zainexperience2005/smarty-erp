import "server-only";
import { tool } from "ai";
import { z } from "zod";
import { findRule } from "../../erp/lib/bank-rules";
import type { ErpData } from "../../erp/lib/types";
import { editTxnPath } from "../../erp/lib/txn";
import { minor } from "../erp/money";

const dateRange = { from: z.iso.date().optional(), to: z.iso.date().optional() };
const limit = z.number().int().min(1).max(50).default(20);
const units = (amount: number) => (amount / 100).toFixed(2);
const isInRange = (date: string, from?: string, to?: string) => (!from || date >= from) && (!to || date <= to);

export function extraReadTools(books: ErpData, onTool: (name: string, ok: boolean) => void) {
  return {
    lookup_products: tool({
      description: "Find catalog products and services by name or SKU. Prices are in PKR.",
      inputSchema: z.object({ search: z.string().trim().max(120).default(""), include_inactive: z.boolean().default(false), limit }),
      execute: ({ search, include_inactive, limit }) => {
        const needle = search.toLowerCase();
        const rows = books.items.filter((item) => (include_inactive || item.active) &&
          [item.name, item.sku ?? ""].some((value) => value.toLowerCase().includes(needle)));
        onTool("lookup_products", true);
        return {
          path: "/app/productsandservices", total: rows.length, currency: "PKR",
          items: rows.slice(0, limit).map((item) => ({
            name: item.name, sku: item.sku, type: item.type, active: item.active,
            sales_price: units(item.sales_price), purchase_cost: units(item.purchase_cost),
          })),
        };
      },
    }),
    bank_review: tool({
      description: "Find imported bank statement rows by reference or description (for example BS-0005), including matched rows when searching. Without a search, list unmatched rows. Returns bank name, review status, suggested rules and possible ledger matches.",
      inputSchema: z.object({ search: z.string().trim().max(120).optional(), bank: z.string().trim().max(20).optional(), ...dateRange, limit }),
      execute: ({ search, bank, from, to, limit }) => {
        const query = search?.trim().toLowerCase();
        const matchedStatement = new Set(books.matches.map((match) => match.statement));
        const matchedLedger = new Set(books.matches.map((match) => match.ledger));
        const activeAccounts = new Set(books.accounts.filter((account) => account.active).map((account) => account.id));
        const rules = books.bankRules.filter((rule) => rule.active && activeAccounts.has(rule.account));
        const docs = new Map(books.documents.map((doc) => [doc.id, doc]));
        const linked = new Map(books.bankCategories.map((entry) => [entry.statement, entry.document]));
        const candidates = new Map<string, typeof books.ledger>();
        for (const line of books.ledger) {
          const doc = docs.get(line.document);
          if (matchedLedger.has(line.id) || doc?.status !== "Posted") continue;
          const key = `${line.account}:${line.date}:${line.debit - line.credit}`;
          const matching = candidates.get(key) ?? [];
          if (matching.length < 5) matching.push(line);
          candidates.set(key, matching);
        }
        const accounts = new Map(books.accounts.map((account) => [account.id, account.name]));
        const rows = books.statements.filter((row) => (!bank || row.bank === bank) && isInRange(row.date, from, to) &&
          (query ? [row.reference, row.description].some((value) => value.toLowerCase().includes(query)) : !matchedStatement.has(row.id)));
        onTool("bank_review", true);
        return {
          path: "/app/banking", total: rows.length, currency: "PKR",
          rows: rows.slice(0, limit).map((row) => {
            const categorized = docs.get(linked.get(row.id) ?? "");
            const active = categorized && !["Cancelled", "Reversed", "Deleted"].includes(categorized.status);
            const matched = matchedStatement.has(row.id);
            const rule = active || matched ? undefined : findRule(rules, row);
            return {
              id: row.id, bank_name: accounts.get(row.bank) ?? row.bank,
              status: active ? "Categorised" : matched ? "Matched" : "Uncategorised",
              path: `/app/banking?statement=${encodeURIComponent(row.id)}`,
              bank: row.bank, date: row.date, description: row.description, reference: row.reference, amount: units(row.amount),
              categorization: active ? categorized.number : null,
              suggested_rule: rule ? { name: rule.name, account: rule.account } : null,
              possible_matches: (matched || active ? [] : candidates.get(`${row.bank}:${row.date}:${row.amount}`) ?? []).flatMap((line) => {
                const doc = docs.get(line.document);
                return doc ? [{ number: doc.number, path: editTxnPath(doc.type, doc.id) }] : [];
              }),
            };
          }),
        };
      },
    }),
    accounting_checks: tool({
      description: "Find possible duplicate bills by supplier and reference, missing FX rates, drafts in closed periods, and transactions above a user-specified absolute PKR amount.",
      inputSchema: z.object({ ...dateRange, large_amount_pkr: z.string().regex(/^\d{1,10}(\.\d{1,2})?$/).optional(), limit }),
      execute: ({ from, to, large_amount_pkr, limit }) => {
        const threshold = large_amount_pkr ? Math.round(Number(large_amount_pkr) * 100) : undefined;
        const closedPeriods = new Set(books.periods.filter((period) => period.closed).map((period) => period.month));
        const docs = books.documents.filter((doc) => !["Cancelled", "Reversed", "Deleted"].includes(doc.status));
        const bills = new Map<string, number>();
        const billKey = (party: string, reference: string) => JSON.stringify([party, reference]);
        for (const doc of docs) {
          const reference = doc.data.reference?.trim().toLowerCase();
          if (doc.type === "Bill" && doc.party && reference) {
            const key = billKey(doc.party, reference);
            bills.set(key, (bills.get(key) ?? 0) + 1);
          }
        }
        const rows = docs.filter((doc) => isInRange(doc.date, from, to)).flatMap((doc) => {
          const reference = doc.data.reference?.trim().toLowerCase();
          const checks: string[] = [];
          if (doc.type === "Bill" && doc.party && reference && (bills.get(billKey(doc.party, reference)) ?? 0) > 1) checks.push("Possible duplicate supplier reference");
          if (doc.currency !== "PKR" && !(Number(doc.data.rate) > 0)) checks.push("Missing or invalid FX rate");
          if (doc.status !== "Posted" && closedPeriods.has(doc.date.slice(0, 7))) checks.push("Unposted transaction in closed period");
          if (threshold !== undefined && Math.abs(doc.base) > threshold) checks.push("Above requested PKR threshold");
          return checks.length ? [{ number: doc.number, date: doc.date, status: doc.status, amount_pkr: units(doc.base), checks, path: editTxnPath(doc.type, doc.id) }] : [];
        });
        onTool("accounting_checks", true);
        return { total: rows.length, rows: rows.slice(0, limit) };
      },
    }),
    check_journal_draft: tool({
      description: "Validate a proposed PKR journal for active accounts, debit and credit amounts, and balance. Does not create or save a draft.",
      inputSchema: z.object({ lines: z.array(z.object({
        account: z.string().trim().min(1).max(20),
        debit: z.string().regex(/^\d{1,10}(\.\d{1,2})?$/).default("0"),
        credit: z.string().regex(/^\d{1,10}(\.\d{1,2})?$/).default("0"),
      })).min(2).max(50) }),
      execute: ({ lines }) => {
        const active = new Set(books.accounts.filter((account) => account.active).map((account) => account.id));
        let debit = 0;
        let credit = 0;
        const issues: string[] = [];
        for (const [index, line] of lines.entries()) {
          if (!active.has(line.account) || ["1100", "2000"].includes(line.account)) issues.push(`Line ${index + 1}: choose an active, non-control account`);
          try {
            const dr = minor(line.debit);
            const cr = minor(line.credit);
            if ((dr > 0) === (cr > 0)) issues.push(`Line ${index + 1}: enter either a debit or a credit`);
            debit += dr;
            credit += cr;
          } catch {
            issues.push(`Line ${index + 1}: amount is out of range`);
          }
        }
        if (debit !== credit) issues.push("Debits and credits do not balance");
        onTool("check_journal_draft", true);
        return { valid: !issues.length, debit_pkr: units(debit), credit_pkr: units(credit), issues };
      },
    }),
  };
}
