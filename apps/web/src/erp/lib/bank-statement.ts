import type { Statement } from "./types";

export const BANK_STATEMENT_COLUMNS = ["DATE", "description", "Deposit", "Withdrawal", "Running Balance"] as const;

export function formatStatementDate(date: string) {
  const [year, month, day] = date.split("-");
  return `${month}/${day}/${year.slice(-2)}`;
}

export function statementValues({ amount, balance }: Pick<Statement, "amount" | "balance">) {
  return [amount > 0 ? amount / 100 : null, amount < 0 ? amount / 100 : null, balance == null ? null : balance / 100] as const;
}

function csvDescription(description: string) {
  const safe = /^[\s]*[=+@-]|^[\t\r]/.test(description) ? "'" + description : description;
  return /[",\r\n]/.test(safe) ? '"' + safe.replaceAll('"', '""') + '"' : safe;
}

export function bankStatementCsv(rows: Pick<Statement, "date" | "description" | "amount" | "balance">[]) {
  return [
    BANK_STATEMENT_COLUMNS.join(","),
    ...rows.map((row) => [formatStatementDate(row.date), csvDescription(row.description), ...statementValues(row)].join(",")),
  ].join("\r\n") + "\r\n";
}
