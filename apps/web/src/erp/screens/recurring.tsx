"use client";

import { useCallback, useMemo, useState } from "react";
import { ChevronDown, Play, Plus, Repeat, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { DataTable, FilterBar, MoneyCell, PageHeader, StatusBadge, kitColumns, useDataTable, printPage } from "../kit";
import { DialogForm, InfoNote, SelectInput, TextInput, type Option } from "../kit/fields";
import { useAction } from "../lib/api";
import { labelType, partyName, today } from "../lib/format";
import { describeSchedule, RECURRING_INTERVALS, RECURRING_MODES, RECURRING_TYPES, type RecurringMode, type RecurringTemplate } from "../lib/recurring";
import type { Doc, ErpData } from "../lib/types";
import { useErpActions } from "../actions";
import { ConfirmAction } from "../dialogs/admin";
import { useMutate, useUI } from "../ui/feedback";
import { ScreenFrame, WithData } from "./screen";

const ACCOUNTING = { label: "Accounting", href: "/app/banking" };

const eligible = (d: Doc) => RECURRING_TYPES.includes(d.type) && !["Cancelled", "Deleted"].includes(d.status);

/** New template (from `source`, or a picker of saved transactions) or schedule edit (`template`). */
export function RecurringForm({ S, source, template }: { S: Pick<ErpData, "documents" | "parties">; source?: Doc; template?: RecurringTemplate }) {
  const mutate = useMutate();
  const [mode, setMode] = useState<RecurringMode>(template?.mode ?? "scheduled");
  const docs = useMemo(() => S.documents.filter(eligible).slice(0, 300), [S.documents]);
  const name = template?.name ?? (source ? `${labelType(source.type)} · ${source.party ? partyName(S, source.party) : source.data.description || source.number}`.slice(0, 120) : "");
  return (
    <DialogForm
      submitLabel="Save template"
      onSubmit={(v) =>
        mutate(
          { ...v, action: "saveRecurring", id: template?.id, source: source?.id ?? v.source, active: v.active === undefined ? undefined : v.active === "active" },
          { success: template ? "Template updated" : "Recurring template saved" },
        )
      }
    >
      <TextInput label="Template name" name="name" required maxLength={120} defaultValue={name} autoFocus className="sm:col-span-2" />
      {!template && !source && (
        <SelectInput
          label="Copy this transaction"
          name="source"
          required
          className="sm:col-span-2"
          hint="Saved expenses, bills, journal entries, transfers, cheques, card transactions, bank deposits and sales receipts."
          options={[["", docs.length ? "Choose a transaction" : "No saved transactions of a supported type"], ...docs.map((d): Option => [d.id, `${d.number} · ${labelType(d.type)} · ${d.date} · ${(d.amount / 100).toFixed(2)} ${d.currency}`])]}
        />
      )}
      {source && <InfoNote className="sm:col-span-2">Copies {source.number}: its payee, accounts, lines, amount and memo. Each new copy gets the due date.</InfoNote>}
      <SelectInput label="Type" name="mode" options={RECURRING_MODES} value={mode} onChange={(e) => setMode(e.target.value as RecurringMode)} />
      {template && <SelectInput label="Status" name="active" options={[["active", "Active"], ["inactive", "Inactive"]]} defaultValue={template.active ? "active" : "inactive"} />}
      {mode !== "unscheduled" && (
        <>
          <SelectInput label="Interval" name="interval" options={RECURRING_INTERVALS} defaultValue={template?.interval ?? "monthly"} />
          <TextInput label="Every" name="every" type="number" min="1" max="365" step="1" required defaultValue={String(template?.every ?? 1)} hint="e.g. 3 with Monthly = quarterly" />
          <TextInput label="Start date" name="start_date" type="date" required defaultValue={template?.start_date ?? today()} />
          {template && <TextInput label="Next date" name="next_date" type="date" defaultValue={template.next_date ?? ""} hint="Blank restarts from the start date" />}
          <TextInput label="End date (optional)" name="end_date" type="date" defaultValue={template?.end_date ?? ""} />
        </>
      )}
      <p className="text-xs text-muted-foreground sm:col-span-2">
        {mode === "scheduled"
          ? "Scheduled: created automatically each morning it is due (posted when approvals are off, a draft for the creator otherwise)."
          : mode === "reminder"
            ? "Reminder: shown as due here; press Create now to make it."
            : "Unscheduled: no dates; use Create now whenever you need a copy."}
      </p>
    </DialogForm>
  );
}

/** "Make recurring" on a saved transaction. */
export function MakeRecurringButton({ S, doc }: { S: Pick<ErpData, "documents" | "parties">; doc: Doc }) {
  const { dialog } = useUI();
  if (!eligible(doc)) return null;
  return (
    <Button variant="outline" size="lg" onClick={() => dialog("Make recurring", <RecurringForm S={S} source={doc} />, { size: "lg" })}>
      <Repeat aria-hidden /> Make recurring
    </Button>
  );
}

export function RecurringScreen() {
  return <WithData resources={["recurring", "documents"]}>{(S) => <Recurring S={S} />}</WithData>;
}

type Row = { t: RecurringTemplate; name: string; type: string; schedule: string; next: string; last: string; party: string; amount: number; currency: string; status: string };

function Recurring({ S }: { S: ErpData }) {
  const { dialog, toast } = useUI();
  const mutate = useMutate();
  const run = useAction();
  const { view } = useErpActions();
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const day = today();
  const dueScheduled = S.recurring.filter((t) => t.active && t.mode === "scheduled" && t.next_date && t.next_date <= day).length;
  const dueReminders = S.recurring.filter((t) => t.active && t.mode === "reminder" && t.next_date && t.next_date <= day);

  const openForm = useCallback((t?: RecurringTemplate) => dialog(t ? "Edit recurring template" : "New recurring template", <RecurringForm S={S} template={t} />, { size: "lg" }), [S, dialog]);
  const use = useCallback(
    async (t: RecurringTemplate) => {
      try {
        const r = await run<{ document: string }>({ action: "useRecurring", id: t.id });
        if (r) {
          toast(`${labelType(t.type)} created from “${t.name}”`, "success");
          view(r.document);
        }
      } catch (e) {
        toast((e as Error).message, "error");
      }
    },
    [run, toast, view],
  );
  const runNow = async () => {
    setBusy(true);
    try {
      const r = await run<{ created: number; failed: number }>({ action: "runRecurring" });
      if (r) toast(`${r.created} recurring transaction${r.created === 1 ? "" : "s"} created` + (r.failed ? `; ${r.failed} template${r.failed === 1 ? "" : "s"} need attention` : ""), r.failed ? "error" : "success");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  const rows = useMemo<Row[]>(() => {
    const query = q.trim().toLowerCase();
    return S.recurring
      .map((t) => {
        const body = t.template as { party?: string; amount?: string; currency?: string };
        const due = t.active && t.next_date && t.next_date <= day && t.mode !== "unscheduled";
        return {
          t,
          name: t.name,
          type: labelType(t.type),
          schedule: describeSchedule(t),
          next: t.mode === "unscheduled" ? "—" : t.active ? (t.next_date ?? "—") : "—",
          last: t.last_date ?? "—",
          party: body.party ? partyName(S, body.party) : "",
          amount: Math.round(Number(body.amount ?? 0) * 100),
          currency: body.currency ?? "PKR",
          status: t.last_error ? "Needs attention" : !t.active ? "Inactive" : due ? "Due" : "Active",
        };
      })
      .filter((r) => !query || [r.name, r.type, r.party, r.schedule].join(" ").toLowerCase().includes(query));
  }, [S, q, day]);

  const columns = useMemo(() => {
    const col = kitColumns<Row>();
    return [
      col.accessor("name", {
        header: "Template name",
        meta: { label: "Template name" },
        cell: ({ row, getValue }) => (
          <span className="flex flex-col">
            <button type="button" className="text-left font-medium hover:underline focus-visible:underline" onClick={() => openForm(row.original.t)}>
              {getValue()}
            </button>
            {row.original.t.last_error && <span className="text-xs text-destructive">{row.original.t.last_error}</span>}
          </span>
        ),
      }),
      col.display({ id: "mode", header: "Type", meta: { label: "Type" }, cell: ({ row }) => RECURRING_MODES.find(([m]) => m === row.original.t.mode)?.[1] }),
      col.accessor("type", {
        id: "txn",
        header: "Transaction type",
        meta: { label: "Transaction type" },
        cell: (c) => {
          const t = String(c.getValue());
          const tone = /bill|expense|cheque|card/i.test(t) ? "bg-warning-soft text-warning" : /receipt|deposit|invoice/i.test(t) ? "bg-success-soft text-success" : "bg-accent text-accent-foreground";
          return <span className={"rounded-full px-2.5 py-0.5 text-xs font-semibold " + tone}>{t}</span>;
        },
      }),
      col.accessor("schedule", { header: "Interval", meta: { label: "Interval" } }),
      col.accessor("last", { header: "Previous date", sortFn: "text", meta: { label: "Previous date" } }),
      col.accessor("next", { header: "Next date", sortFn: "text", meta: { label: "Next date" } }),
      col.accessor("party", { header: "Customer / supplier", meta: { label: "Customer / supplier" } }),
      col.accessor("amount", { header: "Amount", sortFn: "basic", meta: { align: "right", label: "Amount" }, cell: (c) => <MoneyCell minor={c.getValue()} currency={c.row.original.currency} /> }),
      col.accessor("status", { header: "Status", meta: { label: "Status" }, cell: (c) => <StatusBadge status={c.getValue()} /> }),
      col.display({
        id: "action",
        header: () => <span className="block text-right">Action</span>,
        enableHiding: false,
        meta: { align: "right" },
        cell: ({ row }) => {
          const t = row.original.t;
          return (
            <span className="inline-flex items-center gap-0.5">
              <Button variant="ghost" size="sm" className="text-brand-dark" onClick={() => openForm(t)}>
                Edit
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`More actions for ${t.name}`} />}>
                  <ChevronDown aria-hidden />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-44">
                  <DropdownMenuItem disabled={!t.active} onClick={() => use(t)}>
                    Create now
                  </DropdownMenuItem>
                  {t.last_document && <DropdownMenuItem onClick={() => view(t.last_document!)}>View last transaction</DropdownMenuItem>}
                  <DropdownMenuItem
                    onClick={() =>
                      mutate(
                        { action: "saveRecurring", id: t.id, name: t.name, mode: t.mode, interval: t.interval, every: t.every, start_date: t.start_date, next_date: t.next_date, end_date: t.end_date, active: !t.active },
                        { success: t.active ? "Template paused" : "Template resumed" },
                      )
                    }
                  >
                    {t.active ? "Pause" : "Resume"}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    onClick={() =>
                      dialog("Delete template", <ConfirmAction destructive text={<p>Delete “{t.name}”? Transactions already created from it are kept.</p>} action={{ action: "deleteRecurring", id: t.id }} label="Delete template" success="Template deleted" />, { size: "sm" })
                    }
                  >
                    Delete
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </span>
          );
        },
      }),
    ];
  }, [dialog, mutate, openForm, use, view]);
  const table = useDataTable({ data: rows, columns, getRowId: (r) => r.t.id, pageSize: 50 });

  return (
    <ScreenFrame>
      <PageHeader
        crumbs={[ACCOUNTING, { label: "Recurring transactions" }]}
        title="Recurring transactions"
        description="Templates that copy a transaction on a schedule. Scheduled templates are created automatically every morning; reminders wait for you."
        actions={
          <Button variant="outline" size="lg" disabled={!dueScheduled || busy} onClick={runNow} title={dueScheduled ? undefined : "No scheduled templates are due"}>
            <Play aria-hidden /> Run now{dueScheduled ? ` (${dueScheduled})` : ""}
          </Button>
        }
        primary={
          <Button size="lg" onClick={() => openForm()}>
            <Plus aria-hidden /> New template
          </Button>
        }
      />
      {dueReminders.length > 0 && (
        <InfoNote tone="warn">
          {dueReminders.length === 1 ? "1 reminder is" : `${dueReminders.length} reminders are`} due: {dueReminders.map((t) => t.name).join(", ")}. Use Create now in its ⌄ menu.
        </InfoNote>
      )}
      <FilterBar onPrint={printPage}>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input aria-label="Search templates" placeholder="Search templates" value={q} onChange={(e) => setQ(e.target.value)} className="w-44 pl-8 sm:w-56" />
        </div>
      </FilterBar>
      <DataTable
        table={table}
        empty={
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Repeat />
              </EmptyMedia>
              <EmptyTitle>No recurring transactions yet</EmptyTitle>
              <EmptyDescription>Open a saved expense, bill, journal entry or other transaction and choose Make recurring, or start a new template here.</EmptyDescription>
            </EmptyHeader>
            <Button onClick={() => openForm()}>
              <Plus aria-hidden /> New template
            </Button>
          </Empty>
        }
      />
    </ScreenFrame>
  );
}
