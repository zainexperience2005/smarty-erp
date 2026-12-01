"use client";

import { Button } from "@/components/ui/button";
import { PageHeader, FilterBar, printPage } from "../kit";
import { DialogForm, TextInput } from "../kit/fields";
import { money } from "../lib/format";
import { useMutate, useUI } from "../ui/feedback";
import { ScreenFrame, WithData } from "./screen";

export function ProjectsScreen() {
  const { dialog } = useUI();
  const mutate = useMutate();
  const create = () => dialog(
    "New project",
    <DialogForm columns={1} onSubmit={async (form) => {
      await mutate({ action: "createProject", name: form.name }, { success: "Project created" });
    }}>
      <TextInput name="name" label="Project name" maxLength={120} required autoFocus />
    </DialogForm>,
  );

  return <WithData resources={["projects", "ledger"]}>{(data) => {
    const accountTypes = new Map(data.accounts.map(({ id, type }) => [id, type]));
    const totals = new Map(data.projects.map(({ name }) => [name, { revenue: 0, expenses: 0 }]));
    for (const line of data.ledger) {
      const project = totals.get(line.game ?? "");
      if (!project) continue;
      const type = accountTypes.get(line.account);
      if (type === "Revenue") project.revenue += line.credit - line.debit;
      if (type === "Expense") project.expenses += line.debit - line.credit;
    }
    return (
      <ScreenFrame>
        <PageHeader title="Projects" description="Revenue, costs and margin for each project, from the posted ledger (PKR)." primary={<Button size="lg" onClick={create}>New project</Button>} />
        <FilterBar onPrint={printPage} />
        <div className="grid gap-4 lg:grid-cols-2" data-print-grid>
          {[...totals].map(([name, { revenue, expenses }]) => {
            const profit = revenue - expenses;
            const margin = revenue ? (profit / revenue) * 100 : 0;
            const costShare = revenue ? Math.min(100, (expenses / revenue) * 100) : expenses ? 100 : 0;
            return (
              <section key={name} className="flex flex-col gap-4 rounded-xl border bg-card p-5 shadow-card">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="text-base font-semibold">{name}</h2>
                  <span className={"rounded-full px-2.5 py-0.5 text-xs font-semibold " + (margin >= 20 ? "bg-success-soft text-success" : margin >= 0 ? "bg-warning-soft text-warning" : "bg-danger-soft text-destructive")}>
                    {revenue ? `${margin.toFixed(1)}% margin` : "No revenue yet"}
                  </span>
                </div>
                <dl className="grid grid-cols-3 gap-3 border-t pt-4">
                  <div>
                    <dt className="text-xs text-muted-foreground">Revenue</dt>
                    <dd className="font-bold tabular-nums">{money(revenue)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Costs</dt>
                    <dd className="font-bold tabular-nums text-muted-foreground">{money(expenses)}</dd>
                  </div>
                  <div>
                    <dt className={"text-xs " + (profit >= 0 ? "text-success" : "text-destructive")}>Profit</dt>
                    <dd className={"font-bold tabular-nums " + (profit >= 0 ? "text-success" : "text-destructive")}>{money(profit)}</dd>
                  </div>
                </dl>
                <span aria-hidden className="flex h-2 overflow-hidden rounded-full bg-success">
                  <span className="h-full bg-primary" style={{ width: `${costShare}%` }} />
                </span>
              </section>
            );
          })}
          {!totals.size && <p className="text-sm text-muted-foreground">No projects yet. Create one to track its revenue and costs.</p>}
        </div>
      </ScreenFrame>
    );
  }}</WithData>;
}
