"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { ChevronDown, Download, Landmark, ListFilter, Plus, Search, Upload } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { accountName, download, fmt, labelType, ledgerSum, money, partyName } from "../lib/format";
import type { Account, ErpData, Statement } from "../lib/types";
import { findRule, type BankRule } from "../lib/bank-rules";
import { postAction, useAction } from "../lib/api";
import { BANK_STATEMENT_COLUMNS, bankStatementCsv, formatStatementDate } from "../lib/bank-statement";
import { useApprovals } from "../lib/workflow";
import { RuleForm } from "./bank-rules";
import { useErpActions } from "../actions";
import { useUI } from "../ui/feedback";
import {
  ColumnSettings,
  DataTable,
  DateRangeChip,
  FilterBar,
  FilterSelect,
  MoneyCell,
  PageHeader,
  StatusBadge,
  inRange,
  kitColumns,
  useDataTable,
  type DateRange,
  type KitColumn,
  printPage,
} from "../kit";
import { AccountForm } from "../dialogs/lists";
import { bankTemplate, CategorizeForm, MatchForm, StatementImport } from "../dialogs/banking";
import { ScreenFrame, WithData } from "./screen";
import { exportCsv, TxnList } from "./txn-list";
import type { ScreenProps } from "../shell/screens";

const ACCOUNTING = { label: "Accounting", href: "/app/banking" };

// ── Bank transactions ───────────────────────────────────────────────────────────────────────

type BankRow = { s: Statement; bank: string; state: string; category: string; docId?: string; docStatus?: string; rule?: BankRule };

const statementNumber = (minor: number | undefined) => minor === undefined ? "" : (minor / 100).toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: 2 });

export function BankingScreen() {
  const statement = useSearchParams().get("statement");
  return <WithData resources={["statements", "matches", "bankCategories", "bankRules", "documents", "ledger"]}>{(S) => <Banking key={statement ?? ""} S={S} statement={statement} />}</WithData>;
}

