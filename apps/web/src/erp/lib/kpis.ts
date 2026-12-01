import { ledgerSum, outstanding } from "./format";
import type { ErpData } from "./types";

/**
 * KPIs (Reports › KPIs, Phase 6.4). Pure functions of the loaded books, in PKR minor units, so
 * they agree with the reports. Each KPI has its value for the period, the previous period of the
 * same length, a 12-month trend and a plain-language definition.
 */
export type KpiFormat = "money" | "percent" | "ratio" | "days" | "months";
export type Kpi = {
  id: string;
  label: string;
  format: KpiFormat;
  value: number | null;
  previous: number | null;
  /** Higher is better (green when it rises) — false for costs, days owed by customers, burn. */
  higherIsBetter: boolean;
  definition: string;
  path: string;
  trend: { month: string; value: number | null }[];
};

type Books = Pick<ErpData, "accounts" | "ledger" | "documents" | "allocations">;
type Span = { from: string; to: string };

const pad = (n: number) => String(n).padStart(2, "0");
/** Fixed short month names (locale data varies, e.g. "Sep" vs "Sept"). */
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const iso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
};
export const daysIn = ({ from, to }: Span) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000) + 1;
export const previousSpan = (s: Span): Span => ({ from: addDays(s.from, -daysIn(s)), to: addDays(s.from, -1) });
/** The 12 calendar months ending with the month of `to` (the last one cut at `to`). */
export function lastTwelveMonths(to: string): (Span & { label: string })[] {
  const [y, m] = to.split("-").map(Number);
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 12 + i, 1));
    const end = iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)));
    return { from: iso(d), to: end > to ? to : end, label: `${MONTHS[d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(2)}` };
  });
}

/** No "-0" when a sign flip meets zero. */
const z = (n: number) => n || 0;
const sumType = (S: Books, types: string[], s: Span) => S.accounts.filter((a) => types.includes(a.type)).reduce((t, a) => t + ledgerSum(S, a.id, s.to, s.from), 0);
const balanceOf = (S: Books, types: string[], asof: string, sign: 1 | -1) => z(sign * S.accounts.filter((a) => types.includes(a.type)).reduce((t, a) => t + ledgerSum(S, a.id, asof), 0));

export const revenue = (S: Books, s: Span) => z(-sumType(S, ["Revenue"], s));
export const expenses = (S: Books, s: Span) => sumType(S, ["Expense"], s);
export const cashAt = (S: Books, asof: string) => balanceOf(S, ["Bank"], asof, 1);
/** Cash from operations, indirect method: profit adjusted for changes in non-bank assets and liabilities. */
export const operatingCash = (S: Books, s: Span) => z(-sumType(S, ["Revenue", "Expense", "Asset", "Liability"], s));
const receivables = (S: Books, asof: string) =>
  S.documents.filter((d) => d.type === "Invoice" && ["Posted", "Reversed"].includes(d.status) && d.date <= asof).reduce((t, d) => t + outstanding(S, d, asof), 0);
const overdueReceivables = (S: Books, asof: string) =>
  S.documents.filter((d) => d.type === "Invoice" && ["Posted", "Reversed"].includes(d.status) && d.date <= asof && (d.data.due ?? d.date) < asof).reduce((t, d) => t + outstanding(S, d, asof), 0);
const ratio = (a: number, b: number) => (b ? a / b : null);

/** Average monthly fall in cash over the 3 months ending `to` (null when cash grew). */
export function monthlyBurn(S: Books, to: string) {
  const start = addDays(to, -90);
  const change = cashAt(S, to) - cashAt(S, start);
  return change < 0 ? Math.round(-change / 3) : null;
}

