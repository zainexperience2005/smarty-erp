import { ledgerSum, outstanding } from "./format";
import { nextAfter, type RecurringTemplate } from "./recurring";
import { editTxnPath } from "./txn";
import type { ErpData } from "./types";

/**
 * Cash flow planner (Reports › Financial planning, Phase 6.5). A pure weekly projection of the PKR
 * bank balance from today: open invoices (money in) and unpaid bills (money out) by due date —
 * overdue ones in week 1 —, scheduled recurring transactions, and planned items the user adds.
 * Foreign-currency documents use their own exchange rate. Minor units throughout.
 */
export type PlanItem = { id: string; date: string; description: string; amount: number; direction: "in" | "out"; repeat: "none" | "weekly" | "monthly"; until: string | null };
export type ForecastSource = "invoices" | "bills" | "recurring" | "planned";
export type ForecastEvent = { date: string; source: ForecastSource; label: string; amount: number; path?: string };
export type ForecastWeek = { start: string; end: string; opening: number; in: number; out: number; closing: number; events: ForecastEvent[] };

type Books = Pick<ErpData, "accounts" | "ledger" | "documents" | "allocations">;

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
export const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
};
const addMonth = (date: string) => {
  const [y, m, d] = date.split("-").map(Number);
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return iso(new Date(Date.UTC(y, m, Math.min(d, last))));
};
const toPkr = (minor: number, rate: unknown) => Math.round(minor * (Number(rate) > 0 ? Number(rate) : 1));

/** Recurring types that move money, and which way. */
const RECURRING_IN = ["Sales receipt", "Bank deposit"];
const RECURRING_OUT = ["Expense", "Bill", "Cheque", "Pay down credit card"];

export function forecastEvents(S: Books, start: string, end: string, recurring: RecurringTemplate[], plans: PlanItem[]): ForecastEvent[] {
  const events: ForecastEvent[] = [];
  for (const d of S.documents) {
    if (!["Invoice", "Bill"].includes(d.type) || d.status !== "Posted") continue;
    const open = outstanding(S, d);
    if (open <= 0) continue;
    const due = d.data.due ?? d.date;
    if (due > end) continue;
    events.push({ date: due < start ? start : due, source: d.type === "Invoice" ? "invoices" : "bills", label: `${d.number}${due < start ? " (overdue)" : ""}`, amount: (d.type === "Invoice" ? 1 : -1) * toPkr(open, d.data.rate), path: editTxnPath(d.type, d.id) });
  }
  for (const t of recurring) {
    if (!t.active || t.mode === "unscheduled" || !t.next_date || !t.start_date) continue;
    const sign = RECURRING_IN.includes(t.type) ? 1 : RECURRING_OUT.includes(t.type) ? -1 : 0;
    if (!sign) continue;
    const body = t.template as { amount?: string; rate?: string };
    const amount = toPkr(Math.round(Number(body.amount ?? 0) * 100), body.rate);
    let date = t.next_date;
    for (let n = 0; date <= end && (!t.end_date || date <= t.end_date) && n < 200; n++) {
      if (date >= start) events.push({ date, source: "recurring", label: t.name, amount: sign * amount, path: "/app/recurring" });
      date = nextAfter(t.start_date, t.interval, t.every, date);
    }
  }
  for (const p of plans) {
    let date = p.date;
    for (let n = 0; date <= end && (!p.until || date <= p.until) && n < 200; n++) {
      if (date >= start) events.push({ date, source: "planned", label: p.description, amount: (p.direction === "in" ? 1 : -1) * p.amount });
      if (p.repeat === "none") break;
      date = p.repeat === "weekly" ? addDays(date, 7) : addMonth(date);
    }
  }
  return events.sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount);
}

/** Weekly buckets from `start` for `weeks` weeks, opening with today's PKR bank balance. */
export function forecast(S: Books, start: string, weeks: number, recurring: RecurringTemplate[], plans: PlanItem[], include: ForecastSource[] = ["invoices", "bills", "recurring", "planned"]): ForecastWeek[] {
  const end = addDays(start, weeks * 7 - 1);
  const events = forecastEvents(S, start, end, recurring, plans).filter((e) => include.includes(e.source));
  let balance = S.accounts.filter((a) => a.type === "Bank").reduce((s, a) => s + ledgerSum(S, a.id, start), 0);
  return Array.from({ length: weeks }, (_, i) => {
    const ws = addDays(start, i * 7);
    const we = addDays(ws, 6);
    const own = events.filter((e) => e.date >= ws && e.date <= we);
    const inflow = own.filter((e) => e.amount > 0).reduce((s, e) => s + e.amount, 0);
    const outflow = -own.filter((e) => e.amount < 0).reduce((s, e) => s + e.amount, 0) || 0; // no "-0"
    const week = { start: ws, end: we, opening: balance, in: inflow, out: outflow, closing: balance + inflow - outflow, events: own };
    balance = week.closing;
    return week;
  });
}

/** First week whose closing balance drops below zero, if any. */
export const firstShortfall = (weeks: ForecastWeek[]) => weeks.find((w) => w.closing < 0);