function Banking({ S, statement }: { S: ErpData; statement: string | null }) {
  const { dialog, toast } = useUI();
  const { view } = useErpActions();
  const approvals = useApprovals();
  const banks = S.accounts.filter((a) => a.type === "Bank");
  const target = S.statements.find((row) => row.id === statement);
  const [bank, setBank] = useState(target?.bank ?? "");
  const [tab, setTab] = useState<"review" | "done">(() => S.matches.some((match) => match.statement === target?.id) ? "done" : "review");
  const [range, setRange] = useState<DateRange>({ preset: "all" });
  const [q, setQ] = useState(target?.reference ?? target?.description ?? "");
  const matched = useMemo(() => new Set(S.matches.map((m) => m.statement)), [S.matches]);
  const rules = useMemo(() => S.bankRules.filter((r) => r.active && S.accounts.some((a) => a.id === r.account && a.active)), [S.bankRules, S.accounts]);
  const run = useAction();
  const [confirming, setConfirming] = useState("");
  const confirmRule = useCallback(
    async (s: Statement, rule: BankRule) => {
      setConfirming(s.id);
      try {
        const r = await run<{ document: string }>({ action: "bankCategorize", statement: s.id, account: rule.account, description: rule.memo, rule: rule.id });
        if (r) toast(approvals ? "Draft bank entry created from the rule. Submit it for approval, then post." : "Bank entry posted from the rule.", "success");
      } catch (err) {
        toast((err as Error).message, "error");
      } finally {
        setConfirming("");
      }
    },
    [run, toast, approvals],
  );

  const all = S.statements.filter((s) => !bank || s.bank === bank);
  const pending = all.filter((s) => !matched.has(s.id));
  const rows = useMemo<BankRow[]>(() => {
    const query = q.trim().toLowerCase();
    return all
      .filter((s) => (tab === "done") === matched.has(s.id) && inRange(s.date, range) && (!query || [s.reference, s.description, fmt(Math.abs(s.amount))].join(" ").toLowerCase().includes(query)))
      .map((s) => {
        const link = S.bankCategories.find((c) => c.statement === s.id);
        const d = link && S.documents.find((z) => z.id === link.document);
        const category = d ? (d.data.lines?.find((l) => l.account !== s.bank)?.account ?? "") : "";
        return {
          s,
          bank: accountName(S, s.bank),
          state: d ? "Categorised" : matched.has(s.id) ? "Matched" : "For review",
          category: d ? accountName(S, category) : "",
          docId: d && !["Cancelled", "Reversed"].includes(d.status) ? d.id : undefined,
          docStatus: d?.status,
          rule: d && !["Cancelled", "Reversed", "Deleted"].includes(d.status) ? undefined : matched.has(s.id) ? undefined : findRule(rules, s),
        };
      });
  }, [S, all, tab, matched, range, q, rules]);

  const columns = useMemo(() => {
    const col = kitColumns<BankRow>();
    const list: KitColumn<BankRow>[] = [
      col.accessor((r) => r.s.date, {
        id: "date", header: BANK_STATEMENT_COLUMNS[0], sortFn: "text", meta: { label: "Date", className: "align-top tabular-nums" },
        cell: (c) => formatStatementDate(c.getValue()),
      }),
      col.accessor((r) => r.s.description, {
        id: "description", header: BANK_STATEMENT_COLUMNS[1], meta: { label: "Description", className: "min-w-56 align-top" },
        cell: (c) => <div className="whitespace-pre-wrap wrap-anywhere">
          {c.getValue()}
          {!bank && <span className="block text-xs text-muted-foreground">{c.row.original.bank}</span>}
        </div>,
      }),
      col.accessor((r) => r.s.amount > 0 ? r.s.amount : undefined, {
        id: "deposit", header: BANK_STATEMENT_COLUMNS[2], sortFn: "basic",
        meta: { align: "right", label: BANK_STATEMENT_COLUMNS[2], className: "align-top" },
        cell: (c) => statementNumber(c.getValue()),
      }),
      col.accessor((r) => r.s.amount < 0 ? r.s.amount : undefined, {
        id: "withdrawal", header: BANK_STATEMENT_COLUMNS[3], sortFn: "basic",
        meta: { align: "right", label: BANK_STATEMENT_COLUMNS[3], className: "align-top" },
        cell: (c) => statementNumber(c.getValue()),
      }),
      col.accessor((r) => r.s.balance ?? undefined, {
        id: "balance", header: BANK_STATEMENT_COLUMNS[4], sortFn: "basic",
        meta: { align: "right", label: BANK_STATEMENT_COLUMNS[4], className: "align-top font-medium" },
        cell: (c) => statementNumber(c.getValue()),
      }),
      col.accessor("category", {
        header: "Category or match",
        meta: { label: "Category" },
        cell: (c) => {
          const r = c.row.original;
          if (r.state === "For review" && r.rule)
            return (
              <span className="flex flex-col">
                <span className="font-medium">{accountName(S, r.rule.account)}</span>
                <span className="text-xs text-muted-foreground">Rule: {r.rule.name}</span>
              </span>
            );
          if (r.state === "For review") return <span className="text-muted-foreground">Uncategorised</span>;
          return (
            <span className="flex flex-wrap items-center gap-1.5">
              {r.category || "Matched to ledger"} {r.docStatus && <StatusBadge status={r.docStatus} />}
            </span>
          );
        },
      }),
      col.display({
        id: "action",
        header: () => <span className="block text-right">Action</span>,
        enableHiding: false,
        meta: { align: "right" },
        cell: (c) => {
          const r = c.row.original;
          if (r.docId)
            return (
              <Button variant="ghost" size="sm" className="text-brand-dark" onClick={() => view(r.docId!)}>
                View
              </Button>
            );
          if (r.state === "Matched") return <span className="text-muted-foreground">—</span>;
          const categorise = () => dialog("Categorise bank transaction", <CategorizeForm statementId={r.s.id} />, { size: "sm" });
          return (
            <span className="inline-flex items-center gap-1">
              {r.rule ? (
                <Button size="sm" disabled={confirming === r.s.id} onClick={() => confirmRule(r.s, r.rule!)}>
                  Confirm
                </Button>
              ) : (
                <Button size="sm" onClick={categorise}>
                  Categorise
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={() => dialog("Match to an existing transaction", <MatchForm statementId={r.s.id} />)}>
                Match
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`More actions for ${r.s.reference}`} />}>
                  <ChevronDown aria-hidden />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-48">
                  {r.rule && <DropdownMenuItem onClick={categorise}>Categorise differently</DropdownMenuItem>}
                  <DropdownMenuItem onClick={() => dialog("New rule", <RuleForm S={S} from={r.s} />, { size: "lg" })}>Create rule from this line</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </span>
          );
        },
      }),
    ];
    return list;
  }, [S, bank, dialog, view, confirming, confirmRule]);
  const table = useDataTable({ data: rows, columns, getRowId: (r) => r.s.id, pageSize: 50 });

  async function exportStatement(format: "csv" | "xlsx") {
    const data = table.getPrePaginatedRowModel().rows.map(({ original }) => original.s);
    try {
      if (format === "csv") {
        download("crossy-bank-transactions.csv", bankStatementCsv(data), "text/csv");
      } else {
        const { bankStatementWorkbook } = await import("../lib/bank-statement-excel");
        const bytes = new Uint8Array(await bankStatementWorkbook(data));
        download("crossy-bank-transactions.xlsx", bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      }
      void postAction({ action: "export" }).catch(() => undefined);
    } catch {
      toast("The bank statement could not be exported.", "error");
    }
  }

  return (
    <ScreenFrame>
      <PageHeader
        crumbs={[ACCOUNTING, { label: "Bank transactions" }]}
        title="Bank transactions"
        description="Review imported bank lines, apply rules, and match payments to invoices or bills."
        actions={
          <>
            <Button variant="outline" size="lg" nativeButton={false} render={<Link href="/app/rules" />}>
              <ListFilter aria-hidden /> Rules
            </Button>
            <Button variant="outline" size="lg" onClick={bankTemplate}>
              <Download aria-hidden /> CSV sample
            </Button>
          </>
        }
        primary={
          <Button size="lg" onClick={() => dialog("Upload bank transactions", <StatementImport bank={bank || undefined} />)}>
            <Upload aria-hidden /> Upload CSV
          </Button>
        }
      />

      <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-1" role="radiogroup" aria-label="Bank account" data-print="hide">
        <BankCard label="All accounts" sub={`${banks.length} bank and card accounts`} review={S.statements.filter((s) => !matched.has(s.id)).length} value={banks.reduce((s, a) => s + ledgerSum(S, a.id), 0)} active={!bank} onClick={() => setBank("")} />
        {banks.map((a) => (
          <BankCard
            key={a.id}
            label={a.name}
            sub={`${a.id} · ${a.currency ?? "PKR"}${a.credit_card ? " · Credit card" : ""}`}
            review={S.statements.filter((s) => s.bank === a.id && !matched.has(s.id)).length}
            value={ledgerSum(S, a.id)}
            active={bank === a.id}
            onClick={() => setBank(a.id)}
          />
        ))}
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as "review" | "done")}>
        <TabsList variant="line">
          <TabsTrigger value="review">For review ({pending.length})</TabsTrigger>
          <TabsTrigger value="done">Categorised ({all.length - pending.length})</TabsTrigger>
        </TabsList>
      </Tabs>

      <FilterBar
        onPrint={printPage}
        settings={<>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="Export bank transactions" />}>
              <Download aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => void exportStatement("csv")}>Download CSV</DropdownMenuItem>
              <DropdownMenuItem onClick={() => void exportStatement("xlsx")}>Download Excel (.xlsx)</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <ColumnSettings table={table} />
        </>}
      >
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input aria-label="Search bank transactions" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} className="w-44 pl-8 sm:w-56" />
        </div>
        <DateRangeChip value={range} onChange={setRange} />
      </FilterBar>
      <DataTable
        table={table}
        className="[&_thead_th]:bg-muted [&_thead_th]:text-foreground"
        empty={
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Landmark />
              </EmptyMedia>
              <EmptyTitle>{tab === "review" ? "Nothing to review" : "Nothing categorised yet"}</EmptyTitle>
              <EmptyDescription>Upload a bank statement CSV to bring in your bank lines. Importing never changes the ledger.</EmptyDescription>
            </EmptyHeader>
            <Button onClick={() => dialog("Upload bank transactions", <StatementImport bank={bank || undefined} />)}>Upload CSV</Button>
          </Empty>
        }
      />
      <p className="text-xs text-muted-foreground">CSV import and categorising use PKR bank accounts. Grouped or partial matching and foreign-currency statements are not available yet.</p>
    </ScreenFrame>
  );
}

function BankCard({ label, sub, value, active, onClick, review }: { label: string; sub: string; value: number; active: boolean; onClick: () => void; review?: number }) {
  const initials = label
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onClick}
      className={cn(
        "flex w-72 shrink-0 flex-col gap-3 rounded-xl border bg-card p-4 text-left shadow-card outline-none transition-all duration-150 hover:-translate-y-px hover:border-primary/30 hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring",
        active && "border-primary ring-2 ring-primary/20",
      )}
    >
      <span className="flex items-start gap-3">
        <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg text-xs font-bold", active ? "bg-primary text-primary-foreground" : "bg-accent text-primary")} aria-hidden>
          {initials || "AL"}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-semibold">{label}</span>
          <span className="truncate text-xs text-muted-foreground">{sub}</span>
        </span>
        {review !== undefined && (
          <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold", review ? "bg-accent text-accent-foreground" : "bg-success-soft text-success")}>
            {review ? `${review} to review` : "All matched"}
          </span>
        )}
      </span>
      <span className="flex items-end justify-between gap-2 border-t pt-3">
        <span className="text-xs text-muted-foreground">Book balance</span>
        <span className={cn("text-lg font-bold tabular-nums", active && "text-primary")}>{money(value)}</span>
      </span>
    </button>
  );
}

