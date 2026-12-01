import { labelType, ledgerSum, outstanding, partyName } from "../lib/format";
import type { Account, Doc, ErpData } from "../lib/types";
import type { ReportCol, ReportDef, ReportResult, ReportRow } from "./reports";

/**
 * Phase 6.1: the remaining QBO standard reports (CLAUDE.md §3.4) our data supports. Pure functions
 * of the loaded data, like reports.ts; money values are minor units. Amounts in PKR use each
 * document's base value or the ledger; per-document reports keep the document's own currency.
 */

const LIVE = ["Posted", "Reversed"];
const isCredit = (a: Account) => ["Liability", "Equity", "Revenue"].includes(a.type);
const natural = (a: Account, net: number) => (isCredit(a) ? -net : net) || 0; // no "-0" for empty credit accounts
const sumCells = (rows: ReportRow[], i: number) => rows.reduce((s, r) => s + Number(r.cells[i] ?? 0), 0);
const money = (label: string): ReportCol => ({ label, money: true });
const docOf = (S: ErpData) => {
  const map = new Map(S.documents.map((d) => [d.id, d]));
  return (id: string) => map.get(id);
};
const name = (S: ErpData, d?: Doc) => (d?.party ? partyName(S, d.party) : "");
const linesIn = (S: ErpData, account: string, from: string, to: string) =>
  S.ledger.filter((l) => l.account === account && l.date >= from && l.date <= to).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
const opening = (S: ErpData, account: string, from: string) => S.ledger.filter((l) => l.account === account && l.date < from).reduce((s, l) => s + l.debit - l.credit, 0);

