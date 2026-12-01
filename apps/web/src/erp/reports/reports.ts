import { accountName, labelType, ledgerSum, outstanding, partyName, pnl } from "../lib/format";
import { MORE_REPORTS } from "./more-reports";
import type { Account, ErpData } from "../lib/types";

/**
 * The standard reports (CLAUDE.md §3.4) that our data supports today. Each is a pure function of the
 * loaded data, so the page, CSV export and print all use the same rows. Money values are minor units.
 */
export type ReportCol = { label: string; money?: boolean };
export type ReportRow = {
  cells: (string | number | null)[];
  kind?: "section" | "subtotal" | "total";
  /** Drill-down: account history or a transaction. */
  account?: string;
  doc?: string;
  indent?: boolean;
};
export type ReportResult = { cols: ReportCol[]; rows: ReportRow[]; note?: string };
export type ReportParams = { from: string; to: string; party: string };

export type ReportDef = {
  slug: string;
  name: string;
  section: ReportSection;
  description: string;
  /** "range" = from–to; "asof" = balances on a date. */
  mode: "range" | "asof";
  /** Shows a customer / supplier picker. */
  party?: true | "customer";
  keywords?: string;
  run: (S: ErpData, p: ReportParams) => ReportResult;
};
export type ReportSection = "Business overview" | "Who owes you" | "Sales and customers" | "What you owe" | "Expenses and suppliers" | "For my accountant";
/** QBO order (CLAUDE.md §3.4). */
export const SECTIONS: ReportSection[] = ["Business overview", "Who owes you", "Sales and customers", "What you owe", "Expenses and suppliers", "For my accountant"];

const credit = (a: Account) => ["Liability", "Equity", "Revenue"].includes(a.type);

function ageing(S: ErpData, type: "Invoice" | "Bill", asof: string): ReportResult {
  const docs = S.documents.filter((d) => d.type === type && ["Posted", "Reversed"].includes(d.status) && d.date <= asof && outstanding(S, d, asof) > 0);
  const rows: ReportRow[] = docs.map((d) => {
    const days = Math.floor((Date.parse(asof) - Date.parse(d.data.due ?? d.date)) / 86400000);
    const n = outstanding(S, d, asof);
    const bucket = days <= 0 ? 0 : days <= 30 ? 1 : days <= 60 ? 2 : days <= 90 ? 3 : 4;
    return { doc: d.id, cells: [partyName(S, d.party), d.number, d.data.due ?? d.date, d.currency, ...[0, 1, 2, 3, 4].map((i) => (i === bucket ? n : 0)), n] };
  });
  const currencies = new Set(docs.map((d) => d.currency));
  const total: ReportRow[] =
    currencies.size === 1
      ? [{ kind: "total", cells: ["Total", "", "", [...currencies][0], ...[4, 5, 6, 7, 8, 9].map((i) => rows.reduce((s, r) => s + Number(r.cells[i] ?? 0), 0))] }]
      : [];
  return {
    cols: [
      { label: type === "Invoice" ? "Customer" : "Supplier" },
      { label: type === "Invoice" ? "Invoice" : "Bill" },
      { label: "Due date" },
      { label: "Currency" },
      { label: "Current", money: true },
      { label: "1–30", money: true },
      { label: "31–60", money: true },
      { label: "61–90", money: true },
      { label: "91 and over", money: true },
      { label: "Total", money: true },
    ],
    rows: [...rows, ...total],
    note: currencies.size > 1 ? "Amounts are in each document's own currency, so no grand total is shown." : undefined,
  };
}

