"use client";

import { useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { accountName, money } from "../lib/format";
import type { ErpData } from "../lib/types";
import { useUI } from "../ui/feedback";
import { FilterBar, FilterSelect, PageHeader, printPage } from "../kit";
import { InfoNote } from "../kit/fields";
import { SimpleTable } from "../kit/simple-table";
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
  return (
    <ScreenFrame>
      <PageHeader
        crumbs={[{ label: "Reports", href: "/app/reports" }, { label: "Financial planning" }, { label: "Budgets" }]}
        title="Budgets"
        description="Monthly budgets against posted actuals and open purchase-order commitments."
        primary={
          <Button size="lg" onClick={() => dialog("Set a monthly budget", <BudgetForm S={S} />, { size: "sm" })}>
            <Plus aria-hidden /> Set budget
          </Button>
        }
      />
      <InfoNote>Budgets warn on overspend. Setting a budget records the owner&apos;s approval reason in the audit log. Commitments are released as related bills post.</InfoNote>
      <FilterBar
        onExport={() =>
          exportCsv(
            "crossy-budgets.csv",
            ["Month", "Account", "Game / project", "Budget", "Actual", "Commitment", "Available"],
            rows.map((r) => [r.b.month, accountName(S, r.b.account), r.b.game || "All", (r.b.amount / 100).toFixed(2), (r.actual / 100).toFixed(2), (r.commitment / 100).toFixed(2), (r.available / 100).toFixed(2)]),
          )
        }
        onPrint={printPage}
      >
        <FilterSelect label="Month" value={month} onChange={setMonth} options={[{ value: "all", label: "All months" }, ...months.map((m) => ({ value: m, label: m }))]} />
      </FilterBar>
      <SimpleTable
        cols={["Month", "Account", "Game / project", { label: "Budget", align: "right" }, { label: "Actual", align: "right" }, { label: "Commitment", align: "right" }, { label: "Available", align: "right" }]}
        rows={rows.map((r) => [
          r.b.month,
          accountName(S, r.b.account),
          r.b.game || "All",
          money(r.b.amount),
          money(r.actual),
          money(r.commitment),
          <strong key="a" className={cn(r.available < 0 ? "text-destructive" : "text-emerald-700 dark:text-emerald-400")}>
            {money(r.available)}
            {r.available < 0 && <span className="sr-only"> (over budget)</span>}
          </strong>,
        ])}
        empty="No budgets yet. Set one to compare spending with your plan."
      />
    </ScreenFrame>
  );
}