// ── Dates ────────────────────────────────────────────────────────────────────────────────────
const pad = (n: number) => String(n).padStart(2, "0");
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const iso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
};
const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
/** Same day one year earlier (29 Feb → 28 Feb). */
const yearEarlier = (date: string) => {
  const [y, m, d] = date.split("-").map(Number);
  return `${y - 1}-${pad(m)}-${pad(Math.min(d, lastDay(y - 1, m)))}`;
};
/** Calendar months touched by from–to, each clipped to the range. At most 36. */
function months(from: string, to: string) {
  const out: { label: string; from: string; to: string }[] = [];
  let [y, m] = from.split("-").map(Number);
  while (out.length < 36) {
    const start = `${y}-${pad(m)}-01`;
    const end = `${y}-${pad(m)}-${pad(lastDay(y, m))}`;
    if (start > to) break;
    out.push({ label: `${MONTH_NAMES[m - 1]} ${y}`, from: start < from ? from : start, to: end > to ? to : end });
    if (++m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

// ── Profit and loss ──────────────────────────────────────────────────────────────────────────
const PNL_TYPES = [
  { type: "Revenue", title: "Income" },
  { type: "Expense", title: "Expenses" },
] as const;
/** Rows of income and expense accounts with one value per period, plus totals and net profit. */
function pnlColumns(S: ErpData, periods: { from: string; to: string }[], withTotal: boolean): ReportRow[] {
  const rows: ReportRow[] = [];
  const totals: Record<string, number[]> = {};
  for (const { type, title } of PNL_TYPES) {
    const lines = S.accounts
      .filter((a) => a.type === type)
      .map((a) => ({ a, v: periods.map((p) => natural(a, ledgerSum(S, a.id, p.to, p.from))) }))
      .filter((x) => x.v.some((n) => n !== 0));
    const t = periods.map((_, i) => lines.reduce((s, x) => s + x.v[i], 0));
    totals[type] = t;
    const cell = (v: number[]) => (withTotal ? [...v, v.reduce((s, n) => s + n, 0)] : v);
    rows.push({ kind: "section", cells: [title, ...cell(periods.map(() => 0)).map(() => null)] });
    for (const x of lines) rows.push({ indent: true, account: x.a.id, cells: [x.a.name, ...cell(x.v)] });
    rows.push({ kind: "subtotal", cells: [`Total ${title.toLowerCase()}`, ...cell(t)] });
  }
  const net = periods.map((_, i) => totals.Revenue[i] - totals.Expense[i]);
  rows.push({ kind: "total", cells: ["Net profit", ...(withTotal ? [...net, net.reduce((s, n) => s + n, 0)] : net)] });
  return rows;
}

function pnlByMonth(S: ErpData, { from, to }: { from: string; to: string }): ReportResult {
  const ms = months(from, to);
  return {
    cols: [{ label: "" }, ...ms.map((m) => money(m.label)), money("Total")],
    rows: pnlColumns(S, ms, true),
    note: dayDiff(from, to) > 1100 ? "Shows the first 36 months of the range." : undefined,
  };
}

function pnlComparison(S: ErpData, { from, to }: { from: string; to: string }): ReportResult {
  const length = dayDiff(from, to);
  const prev = { from: addDays(from, -length - 1), to: addDays(from, -1) };
  const rows = pnlColumns(S, [{ from, to }, prev], false).map((r) => {
    if (r.kind === "section") return { ...r, cells: [...r.cells, null, null] };
    const [label, cur, before] = r.cells as [string, number, number];
    const change = cur - before;
    return { ...r, cells: [label, cur, before, change, before ? `${((change / Math.abs(before)) * 100).toFixed(1)}%` : ""] };
  });
  return { cols: [{ label: "" }, money(`${from} – ${to}`), money(`${prev.from} – ${prev.to}`), money("Change"), { label: "% change" }], rows };
}

/** Every posted line of the chosen account types, grouped by account, with running totals. */
function accountDetail(S: ErpData, types: string[], from: string, to: string, withOpening: boolean): ReportRow[] {
  const doc = docOf(S);
  const rows: ReportRow[] = [];
  for (const a of S.accounts.filter((x) => types.includes(x.type))) {
    const ls = linesIn(S, a.id, from, to);
    const open = withOpening ? natural(a, opening(S, a.id, from)) : 0;
    if (!ls.length && !open) continue;
    let bal = open;
    rows.push({ kind: "section", account: a.id, cells: [`${a.id} · ${a.name}`, "", "", "", null, withOpening ? open : null] });
    for (const l of ls) {
      const d = doc(l.document);
      const amount = natural(a, l.debit - l.credit);
      bal += amount;
      rows.push({ indent: true, doc: l.document, cells: [l.date, d ? `${labelType(d.type)} ${d.number}` : "", name(S, d), (d?.data.description ?? "").slice(0, 80), amount, bal] });
    }
    rows.push({ kind: "subtotal", cells: [`Total ${a.name}`, "", "", "", bal - open, bal] });
  }
  return rows;
}
const detailCols = [{ label: "Date" }, { label: "Transaction" }, { label: "Name" }, { label: "Description" }, money("Amount (PKR)"), money("Balance")];

// ── Balance sheet ────────────────────────────────────────────────────────────────────────────
function balanceColumn(S: ErpData, asof: string) {
  const v = (types: string[]) => S.accounts.filter((a) => types.includes(a.type)).map((a) => ({ a, v: natural(a, ledgerSum(S, a.id, asof)) }));
  const profit = -S.ledger.filter((l) => l.date <= asof && S.accounts.find((a) => a.id === l.account && ["Revenue", "Expense"].includes(a.type))).reduce((s, l) => s + l.debit - l.credit, 0);
  return { assets: v(["Bank", "Asset"]), liabilities: v(["Liability"]), equity: v(["Equity"]), profit };
}

function balanceSheetComparison(S: ErpData, { to }: { to: string }): ReportResult {
  const before = yearEarlier(to);
  const [a, b] = [balanceColumn(S, to), balanceColumn(S, before)];
  const rows: ReportRow[] = [];
  const pair = (label: string, x: number, y: number, kind?: ReportRow["kind"], account?: string, indent?: boolean): ReportRow => ({ kind, account, indent, cells: [label, x, y, x - y] });
  const group = (title: string, xs: typeof a.assets, ys: typeof b.assets, extra?: [number, number]) => {
    rows.push({ kind: "section", cells: [title, null, null, null] });
    xs.forEach((x, i) => {
      if (x.v || ys[i].v) rows.push(pair(x.a.name, x.v, ys[i].v, undefined, x.a.id, true));
    });
    if (extra) rows.push(pair("Retained earnings / profit to date", extra[0], extra[1], undefined, undefined, true));
    const tx = xs.reduce((s, x) => s + x.v, 0) + (extra?.[0] ?? 0);
    const ty = ys.reduce((s, y) => s + y.v, 0) + (extra?.[1] ?? 0);
    rows.push(pair(`Total ${title.toLowerCase()}`, tx, ty, "subtotal"));
    return [tx, ty];
  };
  const [ta, tb] = group("Assets", a.assets, b.assets);
  rows.push(pair("Total assets", ta, tb, "total"));
  const [la, lb] = group("Liabilities", a.liabilities, b.liabilities);
  const [ea, eb] = group("Equity", a.equity, b.equity, [a.profit, b.profit]);
  rows.push(pair("Total liabilities and equity", la + ea, lb + eb, "total"));
  return { cols: [{ label: "" }, money(`As of ${to}`), money(`As of ${before}`), money("Change")], rows };
}

// ── Statement of cash flows (indirect method) ────────────────────────────────────────────────
function cashFlows(S: ErpData, { from, to }: { from: string; to: string }): ReportResult {
  const change = (a: Account) => {
    const ls = S.ledger.filter((l) => l.account === a.id && l.date >= from && l.date <= to);
    return -ls.reduce((s, l) => s + l.debit - l.credit, 0); // cash effect of a non-bank account
  };
  const profit = S.accounts.filter((a) => ["Revenue", "Expense"].includes(a.type)).reduce((s, a) => s + change(a), 0);
  const operating = S.accounts.filter((a) => ["Asset", "Liability"].includes(a.type)).map((a) => ({ a, v: change(a) })).filter((x) => x.v);
  const financing = S.accounts.filter((a) => a.type === "Equity").map((a) => ({ a, v: change(a) })).filter((x) => x.v);
  const op = profit + operating.reduce((s, x) => s + x.v, 0);
  const fin = financing.reduce((s, x) => s + x.v, 0);
  const banks = S.accounts.filter((a) => a.type === "Bank");
  const start = banks.reduce((s, a) => s + opening(S, a.id, from), 0);
  const end = banks.reduce((s, a) => s + ledgerSum(S, a.id, to), 0);
  return {
    cols: [{ label: "" }, money("Total (PKR)")],
    rows: [
      { kind: "section", cells: ["Operating activities", null] },
      { indent: true, cells: ["Net profit", profit] },
      ...operating.map((x) => ({ indent: true, account: x.a.id, cells: [`Change in ${x.a.name}`, x.v] })),
      { kind: "subtotal", cells: ["Net cash from operating activities", op] },
      { kind: "section", cells: ["Investing activities", null] },
      { kind: "subtotal", cells: ["Net cash from investing activities", 0] },
      { kind: "section", cells: ["Financing activities", null] },
      ...financing.map((x) => ({ indent: true, account: x.a.id, cells: [x.a.name, x.v] })),
      { kind: "subtotal", cells: ["Net cash from financing activities", fin] },
      { kind: "total", cells: ["Net change in cash", op + fin] },
      { cells: ["Cash at beginning of period", start] },
      { kind: "total", cells: ["Cash at end of period", end] },
    ],
    note:
      (op + fin === end - start ? "" : "The net change does not match the bank balances; check for unbalanced entries. ") +
      "Fixed assets are not tracked separately yet, so all asset and liability changes are shown under operating activities.",
  };
}

// ── Receivables and payables ─────────────────────────────────────────────────────────────────
const BUCKETS = ["Current", "1–30", "31–60", "61–90", "91 and over"];
const bucket = (asof: string, due: string) => {
  const days = dayDiff(due, asof);
  return days <= 0 ? 0 : days <= 30 ? 1 : days <= 60 ? 2 : days <= 90 ? 3 : 4;
};
const openDocs = (S: ErpData, type: "Invoice" | "Bill", asof: string) =>
  S.documents.filter((d) => d.type === type && LIVE.includes(d.status) && d.date <= asof && outstanding(S, d, asof) > 0);

function ageingSummary(S: ErpData, type: "Invoice" | "Bill", asof: string): ReportResult {
  const by = new Map<string, { party: string; currency: string; v: number[] }>();
  for (const d of openDocs(S, type, asof)) {
    const key = `${d.party}|${d.currency}`;
    const row = by.get(key) ?? { party: partyName(S, d.party), currency: d.currency, v: [0, 0, 0, 0, 0] };
    row.v[bucket(asof, d.data.due ?? d.date)] += outstanding(S, d, asof);
    by.set(key, row);
  }
  const rows: ReportRow[] = [...by.values()].sort((a, b) => a.party.localeCompare(b.party)).map((r) => ({ cells: [r.party, r.currency, ...r.v, r.v.reduce((s, n) => s + n, 0)] }));
  const currencies = new Set([...by.values()].map((r) => r.currency));
  if (rows.length && currencies.size === 1) rows.push({ kind: "total", cells: ["Total", [...currencies][0], ...[2, 3, 4, 5, 6, 7].map((i) => sumCells(rows, i))] });
  return {
    cols: [{ label: type === "Invoice" ? "Customer" : "Supplier" }, { label: "Currency" }, ...BUCKETS.map(money), money("Total")],
    rows,
    note: currencies.size > 1 ? "Amounts are in each document's own currency, so no grand total is shown." : undefined,
  };
}

function openList(S: ErpData, type: "Invoice" | "Bill", asof: string): ReportResult {
  const rows: ReportRow[] = openDocs(S, type, asof)
    .sort((a, b) => (a.data.due ?? a.date).localeCompare(b.data.due ?? b.date))
    .map((d) => {
      const due = d.data.due ?? d.date;
      const late = dayDiff(due, asof);
      return { doc: d.id, cells: [d.date, d.number, partyName(S, d.party), due, late > 0 ? `${late} days overdue` : "Not due", d.currency, d.amount, outstanding(S, d, asof)] };
    });
  return { cols: [{ label: "Date" }, { label: "No." }, { label: type === "Invoice" ? "Customer" : "Supplier" }, { label: "Due date" }, { label: "Status" }, { label: "Currency" }, money("Amount"), money("Open balance")], rows };
}

function balanceSummary(S: ErpData, type: "Invoice" | "Bill", asof: string): ReportResult {
  const by = new Map<string, { party: string; currency: string; open: number; count: number }>();
  for (const d of openDocs(S, type, asof)) {
    const key = `${d.party}|${d.currency}`;
    const row = by.get(key) ?? { party: partyName(S, d.party), currency: d.currency, open: 0, count: 0 };
    row.open += outstanding(S, d, asof);
    row.count++;
    by.set(key, row);
  }
  const rows: ReportRow[] = [...by.values()].sort((a, b) => a.party.localeCompare(b.party)).map((r) => ({ cells: [r.party, r.currency, r.count, r.open] }));
  return { cols: [{ label: type === "Invoice" ? "Customer" : "Supplier" }, { label: "Currency" }, { label: type === "Invoice" ? "Open invoices" : "Open bills" }, money("Balance")], rows };
}

function balanceDetail(S: ErpData, type: "Invoice" | "Bill", asof: string): ReportResult {
  const groups = new Map<string, Doc[]>();
  for (const d of openDocs(S, type, asof)) groups.set(`${partyName(S, d.party)}|${d.currency}`, [...(groups.get(`${partyName(S, d.party)}|${d.currency}`) ?? []), d]);
  const rows: ReportRow[] = [];
  for (const [key, docs] of [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const [party, currency] = key.split("|");
    rows.push({ kind: "section", cells: [`${party} · ${currency}`, "", "", null, null] });
    let bal = 0;
    for (const d of docs.sort((a, b) => a.date.localeCompare(b.date))) {
      const open = outstanding(S, d, asof);
      bal += open;
      rows.push({ indent: true, doc: d.id, cells: [d.date, d.number, d.data.due ?? d.date, d.amount, open, bal] });
    }
    rows.push({ kind: "subtotal", cells: [`Total ${party}`, "", "", docs.reduce((s, d) => s + d.amount, 0), bal, bal] });
  }
  return { cols: [{ label: "Date" }, { label: "No." }, { label: "Due date" }, money("Amount"), money("Open balance"), money("Balance")], rows };
}

function invoiceList(S: ErpData, { from, to }: { from: string; to: string }): ReportResult {
  const rows: ReportRow[] = S.documents
    .filter((d) => d.type === "Invoice" && LIVE.includes(d.status) && d.date >= from && d.date <= to)
    .sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number))
    .map((d) => {
      const open = d.status === "Reversed" ? 0 : outstanding(S, d, to);
      const status = d.status === "Reversed" ? "Reversed" : open === 0 ? "Paid" : (d.data.due ?? d.date) < to ? "Overdue" : open < d.amount ? "Partially paid" : "Open";
      return { doc: d.id, cells: [d.date, d.number, partyName(S, d.party), d.data.due ?? d.date, d.data.terms ?? "", status, d.currency, d.amount, open] };
    });
  return { cols: [{ label: "Date" }, { label: "No." }, { label: "Customer" }, { label: "Due date" }, { label: "Terms" }, { label: "Status" }, { label: "Currency" }, money("Amount"), money("Open balance")], rows };
}

function billPayments(S: ErpData, { from, to }: { from: string; to: string }): ReportResult {
  const doc = docOf(S);
  const rows: ReportRow[] = S.documents
    .filter((d) => d.type === "Payment" && LIVE.includes(d.status) && d.date >= from && d.date <= to)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((d) => ({ doc: d.id, cells: [d.date, d.number, partyName(S, d.party), d.data.bank ? S.accounts.find((a) => a.id === d.data.bank)?.name ?? d.data.bank : "", doc(d.data.related ?? "")?.number ?? "", d.status, d.currency, d.amount] }));
  return { cols: [{ label: "Date" }, { label: "No." }, { label: "Supplier" }, { label: "Paid from" }, { label: "Bill" }, { label: "Status" }, { label: "Currency" }, money("Amount")], rows };
}

// ── Sales and expenses by party / product ────────────────────────────────────────────────────
/** PKR on accounts of `type` in the range, attributed to each transaction's customer or supplier. */
function byParty(S: ErpData, type: "Revenue" | "Expense", from: string, to: string, none: string): ReportResult {
  const doc = docOf(S);
  const accounts = new Set(S.accounts.filter((a) => a.type === type).map((a) => a.id));
  const by = new Map<string, number>();
  for (const l of S.ledger) {
    if (!accounts.has(l.account) || l.date < from || l.date > to) continue;
    const d = doc(l.document);
    const key = d?.party ? partyName(S, d.party) : none;
    by.set(key, (by.get(key) ?? 0) + (type === "Revenue" ? l.credit - l.debit : l.debit - l.credit));
  }
  const rows: ReportRow[] = [...by.entries()].filter(([, v]) => v).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ cells: [k, v] }));
  rows.push({ kind: "total", cells: ["Total", sumCells(rows, 1)] });
  return { cols: [{ label: type === "Revenue" ? "Customer" : "Supplier" }, money("Total (PKR)")], rows };
}