// ── Chart of accounts ───────────────────────────────────────────────────────────────────────

type AccountRow = { a: Account; id: string; name: string; type: string; currency: string; balance: number };
const ACCOUNT_TYPES = ["Bank", "Asset", "Liability", "Equity", "Revenue", "Expense"];
const TYPE_TONE: Record<string, string> = {
  Bank: "bg-accent text-accent-foreground",
  Asset: "bg-accent text-accent-foreground",
  Liability: "bg-warning-soft text-warning",
  Equity: "bg-secondary text-foreground",
  Revenue: "bg-success-soft text-success",
  Expense: "bg-danger-soft text-destructive",
};
/** Liabilities, equity and revenue carry credit balances; show them positive like QBO. */
export const naturalBalance = (a: Account, net: number) => (["Liability", "Equity", "Revenue"].includes(a.type) ? -net : net);

export function ChartOfAccountsScreen() {
  return <WithData resources={["ledger"]}>{(S) => <ChartOfAccounts S={S} />}</WithData>;
}

function ChartOfAccounts({ S }: { S: ErpData }) {
  const { dialog } = useUI();
  const router = useRouter();
  const [type, setType] = useState("all");
  const [q, setQ] = useState("");
  const rows = useMemo<AccountRow[]>(() => {
    const query = q.trim().toLowerCase();
    return S.accounts
      .filter((a) => (type === "all" || a.type === type) && (!query || `${a.id} ${a.name} ${a.type}`.toLowerCase().includes(query)))
      .map((a) => ({ a, id: a.id, name: a.name, type: a.credit_card ? "Credit card" : a.type, currency: a.currency ?? "PKR reporting", balance: naturalBalance(a, ledgerSum(S, a.id)) }))
      .sort((x, y) => ACCOUNT_TYPES.indexOf(x.a.type) - ACCOUNT_TYPES.indexOf(y.a.type) || x.id.localeCompare(y.id));
  }, [S, type, q]);
  const columns = useMemo(() => {
    const col = kitColumns<AccountRow>();
    return [
      col.accessor("id", { header: "Code", sortFn: "alphanumeric", meta: { label: "Code", className: "w-24" }, cell: (c) => <span className="font-mono text-[13px] text-primary">{c.getValue()}</span> }),
      col.accessor("name", { header: "Name", meta: { label: "Name" }, cell: (c) => <span className="font-medium">{c.getValue()}{!c.row.original.a.active && <span className="ml-2 text-xs text-muted-foreground">(inactive)</span>}</span> }),
      col.accessor("type", {
        header: "Account type",
        meta: { label: "Account type" },
        cell: (c) => <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", TYPE_TONE[c.row.original.a.type] ?? "bg-secondary text-muted-foreground")}>{c.getValue()}</span>,
      }),
      col.accessor("currency", { header: "Currency", meta: { label: "Currency" } }),
      col.accessor("balance", { header: "Balance (PKR)", sortFn: "basic", meta: { align: "right", label: "Balance" }, cell: (c) => <MoneyCell minor={c.getValue()} showCurrency={false} /> }),
      col.display({
        id: "action",
        header: () => <span className="block text-right">Action</span>,
        enableHiding: false,
        meta: { align: "right" },
        cell: (c) => (
          <Button variant="ghost" size="sm" className="text-brand-dark" nativeButton={false} render={<Link href={`/app/chartofaccounts/${c.row.original.id}`} onClick={(e) => e.stopPropagation()} />}>
            Account history
          </Button>
        ),
      }),
    ] as KitColumn<AccountRow>[];
  }, []);
  const table = useDataTable({ data: rows, columns, getRowId: (r) => r.id, pageSize: 100 });
  return (
    <ScreenFrame>
      <PageHeader
        crumbs={[ACCOUNTING, { label: "Chart of accounts" }]}
        title="Chart of accounts"
        description="General ledger accounts grouped by financial statement classification. Balances are posted totals in PKR."
        primary={
          <Button size="lg" onClick={() => dialog("New account", <AccountForm />, { size: "sm" })}>
            <Plus aria-hidden /> New account
          </Button>
        }
      />
      <FilterBar
        onExport={() => exportCsv("crossy-chart-of-accounts.csv", ["Code", "Name", "Type", "Currency", "Balance PKR"], rows.map((r) => [r.id, r.name, r.type, r.currency, (r.balance / 100).toFixed(2)]))}
        onPrint={printPage}
        settings={<ColumnSettings table={table} />}
      >
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input aria-label="Search accounts" placeholder="Filter by name or code" value={q} onChange={(e) => setQ(e.target.value)} className="w-52 pl-8 sm:w-64" />
        </div>
        <FilterSelect label="Account type" value={type} onChange={setType} options={[{ value: "all", label: "All account types" }, ...ACCOUNT_TYPES.map((t) => ({ value: t, label: t }))]} />
      </FilterBar>
      <DataTable table={table} onRowClick={(r) => router.push(`/app/chartofaccounts/${r.id}`)} />
    </ScreenFrame>
  );
}

