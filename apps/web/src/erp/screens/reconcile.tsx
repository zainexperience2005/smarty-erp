"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Check, ChevronDown, Printer, Scale, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DataTable, MoneyCell, PageHeader, StatusBadge, kitColumns, useDataTable, useUnsavedChangesWarning, printPage, FilterBar } from "../kit";
import { DialogActions, InfoNote, SelectInput, TextInput, type Option } from "../kit/fields";
import { SimpleTable } from "../kit/simple-table";
import { useAction } from "../lib/api";
import { accountName, fmt, labelType, partyName, today } from "../lib/format";
import { columns as reconcileColumns, effect, reconcilable, summary, type Reconciliation } from "../lib/reconcile";
import type { Account, ErpData, LedgerLine } from "../lib/types";
import { useErpActions } from "../actions";
import { ConfirmAction } from "../dialogs/admin";
import { useUI } from "../ui/feedback";
import { exportCsv } from "./txn-list";
import { ScreenFrame, WithData } from "./screen";
import type { ScreenProps } from "../shell/screens";

const ACCOUNTING = { label: "Accounting", href: "/app/banking" };
const RECONCILE = { label: "Reconcile", href: "/app/reconcile" };
const RESOURCES = ["reconciliations", "ledger", "matches", "documents"] as const;

/** Ledger lines of an account already cleared by a finished reconciliation (other than `except`). */
function reconciledLines(S: ErpData, account: string, except?: string) {
  return new Set(S.reconciliations.filter((r) => r.account === account && r.status === "Reconciled" && r.id !== except).flatMap((r) => r.cleared));
}
const lastReconciled = (S: ErpData, account: string) =>
  S.reconciliations.filter((r) => r.account === account && r.status === "Reconciled").sort((a, b) => b.statement_date.localeCompare(a.statement_date))[0];
const who = (S: ErpData, id: string | null) => (!id ? "—" : id === S.currentUser.id ? "You" : "Team member");
const toInput = (n: number) => (n / 100).toFixed(2);

// ── Start page + history ────────────────────────────────────────────────────────────────────

export function ReconcileScreen() {
  return <WithData resources={[...RESOURCES]}>{(S) => <ReconcileStart S={S} />}</WithData>;
}

type HistoryRow = { r: Reconciliation; account: string; date: string; ending: number; finished: string; status: string; latest: boolean };