function salesByProduct(S: ErpData, { from, to }: { from: string; to: string }): ReportResult {
  const items = new Map(S.items.map((i) => [i.id, i.name]));
  const by = new Map<string, { qty: number; amount: number }>();
  for (const d of S.documents) {
    if (!["Invoice", "Sales receipt"].includes(d.type) || d.status !== "Posted" || d.date < from || d.date > to) continue;
    const rate = Number(d.data.rate || 1);
    for (const l of d.document_lines ?? []) {
      const key = l.item ? items.get(l.item) ?? "Unknown item" : `(No item) ${l.description}`.slice(0, 60);
      const row = by.get(key) ?? { qty: 0, amount: 0 };
      row.qty += Number(l.quantity) || 0;
      row.amount += Math.round(l.amount * rate);
      by.set(key, row);
    }
  }
  const rows: ReportRow[] = [...by.entries()].sort((a, b) => b[1].amount - a[1].amount).map(([k, r]) => ({ cells: [k, Number(r.qty.toFixed(6)), r.amount, r.qty ? Math.round(r.amount / r.qty) : null] }));
  rows.push({ kind: "total", cells: ["Total", null, sumCells(rows, 2), null] });
  return {
    cols: [{ label: "Product / service" }, { label: "Quantity" }, money("Amount (PKR)"), money("Average price")],
    rows,
    note: "Posted invoices and sales receipts with product lines. Credit notes and single-amount documents are not included.",
  };
}

function purchaseList(S: ErpData, { from, to }: { from: string; to: string }): ReportResult {
  const types = ["Expense", "Bill", "Cheque", "Credit card credit", "Supplier credit"];
  const rows: ReportRow[] = S.documents
    .filter((d) => types.includes(d.type) && LIVE.includes(d.status) && d.date >= from && d.date <= to)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((d) => {
      const accounts = [...new Set((d.document_lines?.length ? d.document_lines.map((l) => l.account) : [d.data.account ?? ""]).filter(Boolean))];
      const sign = ["Credit card credit", "Supplier credit"].includes(d.type) ? -1 : 1;
      return { doc: d.id, cells: [d.date, labelType(d.type), d.number, partyName(S, d.party), accounts.map((a) => S.accounts.find((x) => x.id === a)?.name ?? a).join(", "), d.currency, sign * d.amount, sign * d.base] };
    });
  rows.push({ kind: "total", cells: ["Total", "", "", "", "", "PKR", null, sumCells(rows, 7)] });
  return { cols: [{ label: "Date" }, { label: "Type" }, { label: "No." }, { label: "Supplier" }, { label: "Account" }, { label: "Currency" }, money("Amount"), money("Amount (PKR)")], rows };
}

function contactList(S: ErpData, type: "Customer" | "Supplier", asof: string): ReportResult {
  const docType = type === "Customer" ? "Invoice" : "Bill";
  const rows: ReportRow[] = S.parties
    .filter((p) => p.type === type)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((p) => {
      const open = new Map<string, number>();
      for (const d of openDocs(S, docType, asof).filter((x) => x.party === p.id)) open.set(d.currency, (open.get(d.currency) ?? 0) + outstanding(S, d, asof));
      return { cells: [p.name, p.email ?? "", p.active ? "Active" : "Inactive", [...open.entries()].map(([c, v]) => `${c} ${(v / 100).toFixed(2)}`).join(" · ") || "—"] };
    });
  return { cols: [{ label: type }, { label: "Email" }, { label: "Status" }, { label: "Open balance" }], rows };
}