function measures(S: Books, s: Span) {
  const rev = revenue(S, s);
  const exp = expenses(S, s);
  const days = daysIn(s);
  const ar = ledgerSum(S, "1100", s.to); // receivables control account
  const ap = z(-ledgerSum(S, "2000", s.to));
  const burn = monthlyBurn(S, s.to);
  const cash = cashAt(S, s.to);
  const openAr = receivables(S, s.to);
  return {
    revenue: rev,
    expenses: exp,
    net_profit: rev - exp,
    net_margin: ratio(rev - exp, rev),
    cash,
    operating_cash: operatingCash(S, s),
    burn,
    runway: burn ? cash / burn : null,
    current_ratio: ratio(balanceOf(S, ["Bank", "Asset"], s.to, 1), balanceOf(S, ["Liability"], s.to, -1)),
    debtor_days: rev > 0 ? (ar / rev) * days : null,
    creditor_days: exp > 0 ? (ap / exp) * days : null,
    overdue_share: openAr ? overdueReceivables(S, s.to) / openAr : null,
  };
}

const DEFS: Omit<Kpi, "value" | "previous" | "trend">[] = [
  { id: "revenue", label: "Revenue", format: "money", higherIsBetter: true, definition: "Income posted in the period.", path: "/app/reports/profit-and-loss" },
  { id: "expenses", label: "Expenses", format: "money", higherIsBetter: false, definition: "Expenses posted in the period.", path: "/app/reports/profit-and-loss" },
  { id: "net_profit", label: "Net profit", format: "money", higherIsBetter: true, definition: "Revenue minus expenses.", path: "/app/reports/profit-and-loss" },
  { id: "net_margin", label: "Net profit margin", format: "percent", higherIsBetter: true, definition: "Net profit as a share of revenue.", path: "/app/reports/profit-and-loss-comparison" },
  { id: "cash", label: "Cash in bank", format: "money", higherIsBetter: true, definition: "Balance of all bank accounts at the end of the period (in PKR).", path: "/app/reports/cash-movement" },
  { id: "operating_cash", label: "Operating cash flow", format: "money", higherIsBetter: true, definition: "Cash generated by day-to-day business: profit adjusted for changes in receivables, payables and other balances.", path: "/app/reports/statement-of-cash-flows" },
  { id: "burn", label: "Monthly burn", format: "money", higherIsBetter: false, definition: "Average monthly fall in cash over the last 3 months. Empty when cash is growing.", path: "/app/reports/cash-movement" },
  { id: "runway", label: "Cash runway", format: "months", higherIsBetter: true, definition: "Months the current cash lasts at the current burn.", path: "/app/reports/cash-movement" },
  { id: "current_ratio", label: "Current ratio", format: "ratio", higherIsBetter: true, definition: "Cash and other assets divided by liabilities. Above 1 means you can cover what you owe.", path: "/app/reports/balance-sheet" },
  { id: "debtor_days", label: "Debtor days", format: "days", higherIsBetter: false, definition: "How many days of sales customers still owe (receivables ÷ revenue × days in the period).", path: "/app/reports/ar-ageing-summary" },
  { id: "creditor_days", label: "Creditor days", format: "days", higherIsBetter: true, definition: "How many days of expenses you still owe suppliers (payables ÷ expenses × days).", path: "/app/reports/ap-ageing-summary" },
  { id: "overdue_share", label: "Overdue receivables", format: "percent", higherIsBetter: false, definition: "Share of unpaid invoice balances that is past due.", path: "/app/reports/open-invoices" },
];

export function computeKpis(S: Books, span: Span): Kpi[] {
  const now = measures(S, span);
  const before = measures(S, previousSpan(span));
  const months = lastTwelveMonths(span.to).map((m) => ({ label: m.label, v: measures(S, m) }));
  return DEFS.map((d) => {
    const key = d.id as keyof typeof now;
    return { ...d, value: now[key], previous: before[key], trend: months.map((m) => ({ month: m.label, value: m.v[key] })) };
  });
}

/** "+12.5%", "−3 days", … ; null when either side is missing. */
export function change(k: Pick<Kpi, "value" | "previous" | "format">) {
  if (k.value === null || k.previous === null) return null;
  if (k.format === "money") return k.previous ? (k.value - k.previous) / Math.abs(k.previous) : null;
  return k.value - k.previous;
}
