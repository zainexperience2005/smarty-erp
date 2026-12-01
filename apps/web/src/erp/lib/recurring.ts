/**
 * Recurring transactions (Accounting › Recurring transactions). Pure helpers shared by the engine
 * and the screens. A template stores the create-body of a transaction; the scheduler (Inngest daily
 * function in src/server/inngest.ts, or "Run now") creates a copy on each due date.
 *
 * - Scheduled: created automatically on the due date (posted when approvals are off, drafts otherwise).
 * - Reminder: listed as due; someone presses "Create now".
 * - Unscheduled: no dates; used on demand.
 */
export type RecurringMode = "scheduled" | "reminder" | "unscheduled";
export type RecurringInterval = "daily" | "weekly" | "monthly" | "yearly";

export type RecurringTemplate = {
  id: string;
  name: string;
  type: string;
  mode: RecurringMode;
  interval: RecurringInterval;
  every: number;
  start_date: string | null;
  next_date: string | null;
  end_date: string | null;
  active: boolean;
  template: Record<string, unknown>;
  creator: string;
  created: string;
  last_date: string | null;
  last_document: string | null;
  last_error: string | null;
  runs: number;
};

/**
 * Types that can be made recurring: complete on their own (no previous step required).
 * Invoices are excluded because the sales cycle requires a delivery or delayed charge for each one.
 */
export const RECURRING_TYPES = ["Expense", "Bill", "Journal", "Transfer", "Cheque", "Credit card credit", "Pay down credit card", "Bank deposit", "Sales receipt"];

export const RECURRING_MODES: [RecurringMode, string][] = [["scheduled", "Scheduled"], ["reminder", "Reminder"], ["unscheduled", "Unscheduled"]];
export const RECURRING_INTERVALS: [RecurringInterval, string][] = [["daily", "Daily"], ["weekly", "Weekly"], ["monthly", "Monthly"], ["yearly", "Yearly"]];

/** Most copies one template may catch up in a single run (e.g. after the scheduler was down). */
export const MAX_CATCH_UP = 24;

const pad = (n: number) => String(n).padStart(2, "0");
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m is 1-based

/**
 * The n-th occurrence after `start` (n = 1 is the first after the start). Months and years keep the
 * start's day, clamped to the month's last day (31 Jan → 28/29 Feb → 31 Mar).
 */
export function occurrence(start: string, interval: RecurringInterval, every: number, n: number): string {
  const [y, m, d] = start.split("-").map(Number);
  if (interval === "daily" || interval === "weekly") {
    const t = new Date(Date.UTC(y, m - 1, d + n * every * (interval === "weekly" ? 7 : 1)));
    return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
  }
  const months = (m - 1) + n * every * (interval === "yearly" ? 12 : 1);
  const year = y + Math.floor(months / 12);
  const month = (months % 12) + 1;
  return `${year}-${pad(month)}-${pad(Math.min(d, daysIn(year, month)))}`;
}

/** First occurrence strictly after `date`, counting from `start`. */
export function nextAfter(start: string, interval: RecurringInterval, every: number, date: string): string {
  let n = 1;
  let next = occurrence(start, interval, every, n);
  while (next <= date) next = occurrence(start, interval, every, ++n);
  return next;
}

export function describeSchedule(t: Pick<RecurringTemplate, "mode" | "interval" | "every">) {
  if (t.mode === "unscheduled") return "Unscheduled";
  const unit = { daily: "day", weekly: "week", monthly: "month", yearly: "year" }[t.interval];
  return t.every === 1 ? `Every ${unit}` : `Every ${t.every} ${unit}s`;
}

/** Today in Pakistan (the company's home time zone), YYYY-MM-DD. */
export const pkToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });
