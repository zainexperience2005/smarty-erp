"use client";

import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import { ChevronDown, ListFilter, Play, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { DataTable, FilterBar, PageHeader, StatusBadge, kitColumns, useDataTable, printPage } from "../kit";
import { DialogForm, SelectInput, TextInput, type Option } from "../kit/fields";
import { describeRule, findRule, orderRules, RULE_DIRECTIONS, RULE_FIELDS, RULE_OPERATORS, type BankRule } from "../lib/bank-rules";
import { useAction } from "../lib/api";
import { accountName, fmt } from "../lib/format";
import type { ErpData, Statement } from "../lib/types";
import { ConfirmAction } from "../dialogs/admin";
import { useMutate, useUI } from "../ui/feedback";
import { ScreenFrame, WithData } from "./screen";

const ACCOUNTING = { label: "Accounting", href: "/app/banking" };

/** Bank rows still For review: not matched and without a live categorised entry. */
export function reviewRows(S: Pick<ErpData, "statements" | "matches" | "bankCategories" | "documents">): Statement[] {
  const matched = new Set(S.matches.map((m) => m.statement));
  const live = new Set(
    S.bankCategories
      .filter((c) => {
        const d = S.documents.find((z) => z.id === c.document);
        return d && !["Cancelled", "Reversed", "Deleted"].includes(d.status);
      })
      .map((c) => c.statement),
  );
  return S.statements.filter((s) => !matched.has(s.id) && !live.has(s.id));
}

/** Categories a rule (or a manual Categorise) may use. */
const categoryOptions = (S: Pick<ErpData, "accounts">, selected?: string): Option[] => [
  ["", "Choose an account"],
  ...S.accounts
    .filter((a) => (a.active || a.id === selected) && a.type !== "Bank" && !["1100", "2000"].includes(a.id))
    .map((a): Option => [a.id, `${a.id} · ${a.name} · ${a.type}${a.active ? "" : " (inactive)"}`]),
];

/** New / edit rule dialog. `from` pre-fills a new rule from a bank line ("Create rule"). */
export function RuleForm({ S, rule, from }: { S: Pick<ErpData, "accounts">; rule?: BankRule; from?: Statement }) {
  const mutate = useMutate();
  const banks = S.accounts.filter((a) => a.type === "Bank" && a.currency === "PKR");
  const money = (n: number | null | undefined) => (n == null ? "" : (n / 100).toFixed(2));
  return (
    <DialogForm
      submitLabel="Save rule"
      onSubmit={(v) =>
        mutate(
          { ...v, action: "saveBankRule", id: rule?.id, auto: v.auto === "yes", active: v.active === "active" },
          { success: rule ? "Rule updated" : "Rule added. It applies to new imports; use Run rules for lines already For review." },
        )
      }
    >
      <TextInput label="Rule name" name="name" required maxLength={120} autoFocus defaultValue={rule?.name ?? (from ? (from.description || from.reference).slice(0, 60) : "")} className="sm:col-span-2" />
      <SelectInput label="Apply to" name="bank" options={[["", "All bank accounts"], ...banks.map((a): Option => [a.id, a.name])]} defaultValue={rule?.bank ?? from?.bank ?? ""} />
      <SelectInput label="For" name="direction" options={RULE_DIRECTIONS} defaultValue={rule?.direction ?? (from ? (from.amount < 0 ? "out" : "in") : "any")} />
      <SelectInput label="When the bank line's" name="field" options={RULE_FIELDS} defaultValue={rule?.field ?? "description"} />
      <SelectInput label="Condition" name="operator" options={RULE_OPERATORS} defaultValue={rule?.operator ?? "contains"} />
      <TextInput label="Text" name="value" required maxLength={200} hint="Not case-sensitive." defaultValue={rule?.value ?? from?.description ?? ""} className="sm:col-span-2" />
      <TextInput label="Minimum amount (optional)" name="min_amount" type="number" min="0" step="0.01" defaultValue={money(rule?.min_amount)} />
      <TextInput label="Maximum amount (optional)" name="max_amount" type="number" min="0" step="0.01" defaultValue={money(rule?.max_amount)} />
      <SelectInput label="Then categorise as" name="account" required options={categoryOptions(S, rule?.account)} defaultValue={rule?.account ?? ""} className="sm:col-span-2" />
      <TextInput label="Description on the entry (optional)" name="memo" defaultValue={rule?.memo ?? ""} hint="Blank keeps the bank line's own description." className="sm:col-span-2" />
      <SelectInput
        label="Auto-add"
        name="auto"
        options={[["no", "No: suggest the category in For review"], ["yes", "Yes: categorise automatically on import"]]}
        defaultValue={rule?.auto ? "yes" : "no"}
      />
      <TextInput label="Priority" name="priority" type="number" min="0" max="10000" step="1" defaultValue={String(rule?.priority ?? 100)} hint="Lower numbers are tried first." />
      <SelectInput label="Status" name="active" options={[["active", "Active"], ["inactive", "Inactive"]]} defaultValue={rule?.active === false ? "inactive" : "active"} />
    </DialogForm>
  );
}

export function RulesScreen() {
  return <WithData resources={["bankRules", "statements", "matches", "bankCategories", "documents"]}>{(S) => <Rules S={S} />}</WithData>;
}

type RuleRow = { rule: BankRule; order: number; name: string; bank: string; conditions: string; category: string; pending: number; status: string };

function Rules({ S }: { S: ErpData }) {
  const { dialog, toast } = useUI();
  const mutate = useMutate();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const pending = useMemo(() => reviewRows(S), [S]);
  // Rows each rule would categorise now (the first matching rule wins).
  const wins = useMemo(() => {
    const active = S.bankRules.filter((r) => r.active && S.accounts.some((a) => a.id === r.account && a.active));
    const counts = new Map<string, number>();
    for (const row of pending) {
      const rule = findRule(active, row);
      if (rule) counts.set(rule.id, (counts.get(rule.id) ?? 0) + 1);
    }
    return counts;
  }, [S, pending]);
  const autoReady = S.bankRules.filter((r) => r.auto && (wins.get(r.id) ?? 0) > 0).reduce((n, r) => n + (wins.get(r.id) ?? 0), 0);

  const openForm = useCallback((rule?: BankRule) => dialog(rule ? "Edit rule" : "New rule", <RuleForm S={S} rule={rule} />, { size: "lg" }), [S, dialog]);
  const run = useAction();
  const [running, setRunning] = useState(false);
  const runRules = async () => {
    setRunning(true);
    try {
      const r = await run<{ autoAdded: number }>({ action: "runBankRules" });
      if (r) toast(r.autoAdded === 1 ? "1 bank line categorised" : `${r.autoAdded} bank lines categorised`, "success");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setRunning(false);
    }
  };

  const rows = useMemo<RuleRow[]>(() => {
    const query = q.trim().toLowerCase();
    return orderRules(S.bankRules)
      .map((rule, i) => ({
        rule,
        order: i + 1,
        name: rule.name,
        bank: rule.bank ? accountName(S, rule.bank) : "All bank accounts",
        conditions: describeRule(rule, fmt),
        category: accountName(S, rule.account),
        pending: wins.get(rule.id) ?? 0,
        status: rule.active ? "Active" : "Inactive",
      }))
      .filter((r) => (status === "all" || r.status.toLowerCase() === status) && (!query || [r.name, r.conditions, r.category, r.bank].join(" ").toLowerCase().includes(query)));
  }, [S, wins, q, status]);

  const columns = useMemo(() => {
    const col = kitColumns<RuleRow>();
    return [
      col.accessor("order", { header: "Priority", sortFn: "basic", meta: { label: "Priority", className: "w-20 tabular-nums" } }),
      col.accessor("name", {
        header: "Rule name",
        meta: { label: "Rule name" },
        cell: ({ row, getValue }) => (
          <button type="button" className="font-medium hover:underline focus-visible:underline" onClick={() => openForm(row.original.rule)}>
            {getValue()}
          </button>
        ),
      }),
      col.accessor("bank", { header: "Applied to", meta: { label: "Applied to" } }),
      col.accessor("conditions", { header: "Conditions", meta: { label: "Conditions", className: "max-w-80 whitespace-normal" } }),
      col.accessor("category", { header: "Category", meta: { label: "Category" }, cell: (c) => <span className="rounded-full bg-accent px-2.5 py-0.5 text-xs font-semibold text-accent-foreground">{c.getValue()}</span> }),
      col.display({
        id: "auto",
        header: "Auto-add",
        meta: { label: "Auto-add" },
        cell: ({ row }) => (
          <span className="inline-flex items-center gap-2" title={row.original.rule.auto ? "Categorises automatically on import" : "Suggests the category in For review"}>
            <span aria-hidden className={"relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors " + (row.original.rule.auto ? "bg-primary" : "bg-input")}>
              <span className={"absolute top-0.5 size-4 rounded-full bg-white shadow-sm transition-all " + (row.original.rule.auto ? "left-[18px]" : "left-0.5")} />
            </span>
            <span className="text-xs text-muted-foreground">{row.original.rule.auto ? "Auto-add" : "Suggest"}</span>
          </span>
        ),
      }),
      col.accessor("pending", { header: "For review", sortFn: "basic", meta: { label: "Matching lines For review", align: "right" } }),
      col.accessor("status", { header: "Status", meta: { label: "Status" }, cell: (c) => <StatusBadge status={c.getValue()} /> }),
      col.display({
        id: "action",
        header: () => <span className="block text-right">Action</span>,
        enableHiding: false,
        meta: { align: "right" },
        cell: ({ row }) => {
          const r = row.original.rule;
          return (
            <span className="inline-flex items-center gap-0.5">
              <Button variant="ghost" size="sm" className="text-brand-dark" onClick={() => openForm(r)}>
                Edit
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`More actions for ${r.name}`} />}>
                  <ChevronDown aria-hidden />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-44">
                  <DropdownMenuItem onClick={() => mutate({ ...r, action: "saveBankRule", min_amount: r.min_amount == null ? "" : (r.min_amount / 100).toFixed(2), max_amount: r.max_amount == null ? "" : (r.max_amount / 100).toFixed(2), bank: r.bank ?? "", active: !r.active }, { success: r.active ? "Rule turned off" : "Rule turned on" })}>
                    {r.active ? "Make inactive" : "Make active"}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    onClick={() =>
                      dialog(
                        "Delete rule",
                        <ConfirmAction destructive text={<p>Delete “{r.name}”? Bank lines it already categorised keep their entries.</p>} action={{ action: "deleteBankRule", id: r.id }} label="Delete rule" success="Rule deleted" />,
                        { size: "sm" },
                      )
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
  }, [dialog, mutate, openForm]);
  const table = useDataTable({ data: rows, columns, getRowId: (r) => r.rule.id, pageSize: 50 });

  return (
    <ScreenFrame>
      <PageHeader
        crumbs={[ACCOUNTING, { label: "Rules" }]}
        title="Rules"
        description={
          <>
            Rules categorise imported <Link href="/app/banking" className="text-brand-dark underline-offset-2 hover:underline">bank transactions</Link> for you. The first rule that matches a line (lowest priority number first) wins: auto-add rules
            categorise it on import, the others suggest a category in For review.
          </>
        }
        actions={
          <Button variant="outline" size="lg" disabled={!autoReady || running} onClick={runRules} title={autoReady ? undefined : "No For review lines match an auto-add rule"}>
            <Play aria-hidden /> Run rules{autoReady ? ` (${autoReady})` : ""}
          </Button>
        }
        primary={
          <Button size="lg" onClick={() => openForm()}>
            <Plus aria-hidden /> New rule
          </Button>
        }
      />
      <FilterBar onPrint={printPage}>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input aria-label="Search rules" placeholder="Search rules" value={q} onChange={(e) => setQ(e.target.value)} className="w-44 pl-8 sm:w-56" />
        </div>
        <SelectInput label="Status" className="[&>label]:sr-only" options={[["all", "All statuses"], ["active", "Active"], ["inactive", "Inactive"]]} value={status} onChange={(e) => setStatus(e.target.value)} />
      </FilterBar>
      <DataTable
        table={table}
        empty={
          S.bankRules.length ? (
            "No rules match your filters."
          ) : (
            <Empty>
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <ListFilter />
                </EmptyMedia>
                <EmptyTitle>No rules yet</EmptyTitle>
                <EmptyDescription>Create a rule to categorise bank lines with the same description automatically, e.g. every “UBER” payment as Travel.</EmptyDescription>
              </EmptyHeader>
              <Button onClick={() => openForm()}>
                <Plus aria-hidden /> New rule
              </Button>
            </Empty>
          )
        }
      />
    </ScreenFrame>
  );
}