// ── For my accountant ────────────────────────────────────────────────────────────────────────
function journal(S: ErpData, { from, to }: { from: string; to: string }): ReportResult {
  const byDoc = new Map<string, typeof S.ledger>();
  for (const l of S.ledger) if (l.date >= from && l.date <= to) byDoc.set(l.document, [...(byDoc.get(l.document) ?? []), l]);
  const doc = docOf(S);
  const rows: ReportRow[] = [];
  const entries = [...byDoc.entries()].sort(([, a], [, b]) => a[0].date.localeCompare(b[0].date));
  for (const [id, ls] of entries) {
    const d = doc(id);
    rows.push({ kind: "section", doc: id, cells: [ls[0].date, d ? `${labelType(d.type)} ${d.number}` : id, name(S, d), "", null, null] });
    for (const l of ls) rows.push({ indent: true, account: l.account, cells: ["", "", "", `${l.account} · ${S.accounts.find((a) => a.id === l.account)?.name ?? ""}`, l.debit || null, l.credit || null] });
  }
  const dr = [...byDoc.values()].flat().reduce((s, l) => s + l.debit, 0);
  const cr = [...byDoc.values()].flat().reduce((s, l) => s + l.credit, 0);
  rows.push({ kind: "total", cells: ["Total", "", "", "", dr, cr] });
  return { cols: [{ label: "Date" }, { label: "Transaction" }, { label: "Name" }, { label: "Account" }, money("Debit"), money("Credit")], rows };
}