export function customerStatement(S: ErpData, { from, to, party }: ReportParams): ReportResult {
  const cols = [
    { label: "Date" }, { label: "Transaction" }, { label: "Type" }, { label: "Currency" },
    { label: "Amount", money: true }, { label: "Receivable balance", money: true },
  ];
  const customer = S.parties.find((entry) => entry.id === party && entry.type === "Customer");
  if (!customer) return { cols, rows: [], note: "Choose a customer to view their statement." };
  const types = ["Invoice", "Receipt", "Customer credit", "Sales receipt", "Refund receipt"];
  const reversalDates = new Map(S.ledger.filter((line) => line.id.endsWith("-R")).map((line) => [line.document, line.date]));
  const movements = S.documents
    .filter((doc) => doc.party === party && types.includes(doc.type) && ["Posted", "Reversed"].includes(doc.status))
    .flatMap((doc) => {
      const amount = ["Receipt", "Customer credit", "Refund receipt"].includes(doc.type) ? -doc.amount : doc.amount;
      const receivable = ["Sales receipt", "Refund receipt"].includes(doc.type) ? 0 : amount;
      const original = { doc, date: doc.date, amount, receivable, label: labelType(doc.type) };
      const reversedOn = reversalDates.get(doc.id);
      return reversedOn ? [original, { doc, date: reversedOn, amount: -amount, receivable: -receivable, label: "Reversal" }] : [original];
    })
    .filter((event) => event.date <= to)
    .sort((a, b) => a.date.localeCompare(b.date) || a.doc.created.localeCompare(b.doc.created));
  const rows: ReportRow[] = [];
  const currencies = [...new Set(movements.map(({ doc }) => doc.currency))].sort();
  for (const currency of currencies) {
    const events = movements.filter(({ doc }) => doc.currency === currency);
    let balance = events.filter(({ date }) => date < from).reduce((sum, row) => sum + row.receivable, 0);
    rows.push({ kind: "subtotal", cells: ["", "Opening balance", "", currency, null, balance] });
    for (const event of events.filter(({ date }) => date >= from)) {
      balance += event.receivable;
      rows.push({ doc: event.doc.id, cells: [event.date, event.doc.number, event.label, currency, event.amount, balance] });
    }
    rows.push({ kind: "total", cells: ["", "Closing balance", "", currency, null, balance] });
  }
  return { cols, rows };
}

export const REPORTS: ReportDef[] = [
  {
    slug: "profit-and-loss",
    name: "Profit and Loss",
    section: "Business overview",
    description: "Income and expenses for a period, and the resulting profit.",
    mode: "range",
    keywords: "p&l income statement",
    run: (S, { from, to }) => {
      const block = (type: "Revenue" | "Expense", title: string): [ReportRow[], number] => {
        const lines = S.accounts
          .filter((a) => a.type === type)
          .map((a) => ({ a, v: ledgerSum(S, a.id, to, from) * (type === "Revenue" ? -1 : 1) }))
          .filter((x) => x.v !== 0);
        const total = lines.reduce((s, x) => s + x.v, 0);
        return [[{ kind: "section", cells: [title, null] }, ...lines.map((x) => ({ indent: true, account: x.a.id, cells: [x.a.name, x.v] })), { kind: "subtotal", cells: [`Total ${title.toLowerCase()}`, total] }], total];
      };
      const [inc, income] = block("Revenue", "Income");
      const [exp, expenses] = block("Expense", "Expenses");
      return { cols: [{ label: "" }, { label: "Total (PKR)", money: true }], rows: [...inc, ...exp, { kind: "total", cells: ["Net profit", income - expenses] }] };
    },
  },
  {
    slug: "balance-sheet",
    name: "Balance Sheet",
    section: "Business overview",
    description: "What you own and owe on a date.",
    mode: "asof",
    keywords: "assets liabilities equity",
    run: (S, { to }) => {
      const group = (types: string[], title: string): [ReportRow[], number] => {
        const lines = S.accounts.filter((a) => types.includes(a.type)).map((a) => ({ a, v: ledgerSum(S, a.id, to) * (credit(a) ? -1 : 1) }));
        const shown = lines.filter((x) => x.v !== 0);
        const total = lines.reduce((s, x) => s + x.v, 0);
        return [[{ kind: "section", cells: [title, null] }, ...shown.map((x) => ({ indent: true, account: x.a.id, cells: [x.a.name, x.v] })), { kind: "subtotal", cells: [`Total ${title.toLowerCase()}`, total] }], total];
      };
      const [assets, totalAssets] = group(["Bank", "Asset"], "Assets");
      const [liab, totalLiab] = group(["Liability"], "Liabilities");
      const [equity, totalEquity] = group(["Equity"], "Equity");
      const result = -pnl(S, "Revenue", "0000", to) - pnl(S, "Expense", "0000", to);
      return {
        cols: [{ label: "" }, { label: "Total (PKR)", money: true }],
        rows: [
          ...assets.slice(0, -1),
          { kind: "total", cells: ["Total assets", totalAssets] },
          ...liab,
          ...equity.slice(0, -1),
          { indent: true, cells: ["Retained earnings / profit to date", result] },
          { kind: "subtotal", cells: ["Total equity", totalEquity + result] },
          { kind: "total", cells: ["Total liabilities and equity", totalLiab + totalEquity + result] },
        ],
      };
    },
  },
  {
    slug: "cash-movement",
    name: "Bank and cash movement",
    section: "Business overview",
    description: "Opening balance, money in, money out and closing balance of each bank account.",
    mode: "range",
    keywords: "cash flow bank",
    run: (S, { from, to }) => {
      const rows: ReportRow[] = S.accounts
        .filter((a) => a.type === "Bank")
        .map((a) => {
          const ls = S.ledger.filter((l) => l.account === a.id && l.date >= from && l.date <= to);
          return {
            account: a.id,
            cells: [
              a.name,
              S.ledger.filter((l) => l.account === a.id && l.date < from).reduce((s, l) => s + l.debit - l.credit, 0),
              ls.reduce((s, l) => s + l.debit, 0),
              ls.reduce((s, l) => s + l.credit, 0),
              ledgerSum(S, a.id, to),
            ],
          };
        });
      const sum = (i: number) => rows.reduce((s, r) => s + Number(r.cells[i]), 0);
      return {
        cols: [{ label: "Bank account" }, { label: "Opening (PKR)", money: true }, { label: "Money in", money: true }, { label: "Money out", money: true }, { label: "Closing (PKR)", money: true }],
        rows: [...rows, { kind: "total", cells: ["Total", sum(1), sum(2), sum(3), sum(4)] }],
        note: "Bank movements by posting date. This is a cash management report; a full cash-basis Profit and Loss is not available yet.",
      };
    },
  },
  {
    slug: "ar-ageing",
    name: "Accounts receivable ageing detail",
    section: "Who owes you",
    description: "Unpaid invoices by how long they are overdue.",
    mode: "asof",
    keywords: "aging customer receivables",
    run: (S, { to }) => ageing(S, "Invoice", to),
  },
  {
    slug: "customer-statement",
    name: "Customer statement",
    section: "Who owes you",
    description: "Customer transactions and opening and closing receivable balances by currency.",
    mode: "range",
    party: "customer",
    keywords: "customer statement opening closing balance",
    run: customerStatement,
  },
  {
    slug: "statements",
    name: "Customer and supplier statements",
    section: "Who owes you",
    description: "Invoices, bills, payments and credits for one customer or supplier, with open balances.",
    mode: "range",
    party: true,
    keywords: "party statement balance detail",
    run: (S, { from, to, party }) => ({
      cols: [{ label: "Date" }, { label: "Customer / supplier" }, { label: "No." }, { label: "Type" }, { label: "Currency" }, { label: "Amount", money: true }, { label: "Open balance", money: true }],
      rows: S.documents
        .filter((d) => ["Invoice", "Bill", "Payment", "Receipt", "Supplier credit", "Customer credit", "Sales receipt", "Refund receipt"].includes(d.type) && ["Posted", "Reversed"].includes(d.status) && d.date >= from && d.date <= to && (!party || d.party === party))
        .map((d) => ({ doc: d.id, cells: [d.date, partyName(S, d.party), d.number, labelType(d.type), d.currency, d.amount, ["Bill", "Invoice"].includes(d.type) ? outstanding(S, d, to) : null] })),
    }),
  },
  {
    slug: "ap-ageing",
    name: "Accounts payable ageing detail",
    section: "What you owe",
    description: "Unpaid bills by how long they are overdue.",
    mode: "asof",
    keywords: "aging supplier payables",
    run: (S, { to }) => ageing(S, "Bill", to),
  },
  {
    slug: "trial-balance",
    name: "Trial Balance",
    section: "For my accountant",
    description: "Opening balance, debits, credits and closing balance of every account.",
    mode: "range",
    keywords: "tb",
    run: (S, { from, to }) => {
      const rows: ReportRow[] = S.accounts.map((a) => {
        const ls = S.ledger.filter((l) => l.account === a.id && l.date >= from && l.date <= to);
        const opening = S.ledger.filter((l) => l.account === a.id && l.date < from).reduce((s, l) => s + l.debit - l.credit, 0);
        return { account: a.id, cells: [`${a.id} · ${a.name}`, opening, ls.reduce((s, l) => s + l.debit, 0), ls.reduce((s, l) => s + l.credit, 0), ledgerSum(S, a.id, to)] };
      });
      const sum = (i: number) => rows.reduce((s, r) => s + Number(r.cells[i]), 0);
      const diff = S.ledger.filter((l) => l.date <= to).reduce((s, l) => s + l.debit - l.credit, 0);
      return {
        cols: [{ label: "Account" }, { label: "Opening net", money: true }, { label: "Debits", money: true }, { label: "Credits", money: true }, { label: "Closing net", money: true }],
        rows: [...rows, { kind: "total", cells: ["Total", sum(1), sum(2), sum(3), sum(4)] }],
        note: diff === 0 ? "Debits equal credits: the trial balance is in balance." : `Out of balance by ${(diff / 100).toFixed(2)} PKR.`,
      };
    },
  },
  {
    slug: "general-ledger",
    name: "General Ledger",
    section: "For my accountant",
    description: "Every posted ledger line, grouped by account, with a running balance.",
    mode: "range",
    keywords: "gl transactions by account",
    run: (S, { from, to }) => {
      const rows: ReportRow[] = [];
      for (const a of S.accounts) {
        const ls = S.ledger.filter((l) => l.account === a.id && l.date >= from && l.date <= to).sort((x, y) => x.date.localeCompare(y.date));
        if (!ls.length) continue;
        let bal = S.ledger.filter((l) => l.account === a.id && l.date < from).reduce((s, l) => s + l.debit - l.credit, 0);
        rows.push({ kind: "section", account: a.id, cells: [`${a.id} · ${a.name}`, null, null, null, null, bal, null, null] });
        for (const l of ls) {
          bal += l.debit - l.credit;
          const d = S.documents.find((z) => z.id === l.document);
          rows.push({ indent: true, doc: l.document, cells: [l.date, d ? `${labelType(d.type)} ${d.number}` : "", d ? partyName(S, d.party) : "", l.debit || null, l.credit || null, bal, l.game ?? "", l.department ?? ""] });
        }
        rows.push({ kind: "subtotal", cells: [`Total ${a.name}`, "", "", ls.reduce((s, l) => s + l.debit, 0), ls.reduce((s, l) => s + l.credit, 0), bal, "", ""] });
      }
      return {
        cols: [{ label: "Date" }, { label: "Transaction" }, { label: "Name" }, { label: "Debit", money: true }, { label: "Credit", money: true }, { label: "Balance", money: true }, { label: "Game" }, { label: "Department" }],
        rows,
      };
    },
  },
];

REPORTS.push(...MORE_REPORTS);

export const reportBySlug = (slug: string) => REPORTS.find((r) => r.slug === slug);
export const accountLabel = (S: ErpData, id: string) => accountName(S, id);
