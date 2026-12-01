import "server-only";
import { tool } from "ai";
import { z } from "zod";
import { reconcilable, effect } from "../../erp/lib/reconcile";
import type { Attachment } from "../../erp/lib/attachments";
import type { ErpData } from "../../erp/lib/types";
import { editTxnPath } from "../../erp/lib/txn";
import { today } from "../../erp/lib/format";

/** Fields read from a receipt or bill; amounts in the document's own currency. */
export type ReceiptFields = {
  supplier: string | null;
  invoice_number: string | null;
  date: string | null;
  due_date: string | null;
  currency: string | null;
  total: number | null;
  tax: number | null;
  line_descriptions: string[] | null;
  line_amounts: number[] | null;
};

const units = (amount: number) => (amount / 100).toFixed(2);
const MONTH = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "YYYY-MM");
const monthEnd = (m: string) => {
  const [y, mo] = m.split("-").map(Number);
  return `${m}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, "0")}`;
};

/**
 * Read-only analysis tools (§7.3 A): budgets vs actual, reconciliation status, and reading an
 * uploaded receipt or bill. `readAttachment` does the model call; it is injected so tests never
 * call a provider.
 */
export function analysisTools(books: ErpData, onTool: (name: string, ok: boolean) => void, readAttachment?: (file: Attachment) => Promise<ReceiptFields>) {
  const tools = {
    budget_vs_actual: tool({
      description: "Compare monthly budgets with actual posted amounts per account (and game/project when the budget has one), for one month or a range of months. Amounts in PKR.",
      inputSchema: z.object({ from_month: MONTH, to_month: MONTH.optional() }),
      execute: ({ from_month, to_month }) => {
        const last = to_month ?? from_month;
        const accounts = new Map(books.accounts.map((a) => [a.id, a]));
        const rows = books.budgets
          .filter((b) => b.month >= from_month && b.month <= last)
          .map((b) => {
            const account = accounts.get(b.account);
            const net = books.ledger
              .filter((l) => l.account === b.account && l.date >= `${b.month}-01` && l.date <= monthEnd(b.month) && (!b.game || l.game === b.game))
              .reduce((sum, l) => sum + l.debit - l.credit, 0);
            const actual = account && ["Liability", "Equity", "Revenue"].includes(account.type) ? -net : net;
            return { month: b.month, account: `${b.account} ${account?.name ?? ""}`.trim(), game: b.game ?? "", budget: units(b.amount), actual: units(actual), variance: units(b.amount - actual), used_pct: b.amount ? Math.round((actual / b.amount) * 100) : null };
          })
          .sort((a, b) => a.month.localeCompare(b.month) || a.account.localeCompare(b.account));
        onTool("budget_vs_actual", true);
        return { path: "/app/budgets", currency: "PKR", months: `${from_month} to ${last}`, total: rows.length, rows: rows.slice(0, 100), note: rows.length ? undefined : "No budgets are set for these months." };
      },
    }),

    reconciliation_status: tool({
      description: "For each bank and credit card account that can be reconciled: the last reconciled statement, any reconciliation in progress, and how many transactions up to today are not yet reconciled.",
      inputSchema: z.object({}),
      execute: () => {
        const day = today();
        const rows = books.accounts.filter((a) => a.active && reconcilable(a)).map((a) => {
          const mine = books.reconciliations.filter((r) => r.account === a.id);
          const done = mine.filter((r) => r.status === "Reconciled").sort((x, y) => y.statement_date.localeCompare(x.statement_date));
          const cleared = new Set(done.flatMap((r) => r.cleared));
          const open = books.ledger.filter((l) => l.account === a.id && l.date <= day && !cleared.has(l.id));
          const progress = mine.find((r) => r.status === "In progress");
          return {
            account: `${a.id} ${a.name}`,
            last_reconciled: done[0] ? { statement_date: done[0].statement_date, ending_balance: units(done[0].ending), path: `/app/reconcile/${done[0].id}` } : null,
            in_progress: progress ? { statement_date: progress.statement_date, ticked: progress.cleared.length, path: `/app/reconcile/${progress.id}` } : null,
            unreconciled_transactions: open.length,
            unreconciled_net: units(open.reduce((s, l) => s + effect(a, l), 0)),
          };
        });
        onTool("reconciliation_status", true);
        return { path: "/app/reconcile", currency: "PKR", accounts: rows };
      },
    }),
  };
  if (!readAttachment) return tools;

  return {
    ...tools,
    read_attachment: tool({
      description:
        "Read an uploaded receipt or bill (PDF or image) from Receipts & attachments and extract supplier, invoice number, dates, currency, total, tax and line items. Find the file by name or id. Extracted values can be wrong: present them for the user to check, never as recorded facts.",
      inputSchema: z.object({ file: z.string().trim().min(1).max(200).describe("File name (or part of it) or attachment id") }),
      execute: async ({ file }) => {
        const q = file.toLowerCase();
        const found = books.attachments.find((a) => a.id === file) ?? books.attachments.find((a) => a.name.toLowerCase().includes(q));
        if (!found) {
          onTool("read_attachment", false);
          return { error: `No uploaded file matches "${file}"`, path: "/app/attachments" };
        }
        if (found.content_type === "image/heic") {
          onTool("read_attachment", false);
          return { error: "HEIC photos cannot be read yet; upload it as JPEG or PDF.", path: "/app/attachments" };
        }
        try {
          const fields = await readAttachment(found);
          onTool("read_attachment", true);
          const linked = found.document ? books.documents.find((d) => d.id === found.document) : undefined;
          return {
            file: found.name,
            linked_transaction: linked ? { number: linked.number, path: editTxnPath(linked.type, linked.id) } : null,
            extracted: fields,
            note: "Read automatically from the file; check before using.",
            path: "/app/attachments",
          };
        } catch {
          onTool("read_attachment", false);
          return { error: "The file could not be read.", path: "/app/attachments" };
        }
      },
    }),
  };
}
