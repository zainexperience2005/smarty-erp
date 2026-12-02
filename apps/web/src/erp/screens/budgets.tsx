"use client";

import { Fragment, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { accountName, fmt } from "../lib/format";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { ErpData } from "../lib/types";
import { useUI } from "../ui/feedback";
import { FilterBar, FilterSelect, PageHeader, printPage } from "../kit";
import { InfoNote } from "../kit/fields";
import { BudgetForm } from "../dialogs/lists";
import { ScreenFrame, WithData } from "./screen";
import { exportCsv } from "./txn-list";

/** /app/budgets — Reports › Financial planning › Budgets: budget vs actual and open order commitments. */
export function BudgetsScreen() {
  return <WithData resources={["budgets", "ledger", "documents"]}>{(S) => <Budgets S={S} />}</WithData>;
}

function Budgets({ S }: { S: ErpData }) {
  const { dialog } = useUI();
  const months = [...new Set(S.budgets.map((b) => b.month))].sort().reverse();
  const [month, setMonth] = useState("all");
  const rows = useMemo(
    () =>
      S.budgets
        .filter((b) => month === "all" || b.month === month)
        .map((b) => {
          const actual = S.ledger.filter((l) => l.date.startsWith(b.month) && l.account === b.account && (!b.game || l.game === b.game)).reduce((s, l) => s + l.debit - l.credit, 0);
          // Approved purchase orders not yet billed commit part of the budget (released as bills post).
          const commitment = S.documents
            .filter((d) => d.type === "Order" && d.status === "Approved" && d.date.startsWith(b.month) && d.data.account === b.account && (!b.game || d.data.game === b.game))
            .reduce((s, o) => s + Math.max(0, o.base - S.documents.filter((d) => d.type === "Bill" && ["Posted", "Reversed"].includes(d.status) && d.data.related === o.id).reduce((t, d) => t + d.base, 0)), 0);
          return { b, actual, commitment, available: b.amount - actual - commitment };
        }),
    [S, month],
  );
  const totals = rows.reduce((t, r) => ({ budget: t.budget + r.b.amount, actual: t.actual + r.actual, commitment: t.commitment + r.commitment }), { budget: 0, actual: 0, commitment: 0 });
  const available = totals.budget - totals.actual - totals.commitment;
  const usedPct = totals.budget ? (totals.actual / totals.budget) * 100 : 0;
  const byMonth = [...new Set(rows.map((r) => r.b.month))].sort().reverse().map((m) => ({ month: m, rows: rows.filter((r) => r.b.month === m) }));
  return (
    <ScreenFrame wide>
      <PageHeader
        crumbs={[{ label: "Reports", href: "/app/reports" }, { label: "Financial planning" }, { label: "Budgets" }]}
        title="Budgets vs actual"
        description={`Monthly expense budgets against posted actuals and open purchase-order commitments${month === "all" ? "" : ` for ${monthName(month)}`} (PKR).`}
        primary={
          <Button size="lg" onClick={() => dialog("Set a monthly budget", <BudgetForm S={S} />, { size: "sm" })}>
            <Plus aria-hidden /> Set budget
          </Button>
        }
      />
      <section className="grid gap-4 md:grid-cols-3" aria-label="Summary" data-print-grid>
        <SummaryCard label="Spent vs budget">
          <p className="text-xl font-semibold tracking-tight tabular-nums">
            {compact(totals.actual)} <span className="text-sm font-normal text-muted-foreground">/ {compact(totals.budget)}</span>
          </p>
          <p className={cn("text-xs font-semibold tabular-nums", totals.actual > totals.budget ? "text-destructive" : "text-success")}>
            {totals.budget ? `${usedPct.toFixed(1)}% used` : "No budget set"}
            {totals.actual > totals.budget && ` · over by ${compact(totals.actual - totals.budget)}`}
          </p>
        </SummaryCard>
        <SummaryCard label="Committed (open purchase orders)">
          <p className="text-xl font-semibold tracking-tight tabular-nums">{compact(totals.commitment)}</p>
          <p className="text-xs text-muted-foreground">Released as the related bills post</p>
        </SummaryCard>
        <SummaryCard label="Available to spend">
          <p className={cn("text-xl font-semibold tracking-tight tabular-nums", available < 0 ? "text-destructive" : "text-success")}>
            {available < 0 ? "−" : "+"}
            {compact(Math.abs(available))}
          </p>
          <p className="text-xs text-muted-foreground tabular-nums">
            Budget {compact(totals.budget)} − actual − committed
          </p>
        </SummaryCard>
      </section>
      <InfoNote>Budgets warn on overspend. Setting a budget records the owner&apos;s approval reason in the audit log. Commitments are released as related bills post.</InfoNote>
      <FilterBar
        onExport={() =>
          exportCsv(
            "smarty-budgets.csv",
            ["Month", "Account", "Game / project", "Budget", "Actual", "Commitment", "Available"],
            rows.map((r) => [r.b.month, accountName(S, r.b.account), r.b.game || "All", (r.b.amount / 100).toFixed(2), (r.actual / 100).toFixed(2), (r.commitment / 100).toFixed(2), (r.available / 100).toFixed(2)]),
          )
        }
        onPrint={printPage}
      >
        <FilterSelect label="Month" value={month} onChange={setMonth} options={[{ value: "all", label: "All months" }, ...months.map((m) => ({ value: m, label: monthName(m) }))]} />
      </FilterBar>
      <div className="overflow-hidden rounded-xl border bg-card shadow-card">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 hover:bg-muted/50">
              <TableHead className="h-10 text-xs font-semibold text-muted-foreground">Account</TableHead>
              <TableHead className="h-10 text-xs font-semibold text-muted-foreground">Game / project</TableHead>
              <TableHead className="h-10 text-right text-xs font-semibold text-muted-foreground">Actual</TableHead>
              <TableHead className="h-10 text-right text-xs font-semibold text-muted-foreground">Budget</TableHead>
              <TableHead className="h-10 text-right text-xs font-semibold text-muted-foreground">Committed</TableHead>
              <TableHead className="h-10 text-right text-xs font-semibold text-muted-foreground">Available</TableHead>
              <TableHead className="h-10 text-right text-xs font-semibold text-muted-foreground">Used</TableHead>
              <TableHead className="h-10 w-40 text-xs font-semibold text-muted-foreground" data-print="hide">Utilisation</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {byMonth.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={8} className="py-10 text-center text-sm text-muted-foreground">
                  No budgets yet. Set one to compare spending with your plan.
                </TableCell>
              </TableRow>
            ) : (
              byMonth.map((g) => (
                <Fragment key={g.month}>
                  <TableRow className="bg-muted/30 hover:bg-muted/30">
                    <TableCell colSpan={8} className="py-2 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                      {monthName(g.month)}
                    </TableCell>
                  </TableRow>
                  {g.rows.map((r, i) => {
                    const used = r.b.amount ? (r.actual / r.b.amount) * 100 : 0;
                    return (
                      <TableRow key={`${g.month}-${i}`}>
                        <TableCell className="py-2.5 font-medium">{accountName(S, r.b.account)}</TableCell>
                        <TableCell className="py-2.5 text-muted-foreground">{r.b.game || "All"}</TableCell>
                        <TableCell className="py-2.5 text-right font-mono text-[13px] tabular-nums">{fmt(r.actual)}</TableCell>
                        <TableCell className="py-2.5 text-right font-mono text-[13px] tabular-nums">{fmt(r.b.amount)}</TableCell>
                        <TableCell className="py-2.5 text-right font-mono text-[13px] tabular-nums text-muted-foreground">{r.commitment ? fmt(r.commitment) : "—"}</TableCell>
                        <TableCell className={cn("py-2.5 text-right font-mono text-[13px] font-medium tabular-nums", r.available < 0 ? "text-destructive" : "text-success")}>
                          {r.available < 0 ? "−" : "+"}
                          {fmt(Math.abs(r.available))}
                          {r.available < 0 && <span className="sr-only"> (over budget)</span>}
                        </TableCell>
                        <TableCell className={cn("py-2.5 text-right font-mono text-[13px] tabular-nums", used > 100 && "text-destructive")}>{r.b.amount ? `${used.toFixed(1)}%` : "—"}</TableCell>
                        <TableCell className="py-2.5" data-print="hide">
                          <UsageBar used={used} committed={r.b.amount ? (r.commitment / r.b.amount) * 100 : 0} />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </Fragment>
              ))
            )}
          </TableBody>
          {byMonth.length > 0 && (
            <TableFooter>
              <TableRow data-total className="bg-muted/50 font-semibold hover:bg-muted/50">
                <TableCell colSpan={2} className="py-3">Total{month === "all" ? ", all months" : ""}</TableCell>
                <TableCell className="py-3 text-right font-mono text-[13px] tabular-nums">{fmt(totals.actual)}</TableCell>
                <TableCell className="py-3 text-right font-mono text-[13px] tabular-nums">{fmt(totals.budget)}</TableCell>
                <TableCell className="py-3 text-right font-mono text-[13px] tabular-nums">{totals.commitment ? fmt(totals.commitment) : "—"}</TableCell>
                <TableCell className={cn("py-3 text-right font-mono text-[13px] tabular-nums", available < 0 ? "text-destructive" : "text-success")}>
                  {available < 0 ? "−" : "+"}
                  {fmt(Math.abs(available))}
                </TableCell>
                <TableCell className="py-3 text-right font-mono text-[13px] tabular-nums">{totals.budget ? `${usedPct.toFixed(1)}%` : "—"}</TableCell>
                <TableCell className={cn("py-3 text-xs", available < 0 ? "text-destructive" : "text-success")} data-print="hide">
                  {available < 0 ? "Over budget" : "On track"}
                </TableCell>
              </TableRow>
            </TableFooter>
          )}
        </Table>
      </div>
    </ScreenFrame>
  );
}

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthName = (ym: string) => `${MONTH_NAMES[Number(ym.slice(5, 7)) - 1] ?? ym} ${ym.slice(0, 4)}`;

/** "PKR 1.25M" for the summary cards; the table shows exact amounts. */
function compact(minor: number) {
  const v = Math.abs(minor / 100);
  const sign = minor < 0 ? "−" : "";
  if (v >= 1_000_000) return `PKR ${sign}${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 10_000) return `PKR ${sign}${Math.round(v / 1000)}k`;
  return `PKR ${sign}${fmt(Math.abs(minor))}`;
}

function SummaryCard({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <article className="flex flex-col gap-1 rounded-xl border bg-card p-4 shadow-card">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      {children}
    </article>
  );
}

/** Spent (teal, amber from 90 %, red over budget) plus committed (light) as a share of the budget. */
function UsageBar({ used, committed }: { used: number; committed: number }) {
  const spent = Math.min(100, Math.max(0, used));
  const held = Math.min(100 - spent, Math.max(0, committed));
  const tone = used > 100 ? "bg-destructive" : used >= 90 ? "bg-warning" : "bg-brand-teal";
  return (
    <div className="flex h-2 w-full overflow-hidden rounded-full bg-muted" role="img" aria-label={`${used.toFixed(0)}% spent${committed ? `, ${committed.toFixed(0)}% committed` : ""}`}>
      <div className={cn("h-full", tone)} style={{ width: `${spent}%` }} />
      {held > 0 && <div className="h-full bg-primary/30" style={{ width: `${held}%` }} />}
    </div>
  );
}
