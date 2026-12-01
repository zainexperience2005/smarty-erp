"use client";

import { Button } from "@/components/ui/button";
import { PageHeader, FilterBar, printPage } from "../kit";
import { DialogForm, TextInput } from "../kit/fields";
import { SimpleTable } from "../kit/simple-table";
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
        <PageHeader title="Projects" description="Lifetime revenue and expenses from the posted ledger." primary={<Button onClick={create}>New project</Button>} />
        <FilterBar onPrint={printPage} />
        <SimpleTable
          cols={["Project", "Revenue", "Expenses", "Profit"]}
          rows={[...totals].map(([name, { revenue, expenses }]) => [name, money(revenue), money(expenses), money(revenue - expenses)])}
        />
      </ScreenFrame>
    );
  }}</WithData>;
}