// ── Account history (register) ──────────────────────────────────────────────────────────────

type RegisterRow = { id: string; date: string; docId: string; number: string; type: string; party: string; memo: string; debit: number; credit: number; balance: number };

export function AccountHistoryScreen({ params }: ScreenProps) {
  return <WithData resources={["ledger", "documents"]}>{(S) => <AccountHistory S={S} id={params.id} />}</WithData>;
}

function AccountHistory({ S, id }: { S: ErpData; id: string }) {
  const { view } = useErpActions();
  const sp = useSearchParams();
  // Report drill-downs pass ?from=&to= so the history opens on the same period.
  const [range, setRange] = useState<DateRange>(() => (sp.get("from") || sp.get("to") ? { preset: "custom", from: sp.get("from") || undefined, to: sp.get("to") || undefined } : { preset: "all" }));
  const account = S.accounts.find((a) => a.id === id);
  const rows = useMemo<RegisterRow[]>(() => {
    let running = 0;
    const lines = S.ledger.filter((l) => l.account === id).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
    const out: RegisterRow[] = [];
    for (const l of lines) {
      running += l.debit - l.credit;
      if (!inRange(l.date, range)) continue;
      const d = S.documents.find((z) => z.id === l.document);
      out.push({
        id: l.id,
        date: l.date,
        docId: l.document,
        number: d?.number ?? "—",
        type: d ? labelType(d.type) : "",
        party: d ? partyName(S, d.party) : "",
        memo: d?.data.description ?? "",
        debit: l.debit,
        credit: l.credit,
        balance: account ? naturalBalance(account, running) : running,
      });
    }
    return out.reverse();
  }, [S, id, range, account]);
  const columns = useMemo(() => {
    const col = kitColumns<RegisterRow>();
    return [
      col.accessor("date", { header: "Date", sortFn: "text", meta: { label: "Date", className: "w-28" } }),
      col.accessor("type", { header: "Type", meta: { label: "Type" } }),
      col.accessor("number", { header: "No.", meta: { label: "No." }, cell: (c) => <span className="font-medium">{c.getValue()}</span> }),
      col.accessor("party", { header: "Payee", meta: { label: "Payee" } }),
      col.accessor("memo", { header: "Memo", enableSorting: false, meta: { label: "Memo", className: "max-w-64 truncate" } }),
      col.accessor("debit", { header: "Debit", sortFn: "basic", meta: { align: "right", label: "Debit" }, cell: (c) => (c.getValue() ? <MoneyCell minor={c.getValue()} showCurrency={false} /> : "") }),
      col.accessor("credit", { header: "Credit", sortFn: "basic", meta: { align: "right", label: "Credit" }, cell: (c) => (c.getValue() ? <MoneyCell minor={c.getValue()} showCurrency={false} /> : "") }),
      col.accessor("balance", { header: "Balance", enableSorting: false, meta: { align: "right", label: "Balance" }, cell: (c) => <MoneyCell minor={c.getValue()} showCurrency={false} /> }),
    ] as KitColumn<RegisterRow>[];
  }, []);
  const table = useDataTable({ data: rows, columns, getRowId: (r) => r.id, pageSize: 50 });
  if (!account)
    return (
      <ScreenFrame>
        <PageHeader crumbs={[ACCOUNTING, { label: "Chart of accounts", href: "/app/chartofaccounts" }, { label: id }]} title="Account not found" />
      </ScreenFrame>
    );
  return (
    <ScreenFrame>
      <PageHeader
        crumbs={[ACCOUNTING, { label: "Chart of accounts", href: "/app/chartofaccounts" }, { label: "Account history" }]}
        title={`${account.id} · ${account.name}`}
        description={`${account.type}${account.currency ? ` · ${account.currency} account` : ""} · posted entries in PKR`}
        primary={
          <div className="text-right">
            <div className="text-xs text-muted-foreground">Ending balance</div>
            <div className="text-2xl font-bold tabular-nums">{money(naturalBalance(account, ledgerSum(S, account.id)))}</div>
          </div>
        }
      />
      <FilterBar
        onExport={() =>
          exportCsv(
            `crossy-account-${account.id}.csv`,
            ["Date", "Type", "No.", "Payee", "Memo", "Debit", "Credit", "Balance"],
            rows.map((r) => [r.date, r.type, r.number, r.party, r.memo, (r.debit / 100).toFixed(2), (r.credit / 100).toFixed(2), (r.balance / 100).toFixed(2)]),
          )
        }
        onPrint={printPage}
        settings={<ColumnSettings table={table} />}
      >
        <DateRangeChip value={range} onChange={setRange} />
      </FilterBar>
      <DataTable table={table} onRowClick={(r) => view(r.docId)} empty={<p className="text-muted-foreground">No posted entries in this account{range.preset !== "all" ? " for these dates" : ""}.</p>} />
    </ScreenFrame>
  );
}

// ── Journal entries ─────────────────────────────────────────────────────────────────────────

export function JournalScreen() {
  return (
    <WithData resources={["documents", "ledger", "allocations"]}>
      {(S) => (
        <TxnList
          S={S}
          crumbs={[ACCOUNTING, { label: "Journal entries" }]}
          title="Journal entries"
          description="Balanced debit and credit adjustments, and transfers between bank accounts."
          types={["Journal", "Transfer"]}
          partyLabel="Name"
          create={[
            { label: "New journal entry", type: "Journal" },
            { label: "Transfer", type: "Transfer" },
          ]}
        />
      )}
    </WithData>
  );
}
