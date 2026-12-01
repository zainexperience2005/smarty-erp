import "server-only";
import { getPool, runInCompany } from "./db";
import type { Company } from "./companies";

export type CompanyFigures = {
  id: string;
  name: string;
  revenue: number;
  expenses: number;
  profit: number;
  cash: number;
  receivables: number;
  payables: number;
  documents: number;
  months: { month: string; revenue: number; expenses: number }[];
  error?: string;
};

/** Start of the current financial year (July–June) as YYYY-MM-DD. */
export function fyStart(today = new Date()) {
  const y = today.getUTCMonth() >= 6 ? today.getUTCFullYear() : today.getUTCFullYear() - 1;
  return `${y}-07-01`;
}

function lastMonths(n: number, today = new Date()) {
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - i, 1));
    out.push(d.toISOString().slice(0, 7));
  }
  return out;
}

/** Headline figures (home currency, minor units) for one company, read from its posted ledger. */
async function figures(c: Company): Promise<CompanyFigures> {
  return runInCompany({ schema: c.schema, companyId: c.id, companyName: c.name }, async () => {
    const pool = getPool();
    const from = fyStart();
    const months = lastMonths(6);
    const totals = (
      await pool.query<{ revenue: number; expenses: number; cash: number; receivables: number; payables: number }>(
        `SELECT
          COALESCE(SUM(CASE WHEN a.type='Revenue' AND l.date >= $1 THEN l.credit - l.debit END),0) AS revenue,
          COALESCE(SUM(CASE WHEN a.type='Expense' AND l.date >= $1 THEN l.debit - l.credit END),0) AS expenses,
          COALESCE(SUM(CASE WHEN a.type='Bank' THEN l.debit - l.credit END),0) AS cash,
          COALESCE(SUM(CASE WHEN a.id='1100' THEN l.debit - l.credit END),0) AS receivables,
          COALESCE(SUM(CASE WHEN a.id='2000' THEN l.credit - l.debit END),0) AS payables
         FROM ledger l JOIN accounts a ON a.id = l.account`,
        [from],
      )
    ).rows[0];
    const monthly = (
      await pool.query<{ month: string; revenue: number; expenses: number }>(
        `SELECT substr(l.date,1,7) AS month,
          COALESCE(SUM(CASE WHEN a.type='Revenue' THEN l.credit - l.debit END),0) AS revenue,
          COALESCE(SUM(CASE WHEN a.type='Expense' THEN l.debit - l.credit END),0) AS expenses
         FROM ledger l JOIN accounts a ON a.id = l.account
         WHERE l.date >= $1 GROUP BY 1`,
        [months[0] + "-01"],
      )
    ).rows;
    const docs = (await pool.query<{ n: number }>("SELECT count(*)::int AS n FROM documents")).rows[0]?.n ?? 0;
    const byMonth = new Map(monthly.map((m) => [m.month, m]));
    return {
      id: c.id,
      name: c.name,
      revenue: Number(totals.revenue),
      expenses: Number(totals.expenses),
      profit: Number(totals.revenue) - Number(totals.expenses),
      cash: Number(totals.cash),
      receivables: Number(totals.receivables),
      payables: Number(totals.payables),
      documents: docs,
      months: months.map((m) => ({ month: m, revenue: Number(byMonth.get(m)?.revenue ?? 0), expenses: Number(byMonth.get(m)?.expenses ?? 0) })),
    };
  });
}

export async function companiesOverview(list: Company[]): Promise<{ from: string; companies: CompanyFigures[] }> {
  const companies = await Promise.all(
    list.map((c) =>
      figures(c).catch((e) => ({
        id: c.id,
        name: c.name,
        revenue: 0,
        expenses: 0,
        profit: 0,
        cash: 0,
        receivables: 0,
        payables: 0,
        documents: 0,
        months: [],
        error: String((e as Error)?.message ?? e).slice(0, 160),
      })),
    ),
  );
  return { from: fyStart(), companies };
}