function transactionList(S: ErpData, dates: (d: Doc) => string, from: string, to: string): ReportResult {
  const rows: ReportRow[] = S.documents
    .filter((d) => d.status !== "Deleted" && dates(d) >= from && dates(d) <= to)
    .sort((a, b) => dates(a).localeCompare(dates(b)) || a.number.localeCompare(b.number))
    .map((d) => ({ doc: d.id, cells: [d.date, labelType(d.type), d.number, name(S, d), (d.data.description ?? "").slice(0, 80), d.status, d.currency, d.amount] }));
  return { cols: [{ label: "Date" }, { label: "Type" }, { label: "No." }, { label: "Name" }, { label: "Description" }, { label: "Status" }, { label: "Currency" }, money("Amount")], rows };
}

function accountList(S: ErpData, { to }: { to: string }): ReportResult {
  return {
    cols: [{ label: "Code" }, { label: "Account" }, { label: "Type" }, { label: "Currency" }, { label: "Status" }, money("Balance (PKR)")],
    rows: S.accounts.map((a) => ({ account: a.id, cells: [a.id, a.name, a.credit_card ? "Credit card" : a.type, a.currency ?? "PKR", a.active ? "Active" : "Inactive", natural(a, ledgerSum(S, a.id, to))] })),
  };
}