function ReconcileStart({ S }: { S: ErpData }) {
  const router = useRouter();
  const run = useAction();
  const { dialog, toast } = useUI();
  const owner = S.currentUser.isOwner;
  const accounts = S.accounts.filter((a) => a.active && reconcilable(a));
  const [account, setAccount] = useState(accounts[0]?.id ?? "");
  const [ending, setEnding] = useState("");
  const [date, setDate] = useState(today());
  const [busy, setBusy] = useState(false);
  const open = S.reconciliations.find((r) => r.account === account && r.status === "In progress");
  const last = account ? lastReconciled(S, account) : undefined;

  const start = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await run<{ id: string }>({ action: "reconcileStart", account, statement_date: date, ending });
      if (r) router.push(`/app/reconcile/${r.id}`);
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  const rows = useMemo<HistoryRow[]>(() => {
    const latest = new Map<string, string>();
    for (const r of S.reconciliations) if (r.status === "Reconciled" && !latest.has(r.account)) latest.set(r.account, r.id); // already sorted newest first per account
    return S.reconciliations.map((r) => ({
      r,
      account: accountName(S, r.account),
      date: r.statement_date,
      ending: r.ending,
      finished: r.finished ? r.finished.slice(0, 10) : "",
      status: r.status,
      latest: latest.get(r.account) === r.id && !S.reconciliations.some((x) => x.account === r.account && x.status === "In progress"),
    }));
  }, [S]);

  const cols = useMemo(() => {
    const col = kitColumns<HistoryRow>();
    return [
      col.accessor("account", { header: "Account", meta: { label: "Account" } }),
      col.accessor("date", { header: "Statement ending date", sortFn: "text", meta: { label: "Statement ending date" } }),
      col.accessor("ending", { header: "Ending balance", sortFn: "basic", meta: { align: "right", label: "Ending balance" }, cell: (c) => <MoneyCell minor={c.getValue()} showCurrency={false} /> }),
      col.accessor("finished", { header: "Reconciled on", sortFn: "text", meta: { label: "Reconciled on" }, cell: (c) => c.getValue() || "—" }),
      col.accessor("status", { header: "Status", meta: { label: "Status" }, cell: (c) => <StatusBadge status={c.getValue()} /> }),
      col.display({
        id: "action",
        header: () => <span className="block text-right">Action</span>,
        enableHiding: false,
        meta: { align: "right" },
        cell: ({ row }) => {
          const { r, latest } = row.original;
          const inProgress = r.status === "In progress";
          return (
            <span className="inline-flex items-center gap-0.5">
              <Button variant="ghost" size="sm" className="text-brand-dark" nativeButton={false} render={<Link href={`/app/reconcile/${r.id}`} />}>
                {inProgress ? "Resume" : "View report"}
              </Button>
              {(inProgress || (owner && latest)) && (
                <DropdownMenu>
                  <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`More actions for the ${r.statement_date} reconciliation`} />}>
                    <ChevronDown aria-hidden />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="min-w-44">
                    {inProgress ? (
                      <DropdownMenuItem variant="destructive" onClick={() => dialog("Discard reconciliation", <ConfirmAction destructive text={<p>Discard this reconciliation in progress? Your ticks are lost; no transactions change.</p>} action={{ action: "reconcileDiscard", id: r.id }} label="Discard" success="Reconciliation discarded" />, { size: "sm" })}>
                        Discard
                      </DropdownMenuItem>
                    ) : (
                      <DropdownMenuItem onClick={() => dialog("Undo reconciliation", <ConfirmAction text={<p>Undo the {r.statement_date} reconciliation of {accountName(S, r.account)}? It goes back to In progress with its ticks kept, so you can correct and finish it again.</p>} action={{ action: "reconcileUndo", id: r.id }} label="Undo reconciliation" success="Reconciliation reopened" />, { size: "sm" })}>
                        Undo
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </span>
          );
        },
      }),
    ];
  }, [S, dialog, owner]);
  const table = useDataTable({ data: rows, columns: cols, getRowId: (r) => r.r.id, pageSize: 25 });

  return (
    <ScreenFrame>
      <PageHeader crumbs={[ACCOUNTING, { label: "Reconcile" }]} title="Reconcile" description="Check your books against your bank or credit card statement: tick each transaction that appears on it until the difference is zero." />
      <FilterBar onPrint={printPage} />
      <section className="rounded-xl border bg-card p-4 md:p-5" aria-labelledby="reconcile-start" data-print="hide">
        <h2 id="reconcile-start" className="mb-4 text-base font-semibold">
          Which account do you want to reconcile?
        </h2>
        {accounts.length ? (
          <form onSubmit={start} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:items-end">
            <SelectInput label="Account" options={accounts.map((a): Option => [a.id, `${a.name}${a.type === "Bank" ? "" : " · Credit card"}`])} value={account} onChange={(e) => setAccount(e.target.value)} />
            <TextInput label="Beginning balance" value={fmt(last?.ending ?? 0)} readOnly disabled hint={last ? `Ending balance of the ${last.statement_date} statement` : "First reconciliation of this account"} />
            {open ? (
              <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
                <p className="text-sm text-muted-foreground">A reconciliation to {open.statement_date} is in progress.</p>
                <Button nativeButton={false} render={<Link href={`/app/reconcile/${open.id}`} />}>
                  Resume reconciling
                </Button>
              </div>
            ) : (
              <>
                <TextInput label="Ending balance" type="number" step="0.01" required value={ending} onChange={(e) => setEnding(e.target.value)} hint="From your statement" />
                <TextInput label="Ending date" type="date" required value={date} min={last?.statement_date} onChange={(e) => setDate(e.target.value)} />
                <div className="sm:col-span-2 lg:col-span-4">
                  <Button type="submit" size="lg" disabled={busy || !account}>
                    {busy ? "Starting…" : "Start reconciling"}
                  </Button>
                </div>
              </>
            )}
          </form>
        ) : (
          <InfoNote>
            Add a PKR bank or credit card account in the <Link href="/app/chartofaccounts" className="underline">Chart of accounts</Link> to reconcile it.
          </InfoNote>
        )}
      </section>
      <h2 className="text-lg font-semibold">History by account</h2>
      <DataTable
        table={table}
        empty={
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Scale />
              </EmptyMedia>
              <EmptyTitle>No reconciliations yet</EmptyTitle>
              <EmptyDescription>Finished reconciliations and their reports appear here.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        }
      />
    </ScreenFrame>
  );
}

// ── Working page / report ───────────────────────────────────────────────────────────────────

export function ReconcileDetailScreen({ params }: ScreenProps) {
  return (
    <WithData resources={[...RESOURCES]}>
      {(S) => {
        const r = S.reconciliations.find((x) => x.id === params.id);
        const account = r && S.accounts.find((a) => a.id === r.account);
        if (!r || !account)
          return (
            <ScreenFrame>
              <PageHeader crumbs={[ACCOUNTING, RECONCILE]} title="Reconciliation not found" description={<Link href="/app/reconcile" className="text-brand-dark underline">Back to Reconcile</Link>} />
            </ScreenFrame>
          );
        // key: a finished/undone/edited reconciliation starts from the saved ticks.
        return r.status === "In progress" ? <Workspace key={`${r.id}:${r.cleared.join()}:${r.ending}:${r.statement_date}`} S={S} r={r} account={account} /> : <Report S={S} r={r} account={account} />;
      }}
    </WithData>
  );
}

type Line = LedgerLine & { effect: number; type: string; number: string; payee: string; memo: string; docId: string };

function lineDetails(S: ErpData, account: Account, lines: LedgerLine[]): Line[] {
  return lines.map((l) => {
    const d = S.documents.find((x) => x.id === l.document);
    return {
      ...l,
      effect: effect(account, l),
      type: d ? labelType(d.type) : "",
      number: d?.number ?? "",
      payee: d?.party ? partyName(S, d.party) : "",
      memo: d?.data.description || d?.data.memo || "",
      docId: d?.id ?? l.document,
    };
  });
}

function Workspace({ S, r, account }: { S: ErpData; r: Reconciliation; account: Account }) {
  const run = useAction();
  const router = useRouter();
  const { dialog, toast } = useUI();
  const { view } = useErpActions();
  const labels = reconcileColumns(account);
  const [cleared, setCleared] = useState(() => new Set(r.cleared));
  const [tab, setTab] = useState<"decrease" | "increase" | "all">("all");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<"" | "save" | "finish">("");
  const dirty = cleared.size !== r.cleared.length || r.cleared.some((id) => !cleared.has(id));
  useUnsavedChangesWarning(dirty);

  const done = useMemo(() => reconciledLines(S, account.id, r.id), [S, account.id, r.id]);
  const lines = useMemo(
    () =>
      lineDetails(S, account, S.ledger.filter((l) => l.account === account.id && l.date <= r.statement_date && !done.has(l.id))).sort(
        (a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number),
      ),
    [S, account, r.statement_date, done],
  );
  const totals = summary(account, r, lines.filter((l) => cleared.has(l.id)));
  const query = q.trim().toLowerCase();
  const visible = lines.filter(
    (l) =>
      (tab === "all" || (tab === "decrease" ? l.effect < 0 : l.effect >= 0)) &&
      (!query || [l.date, l.type, l.number, l.payee, l.memo, fmt(Math.abs(l.effect))].join(" ").toLowerCase().includes(query)),
  );
  const allVisible = visible.length > 0 && visible.every((l) => cleared.has(l.id));
  const toggle = (ids: string[], on: boolean) =>
    setCleared((s) => {
      const next = new Set(s);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  const submit = async (action: "reconcileSave" | "reconcileFinish", extra: Record<string, unknown> = {}) => {
    setBusy(action === "reconcileSave" ? "save" : "finish");
    try {
      const res = await run({ action, id: r.id, cleared: [...cleared], ...extra });
      if (res) {
        toast(action === "reconcileFinish" ? "Reconciliation finished" : "Saved for later", "success");
        if (action === "reconcileSave" && !Object.keys(extra).length) router.push("/app/reconcile");
      }
      return res;
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setBusy("");
    }
  };

  const editInfo = () =>
    dialog(
      "Edit statement info",
      <EditInfo
        r={r}
        onSave={async (v) => {
          const res = await submit("reconcileSave", v);
          return !!res;
        }}
      />,
      { size: "sm" },
    );

  return (
    <ScreenFrame wide>
      <PageHeader
        crumbs={[ACCOUNTING, RECONCILE, { label: account.name }]}
        title={`Reconcile ${account.name}`}
        description={`Statement ending date ${r.statement_date}`}
        actions={
          <>
            <Button variant="outline" size="lg" onClick={editInfo}>
              Edit info
            </Button>
            <Button variant="outline" size="lg" disabled={!!busy} onClick={() => submit("reconcileSave")}>
              {busy === "save" ? "Saving…" : "Save for later"}
            </Button>
          </>
        }
        primary={
          <Button size="lg" disabled={!!busy || totals.difference !== 0} onClick={() => submit("reconcileFinish")} title={totals.difference !== 0 ? "The difference must be 0.00" : undefined}>
            {busy === "finish" ? "Finishing…" : "Finish now"}
          </Button>
        }
      />

      <section className="grid gap-4 md:grid-cols-3" aria-label="Reconciliation summary">
        <div className="flex flex-col gap-1 rounded-xl border bg-card p-5 shadow-card">
          <span className="text-[13px] font-medium text-muted-foreground">Statement ending balance</span>
          <span className="text-2xl font-bold tracking-tight tabular-nums">{fmt(r.ending)}</span>
          <span className="text-xs text-muted-foreground">Beginning {fmt(r.beginning)}</span>
        </div>
        <div className="flex flex-col gap-1 rounded-xl border bg-card p-5 shadow-card">
          <span className="text-[13px] font-medium text-muted-foreground">Cleared balance</span>
          <span className="text-2xl font-bold tracking-tight tabular-nums">{fmt(totals.clearedBalance)}</span>
          <span className="text-xs text-muted-foreground">
            {totals.increaseCount} {labels.increase.toLowerCase()} {fmt(totals.increase)} · {totals.decreaseCount} {labels.decrease.toLowerCase()} {fmt(totals.decrease)}
          </span>
        </div>
        <div className={cn("flex items-center justify-between gap-3 rounded-xl border p-5 shadow-card", totals.difference === 0 ? "border-success/30 bg-success-soft" : "bg-card")}>
          <div className="flex flex-col gap-1">
            <span className={cn("text-[13px] font-medium", totals.difference === 0 ? "text-success" : "text-muted-foreground")}>Difference</span>
            <span className={cn("text-2xl font-bold tracking-tight tabular-nums", totals.difference === 0 ? "text-success" : "text-destructive")} aria-live="polite">
              {fmt(totals.difference)}
            </span>
          </div>
          {totals.difference === 0 && (
            <span className="flex size-9 items-center justify-center rounded-full bg-success text-white" aria-hidden>
              <Check className="size-5" />
            </span>
          )}
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
          <TabsList variant="line">
            <TabsTrigger value="decrease">{labels.decrease}</TabsTrigger>
            <TabsTrigger value="increase">{labels.increase}</TabsTrigger>
            <TabsTrigger value="all">All</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input aria-label="Search transactions" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} className="w-44 pl-8 sm:w-56" />
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border bg-card shadow-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <Checkbox aria-label="Tick all shown transactions" checked={allVisible} onCheckedChange={(v) => toggle(visible.map((l) => l.id), !!v)} disabled={!visible.length} />
              </TableHead>
              <TableHead>Date</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Ref no.</TableHead>
              <TableHead>Payee</TableHead>
              <TableHead>Memo</TableHead>
              <TableHead className="text-right">{labels.decrease.replace(/s$/, "")}</TableHead>
              <TableHead className="text-right">{labels.increase.replace(/s$/, "")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.map((l) => {
              const on = cleared.has(l.id);
              return (
                <TableRow key={l.id} data-state={on ? "selected" : undefined} className="cursor-pointer" onClick={() => toggle([l.id], !on)}>
                  <TableCell onClick={(e) => e.stopPropagation()}>
                    <Checkbox aria-label={`Cleared: ${l.number} ${l.date}`} checked={on} onCheckedChange={(v) => toggle([l.id], !!v)} />
                  </TableCell>
                  <TableCell className="tabular-nums">{l.date}</TableCell>
                  <TableCell>{l.type}</TableCell>
                  <TableCell>
                    <button
                      type="button"
                      className="text-brand-dark hover:underline"
                      onClick={(e) => {
                        e.stopPropagation();
                        view(l.docId);
                      }}
                    >
                      {l.number}
                    </button>
                  </TableCell>
                  <TableCell>{l.payee}</TableCell>
                  <TableCell className="max-w-72 truncate">{l.memo}</TableCell>
                  <TableCell className="text-right">{l.effect < 0 ? <MoneyCell minor={-l.effect} showCurrency={false} /> : ""}</TableCell>
                  <TableCell className="text-right">{l.effect >= 0 ? <MoneyCell minor={l.effect} showCurrency={false} /> : ""}</TableCell>
                </TableRow>
              );
            })}
            {!visible.length && (
              <TableRow>
                <TableCell colSpan={8} className="py-10 text-center text-muted-foreground">
                  {lines.length ? "No transactions match." : `No transactions in ${account.name} up to ${r.statement_date} are waiting to be reconciled.`}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      <p className="text-xs text-muted-foreground">
        Lists every transaction in this account dated on or before the statement ending date that is not in an earlier reconciliation. Lines matched to imported bank lines were ticked for you.
      </p>
    </ScreenFrame>
  );
}

function Stat({ label, value, bare }: { label: string; value: number; bare?: boolean }) {
  return (
    <div className={cn("flex flex-col", !bare && "justify-center bg-card p-4")}>
      <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{label}</span>
      <span className={cn("font-semibold tabular-nums", bare ? "text-base" : "text-2xl")}>{fmt(value)}</span>
    </div>
  );
}

function EditInfo({ r, onSave }: { r: Reconciliation; onSave: (v: { ending: string; statement_date: string }) => Promise<boolean> }) {
  const { close } = useUI();
  const [ending, setEnding] = useState(toInput(r.ending));
  const [date, setDate] = useState(r.statement_date);
  const [busy, setBusy] = useState(false);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const ok = await onSave({ ending, statement_date: date });
        setBusy(false);
        if (ok) close();
      }}
    >
      <div className="grid gap-4">
        <TextInput label="Ending balance" type="number" step="0.01" required value={ending} onChange={(e) => setEnding(e.target.value)} />
        <TextInput label="Ending date" type="date" required value={date} onChange={(e) => setDate(e.target.value)} hint="Ticked transactions after a new, earlier date must be unticked first." />
      </div>
      <DialogActions busy={busy} submitLabel="Save" />
    </form>
  );
}

function Report({ S, r, account }: { S: ErpData; r: Reconciliation; account: Account }) {
  const { dialog } = useUI();
  const { view } = useErpActions();
  const labels = reconcileColumns(account);
  const cleared = useMemo(() => new Set(r.cleared), [r.cleared]);
  // Earlier reconciliations: those finished for an earlier statement (they are already in the beginning balance).
  const earlier = useMemo(
    () => new Set(S.reconciliations.filter((x) => x.account === r.account && x.status === "Reconciled" && x.id !== r.id && x.statement_date < r.statement_date).flatMap((x) => x.cleared)),
    [S.reconciliations, r],
  );
  const all = useMemo(() => lineDetails(S, account, S.ledger.filter((l) => l.account === account.id)), [S, account]);
  const clearedLines = all.filter((l) => cleared.has(l.id)).sort((a, b) => a.date.localeCompare(b.date));
  const uncleared = all.filter((l) => l.date <= r.statement_date && !cleared.has(l.id) && !earlier.has(l.id)).sort((a, b) => a.date.localeCompare(b.date));
  const totals = summary(account, r, clearedLines);
  const unclearedTotal = uncleared.reduce((s, l) => s + l.effect, 0);
  const register = all.filter((l) => l.date <= r.statement_date).reduce((s, l) => s + l.effect, 0);
  const latest = !S.reconciliations.some((x) => x.account === r.account && x.id !== r.id && (x.status === "In progress" || x.statement_date > r.statement_date));
  const rows = (ls: Line[]) => ls.map((l) => [l.date, l.type, <button key="n" type="button" className="text-brand-dark hover:underline print:text-foreground" onClick={() => view(l.docId)}>{l.number}</button>, l.payee, l.memo, fmt(l.effect)]);
  const cols = ["Date", "Type", "Ref no.", "Payee", "Memo", { label: "Amount", align: "right" as const }];

  return (
    <ScreenFrame>
      <PageHeader
        crumbs={[ACCOUNTING, RECONCILE, { label: "Reconciliation report" }]}
        title="Reconciliation report"
        description={`${account.name} · statement ending ${r.statement_date} · reconciled on ${r.finished?.slice(0, 10) ?? "—"} by ${who(S, r.finisher)}`}
        actions={
          <>
            {S.currentUser.isOwner && latest && (
              <Button variant="outline" size="lg" onClick={() => dialog("Undo reconciliation", <ConfirmAction text={<p>Reopen this reconciliation? It goes back to In progress with its ticks kept.</p>} action={{ action: "reconcileUndo", id: r.id }} label="Undo reconciliation" success="Reconciliation reopened" />, { size: "sm" })}>
                Undo
              </Button>
            )}
            <Button
              variant="outline"
              size="lg"
              onClick={() =>
                exportCsv(
                  `crossy-reconciliation-${account.id}-${r.statement_date}.csv`,
                  ["Section", "Date", "Type", "Ref no.", "Payee", "Memo", "Amount"],
                  [...clearedLines.map((l) => ["Cleared", l.date, l.type, l.number, l.payee, l.memo, (l.effect / 100).toFixed(2)]), ...uncleared.map((l) => ["Uncleared", l.date, l.type, l.number, l.payee, l.memo, (l.effect / 100).toFixed(2)])],
                )
              }
            >
              Export CSV
            </Button>
          </>
        }
        primary={
          <Button size="lg" onClick={printPage}>
            <Printer aria-hidden /> Print
          </Button>
        }
      />
      <section className="rounded-xl border bg-card">
        <header className="border-b px-4 py-5 text-center">
          <p className="text-sm text-muted-foreground">{S.config.name || "Smarty ERP"}</p>
          <h2 className="text-xl font-bold">{account.name}, period ending {r.statement_date}</h2>
          <p className="text-sm text-muted-foreground">Reconciliation report · PKR</p>
        </header>
        <div className="p-4">
          <h3 className="mb-2 font-semibold">Summary</h3>
          <SimpleTable
            dense
            cols={["", { label: "PKR", align: "right" }]}
            rows={[
              ["Statement beginning balance", fmt(r.beginning)],
              [`${labels.decrease} cleared (${totals.decreaseCount})`, fmt(-totals.decrease)],
              [`${labels.increase} cleared (${totals.increaseCount})`, fmt(totals.increase)],
              [<strong key="e">Statement ending balance</strong>, <strong key="ev">{fmt(r.ending)}</strong>],
              [`Uncleared transactions as of ${r.statement_date} (${uncleared.length})`, fmt(unclearedTotal)],
              [<strong key="r">Register balance as of {r.statement_date}</strong>, <strong key="rv">{fmt(register)}</strong>],
            ]}
          />
        </div>
        <div className="flex flex-col gap-5 p-4 pt-0">
          <div>
            <h3 className="mb-2 font-semibold">Cleared transactions</h3>
            <SimpleTable dense cols={cols} rows={rows(clearedLines)} empty="Nothing was cleared in this reconciliation." />
          </div>
          <div>
            <h3 className="mb-2 font-semibold">Uncleared transactions as of {r.statement_date}</h3>
            <SimpleTable dense cols={cols} rows={rows(uncleared)} empty="No uncleared transactions." />
          </div>
        </div>
      </section>
    </ScreenFrame>
  );
}