// ── Catalog entries ──────────────────────────────────────────────────────────────────────────
export const MORE_REPORTS: ReportDef[] = [
  { slug: "profit-and-loss-by-month", name: "Profit and Loss by Month", section: "Business overview", description: "Income and expenses month by month, with a total.", mode: "range", keywords: "p&l monthly trend", run: pnlByMonth },
  { slug: "profit-and-loss-comparison", name: "Profit and Loss Comparison", section: "Business overview", description: "This period against the period of the same length just before it.", mode: "range", keywords: "p&l compare previous period", run: pnlComparison },
  { slug: "profit-and-loss-detail", name: "Profit and Loss Detail", section: "Business overview", description: "Every income and expense transaction, by account.", mode: "range", keywords: "p&l transactions detail", run: (S, { from, to }) => ({ cols: detailCols, rows: accountDetail(S, ["Revenue", "Expense"], from, to, false) }) },
  { slug: "balance-sheet-comparison", name: "Balance Sheet Comparison", section: "Business overview", description: "Balances on a date against the same date a year earlier.", mode: "asof", keywords: "assets liabilities compare previous year", run: balanceSheetComparison },
  { slug: "balance-sheet-detail", name: "Balance Sheet Detail", section: "Business overview", description: "Opening balance, transactions and closing balance of every asset, liability and equity account.", mode: "range", keywords: "assets liabilities transactions", run: (S, { from, to }) => ({ cols: detailCols, rows: accountDetail(S, ["Bank", "Asset", "Liability", "Equity"], from, to, true) }) },
  { slug: "statement-of-cash-flows", name: "Statement of Cash Flows", section: "Business overview", description: "How profit turned into cash: operating, investing and financing activities.", mode: "range", keywords: "cash flow statement indirect", run: cashFlows },

  { slug: "ar-ageing-summary", name: "Accounts receivable ageing summary", section: "Who owes you", description: "What each customer owes, by how long it is overdue.", mode: "asof", keywords: "aging receivables customer", run: (S, { to }) => ageingSummary(S, "Invoice", to) },
  { slug: "open-invoices", name: "Open Invoices", section: "Who owes you", description: "Unpaid and partly paid invoices, oldest due first.", mode: "asof", keywords: "unpaid invoices outstanding", run: (S, { to }) => openList(S, "Invoice", to) },
  { slug: "customer-balance-summary", name: "Customer Balance Summary", section: "Who owes you", description: "Each customer's open balance.", mode: "asof", keywords: "receivables customers owe", run: (S, { to }) => balanceSummary(S, "Invoice", to) },
  { slug: "customer-balance-detail", name: "Customer Balance Detail", section: "Who owes you", description: "Each customer's open invoices with a running balance.", mode: "asof", keywords: "receivables customers detail", run: (S, { to }) => balanceDetail(S, "Invoice", to) },
  { slug: "invoice-list", name: "Invoice List", section: "Who owes you", description: "All invoices in a period with their status and open balance.", mode: "range", keywords: "invoices list sales", run: invoiceList },

  { slug: "sales-by-customer-summary", name: "Sales by Customer Summary", section: "Sales and customers", description: "Income per customer for a period (net of credit notes and refunds).", mode: "range", keywords: "income by customer revenue", run: (S, { from, to }) => byParty(S, "Revenue", from, to, "No customer") },
  { slug: "sales-by-product-summary", name: "Sales by Product/Service Summary", section: "Sales and customers", description: "Quantity and amount sold per product or service.", mode: "range", keywords: "items products services sold", run: salesByProduct },
  { slug: "customer-contact-list", name: "Customer Contact List", section: "Sales and customers", description: "Customers with email, status and open balance.", mode: "asof", keywords: "customers contacts emails", run: (S, { to }) => contactList(S, "Customer", to) },
  { slug: "product-service-list", name: "Product/Service List", section: "Sales and customers", description: "Products and services with prices and accounts.", mode: "asof", keywords: "items catalog prices sku", run: (S) => ({ cols: [{ label: "Name" }, { label: "SKU" }, { label: "Type" }, money("Sales price (PKR)"), money("Purchase cost (PKR)"), { label: "Income account" }, { label: "Expense account" }, { label: "Status" }], rows: S.items.map((i) => ({ cells: [i.name, i.sku ?? "", i.type, i.sales_price, i.purchase_cost, i.income_account ?? "", i.expense_account ?? "", i.active ? "Active" : "Inactive"] })) }) },

  { slug: "ap-ageing-summary", name: "Accounts payable ageing summary", section: "What you owe", description: "What you owe each supplier, by how long it is overdue.", mode: "asof", keywords: "aging payables supplier", run: (S, { to }) => ageingSummary(S, "Bill", to) },
  { slug: "unpaid-bills", name: "Unpaid Bills", section: "What you owe", description: "Unpaid and partly paid bills, oldest due first.", mode: "asof", keywords: "open bills outstanding payables", run: (S, { to }) => openList(S, "Bill", to) },
  { slug: "supplier-balance-summary", name: "Supplier Balance Summary", section: "What you owe", description: "What you owe each supplier.", mode: "asof", keywords: "payables suppliers owe", run: (S, { to }) => balanceSummary(S, "Bill", to) },
  { slug: "supplier-balance-detail", name: "Supplier Balance Detail", section: "What you owe", description: "Each supplier's open bills with a running balance.", mode: "asof", keywords: "payables suppliers detail", run: (S, { to }) => balanceDetail(S, "Bill", to) },
  { slug: "bill-payment-list", name: "Bill Payment List", section: "What you owe", description: "Bill payments in a period and the bills they paid.", mode: "range", keywords: "payments made suppliers", run: billPayments },

  { slug: "expenses-by-supplier-summary", name: "Expenses by Supplier Summary", section: "Expenses and suppliers", description: "Expenses per supplier for a period.", mode: "range", keywords: "spend by supplier vendor", run: (S, { from, to }) => byParty(S, "Expense", from, to, "No supplier") },
  { slug: "purchase-list", name: "Purchase List", section: "Expenses and suppliers", description: "Expenses, bills, cheques and credits in a period.", mode: "range", keywords: "purchases expenses bills list", run: purchaseList },
  { slug: "supplier-contact-list", name: "Supplier Contact List", section: "Expenses and suppliers", description: "Suppliers with email, status and open balance.", mode: "asof", keywords: "suppliers vendors contacts emails", run: (S, { to }) => contactList(S, "Supplier", to) },

  { slug: "journal", name: "Journal", section: "For my accountant", description: "Every posted transaction with its debits and credits.", mode: "range", keywords: "postings debits credits entries", run: journal },
  { slug: "transaction-list-by-date", name: "Transaction List by Date", section: "For my accountant", description: "All transactions in a period, by date.", mode: "range", keywords: "transactions list", run: (S, { from, to }) => transactionList(S, (d) => d.date, from, to) },
  { slug: "recent-transactions", name: "Recent Transactions", section: "For my accountant", description: "Transactions entered (created) in a period, whatever their date.", mode: "range", keywords: "recently entered created", run: (S, { from, to }) => transactionList(S, (d) => d.created.slice(0, 10), from, to) },
  { slug: "account-list", name: "Account List", section: "For my accountant", description: "The chart of accounts with types and balances.", mode: "asof", keywords: "chart of accounts list", run: accountList },
];
