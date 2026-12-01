"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState, type ReactNode } from "react";
import { Download, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { postAction, useErp } from "../lib/api";
import { download, fmt, labelType, today } from "../lib/format";
import type { ErpData, Resource } from "../lib/types";
import { useMutate, useUI } from "../ui/feedback";
import { ColumnSettings, DataTable, DateRangeChip, FilterBar, PageHeader, inRange, kitColumns, useDataTable, type DateRange, type KitColumn, printPage } from "../kit";
import { InfoNote, SelectInput, TextInput } from "../kit/fields";
import { DetailGrid, SectionTitle, SimpleTable } from "../kit/simple-table";
import { PeriodForm, RatesTable } from "../dialogs/lists";
import { bankTemplate } from "../dialogs/banking";
import { ConfirmAction, DemoCleanupForm, DemoDataForm, PurchaseJVResetForm } from "../dialogs/admin";
import { DemoGuide } from "../dialogs/help";
import { AppsSettings } from "./apps-settings";
import { InvoiceStyleForm } from "./invoice-style";
import { CompanyDetailsForm } from "./company-details";
import { ScreenFrame, WithData } from "./screen";
import { exportCsv } from "./txn-list";
import { useUsers, when, type LoginEvent } from "./users";

const TABS = [
  { id: "company", label: "Company" },
  { id: "accounting", label: "Accounting" },
  { id: "currencies", label: "Currencies" },
  { id: "apps", label: "Apps" },
  { id: "tools", label: "Tools" },
  { id: "audit-log", label: "Audit log" },
] as const;
type Tab = (typeof TABS)[number]["id"];

const RESOURCES: Record<Tab, Resource[]> = {
  company: [],
  accounting: ["periods"],
  currencies: [],
  apps: [],
  tools: ["deletedDocuments"],
  "audit-log": ["audit", "documents"],
};

/** /app/settings/<tab> — QBO "Account and settings" with a tab per area (CLAUDE.md §4). */
export function SettingsScreen({ tab }: { tab: Tab }) {
  return (
    <ScreenFrame className={tab === "audit-log" ? undefined : "max-w-5xl"}>
      <PageHeader crumbs={[{ label: "Settings", href: "/app/settings/company" }, { label: TABS.find((t) => t.id === tab)!.label }]} title={tab === "audit-log" ? "Audit log" : "Account and settings"} />
      <nav aria-label="Settings sections" className="-mx-1 flex gap-1 overflow-x-auto border-b px-1">
        {TABS.map((t) => (
          <Link
            key={t.id}
            href={`/app/settings/${t.id}`}
            aria-current={t.id === tab ? "page" : undefined}
            className={cn(
              "-mb-px shrink-0 border-b-2 px-3 py-2 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring",
              t.id === tab ? "border-primary font-semibold text-primary" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      <WithData resources={RESOURCES[tab]} skeleton={<div className="h-64 animate-pulse rounded-xl bg-muted" aria-busy="true" />}>
        {(S) => (tab === "company" ? <Company S={S} /> : tab === "accounting" ? <Accounting S={S} /> : tab === "currencies" ? <Currencies /> : tab === "apps" ? <AppsSettings S={S} /> : tab === "audit-log" ? <AuditLog S={S} /> : <Tools S={S} />)}
      </WithData>
    </ScreenFrame>
  );
}

function Panel({ title, description, children, id }: { title: string; description?: ReactNode; children: ReactNode; id?: string }) {
  return (
    <section id={id} className="scroll-mt-20 rounded-xl border bg-card p-5 shadow-card md:p-6">
      <SectionTitle>{title}</SectionTitle>
      {description && <p className="-mt-1 mb-4 text-sm text-muted-foreground">{description}</p>}
      {children}
    </section>
  );
}

function Company({ S }: { S: ErpData }) {
  const owner = S.currentUser.isOwner;
  return (
    <div className="grid items-start gap-5 xl:grid-cols-2">
      <Panel title="Company">
        <DetailGrid
          items={[
            ["Company name", S.config.name || "Smarty ERP"],
            ["Country", "Pakistan"],
            ["Home currency", "PKR"],
            ["Financial year", "July – June"],
            ["Mode", S.config.testMode ? "Testing release" : "Live"],
            ["Address", <span key="a" className="whitespace-pre-line">{S.config.profile?.address || "—"}</span>],
            ["Phone", S.config.profile?.phone],
            ["Email", S.config.profile?.email],
            ["NTN", S.config.profile?.ntn],
            ["STRN", S.config.profile?.strn],
          ]}
        />
      </Panel>
      {owner && (
        <Panel title="Company details" description="Printed on invoices, orders, receipts and statements.">
          <CompanyDetailsForm initial={S.config.profile} />
        </Panel>
      )}
      {owner && <Panel title="Invoice style"><InvoiceStyleForm initial={S.config.invoiceStyle} /></Panel>}
      <Panel title="Your access">
        <p className="text-sm">
          {S.currentUser.name} · {S.currentUser.email} · <strong>{S.currentUser.role ? { ceo: "CEO", accountant: "Chartered Accountant", admin: "Admin", member: "Member" }[S.currentUser.role] : owner ? "Owner" : "Member"}</strong>
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          People sign in with the Google account the CEO or an admin added. Members create and post transactions; the CEO, Chartered Accountants and Admins also approve, delete, restore and run admin tools.{" "}
          {owner ? (
            <Link href="/app/users" className="text-brand-dark hover:underline">
              Users
            </Link>
          ) : (
            "Ask an owner to change your access."
          )}
        </p>
      </Panel>
      <LoginActivity />
      {S.config.testMode && (
        <InfoNote tone="warn">
          Testing release: extra staff roles, tax rules, automatic FX gains and losses, attachments, quantity controls and grouped reconciliation are not available yet. Fictional
          data is marked DEMO in numbers and names.
        </InfoNote>
      )}
    </div>
  );
}

/** Your recent sign-ins: how, which device, where. */
function LoginActivity() {
  const q = useQuery({
    queryKey: ["login-activity"],
    queryFn: async (): Promise<LoginEvent[]> => {
      const res = await fetch("/api/account/activity", { cache: "no-store" });
      if (!res.ok) throw new Error("Could not load login activity");
      return res.json();
    },
  });
  return (
    <Panel id="login-activity" title="Your login activity" description="Recent sign-ins to your account. A sign-in from a new device or country also sends you a notification.">
      {q.error ? (
        <InfoNote tone="warn">{(q.error as Error).message}</InfoNote>
      ) : (
        <SimpleTable
          dense
          loading={q.isPending}
          cols={["When", "Method", "Device", "Location", "IP address"]}
          rows={(q.data ?? []).map((e) => [when(e.created), e.methodLabel, e.device, e.place, e.ip ?? "—"])}
          empty="No sign-ins recorded yet."
        />
      )}
    </Panel>
  );
}

function Accounting({ S }: { S: ErpData }) {
  const mutate = useMutate();
  const { dialog } = useUI();
  const owner = S.currentUser.isOwner;
  return (
    <div className="flex flex-col gap-5">
      <Panel title="Reporting basis" description="The ledger always keeps accrual entries. Cash preference opens the bank and cash movement report without changing accounting history.">
        <NativeSelect aria-label="Reporting basis" value={S.config.basis} onChange={(e) => mutate({ action: "settings", basis: e.target.value }, { success: `Reporting basis set to ${e.target.value}` })}>
          <NativeSelectOption value="Accrual">Accrual</NativeSelectOption>
          <NativeSelectOption value="Cash">Cash</NativeSelectOption>
        </NativeSelect>
      </Panel>
      <Panel
        title="Approval workflow"
        description={
          S.config.approvals
            ? "On: each transaction is saved as a draft, submitted, approved by an owner and then posted."
            : "Off: one person runs the ERP. Saving a transaction approves it and financial entries post to the ledger immediately. Correct posted entries with Reverse."
        }
      >
        {owner ? (
          <NativeSelect
            aria-label="Approval workflow"
            value={S.config.approvals ? "on" : "off"}
            onChange={(e) =>
              mutate({ action: "settings", approvals: e.target.value === "on" }, { success: e.target.value === "on" ? "Approval workflow turned on" : "Transactions now post when saved" })
            }
          >
            <NativeSelectOption value="off">Off — saving posts directly</NativeSelectOption>
            <NativeSelectOption value="on">On — submit, approve, post</NativeSelectOption>
          </NativeSelect>
        ) : (
          <p className="text-sm font-medium">{S.config.approvals ? "On" : "Off — saving posts directly"}</p>
        )}
      </Panel>
      <Panel title="Accounting periods" description="Close a month to stop postings dated in it. Complete your closing checks first.">
        <Button variant="outline" className="mb-3" onClick={() => dialog("Close or reopen a month", <PeriodForm />, { size: "sm" })}>
          Close or reopen a month
        </Button>
        <SimpleTable dense cols={["Month", "Status"]} rows={S.periods.map((p) => [p.month, p.closed ? "Closed" : "Open"])} empty="All months are open." />
      </Panel>
    </div>
  );
}

function Currencies() {
  const mutate = useMutate();
  const { S } = useErp();
  return (
    <div className="flex flex-col gap-5">
      <Panel title="Exchange rates" description="PKR per 1 unit. Bills in USD or AED use the latest rate effective on or before the bill date; saved bills keep their rate.">
        <form
          className="grid gap-3 sm:grid-cols-[10rem_12rem_1fr_auto] sm:items-end"
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const v = Object.fromEntries(new FormData(form)) as Record<string, string>;
            if (await mutate({ action: "exchangeRate", ...v }, { keepOpen: true, success: `${v.currency} rate saved` })) form.reset();
          }}
        >
          <SelectInput label="Currency" name="currency" options={["USD", "AED"]} />
          <TextInput label="Effective from" name="date" type="date" defaultValue={today()} required />
          <TextInput label="PKR per 1 unit" name="rate" required placeholder="e.g. 278.500000" inputMode="decimal" />
          <Button type="submit" size="lg">
            Add rate
          </Button>
        </form>
        <RatesTable S={S} />
      </Panel>
    </div>
  );
}

function Tools({ S }: { S: ErpData }) {
  const loadDemoCredits = useMutate();
  const { dialog, toast } = useUI();
  const mutate = useMutate();
  const owner = S.currentUser.isOwner;
  const backup = async () => {
    try {
      await postAction({ action: "export" });
      const resources = ["core", "items", "documents", "deletedDocuments", "ledger", "allocations", "budgets", "statements", "matches", "bankCategories", "bankRules", "reconciliations", "recurring", "attachments", "leads", "opportunities", "customerAgreements", "appointments", "customReports", "cashPlan", "projects", "employees", "timeActivities", "mileage", "stockAdjustments", "periods", "audit"];
      const parts = await Promise.all(resources.map((r) => fetch("/api/erp?r=" + r, { cache: "no-store" }).then((x) => x.json())));
      const all = Object.fromEntries(resources.map((r, i) => [r, parts[i]]));
      download("crossy-erp-backup-" + today() + ".json", JSON.stringify({ ...all.core, ...all, core: undefined, exportedAt: new Date().toISOString() }, null, 2));
      toast("Backup downloaded. Keep it safe; Neon point-in-time restore is your main recovery.", "success");
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };
  return (
    <div className="flex flex-col gap-5">
      {owner && (
        <Panel title="Reclassify transactions" description="Move posted income or expense lines to a different account in bulk.">
          <Button variant="outline" nativeButton={false} render={<Link href="/app/reclassify" />}>Open reclassification</Button>
        </Panel>
      )}
      <Panel title="Export data" description="Download everything (company, transactions, ledger, bank lines, budgets, audit) as one JSON file.">
        <div className="flex flex-wrap gap-2">
          <Button onClick={backup}>
            <Download aria-hidden /> Download data backup
          </Button>
          <Button variant="outline" onClick={bankTemplate}>
            Bank CSV template
          </Button>
        </div>
      </Panel>

      <Panel title="Demo data" description="Fictional DEMO- records for testing every screen. Remove them before going live.">
        <div className="flex flex-wrap gap-2">
          {S.config.demoActive ? (
            <Button variant="outline" onClick={() => dialog("Remove demo data", <DemoCleanupForm />)}>
              Remove demo data
            </Button>
          ) : null}
          {owner && S.config.testMode && S.config.demoActive && (
            <Button variant="outline" onClick={() => void loadDemoCredits(
              { action: "demoBankCredits", date: today() },
              { keepOpen: true, success: "Demo bank credits are ready under Bank transactions" },
            )}>
              Load demo bank credits
            </Button>
          )}
          {!S.config.demoActive && S.config.demoArchive && (
            <Button
              variant="outline"
              onClick={() =>
                dialog(
                  "Restore removed demo data",
                  <ConfirmAction
                    text={<p>Restores the archived demo transactions and their original ledger entries. Fictional balances appear in reports again.</p>}
                    action={{ action: "demoRestore" }}
                    label="Restore demo data"
                    success="Demo data restored"
                  />,
                  { size: "sm" },
                )
              }
            >
              Restore archived demo data
            </Button>
          )}
          {!S.config.demoActive && (
            <Button variant="outline" onClick={() => dialog("Generate fresh demo data", <DemoDataForm fresh />)}>
              Generate fresh demo data
            </Button>
          )}
          <Button variant="ghost" onClick={() => dialog("Demo testing guide", <DemoGuide />)}>
            Demo testing guide
          </Button>
        </div>
      </Panel>

      {owner && (
        <Panel title="Deleted entries" description="Transactions moved out of the lists. Restoring brings one back as a draft.">
          <SimpleTable
            dense
            cols={["No.", "Type", "Date", { label: "Amount", align: "right" }, ""]}
            rows={S.deletedDocuments.map((d) => [
              d.number,
              labelType(d.type),
              d.date,
              `${d.currency} ${fmt(d.amount)}`,
              <Button key="r" size="sm" variant="ghost" className="text-brand-dark" onClick={() => mutate({ action: "restoreDocument", id: d.id }, { success: `${d.number} restored as a draft` })}>
                Restore as draft
              </Button>,
            ])}
            empty="No deleted entries."
          />
        </Panel>
      )}

      {owner && S.config.testMode && (
        <Panel title="Testing reset" description="Clears every purchase-cycle transaction and journal entry (recoverable).">
          <div className="flex flex-wrap gap-2">
            <Button variant="destructive" onClick={() => dialog("Clear purchase and journal entries", <PurchaseJVResetForm />)}>
              Clear purchase and journal entries
            </Button>
            {S.config.purchaseJVArchive && (
              <Button
                variant="outline"
                onClick={() =>
                  dialog(
                    "Restore purchase and journal archive",
                    <ConfirmAction
                      text={<p>Restores the archived entries and their original ledger effects. Restoring stops if record identifiers conflict with newer entries.</p>}
                      action={{ action: "purchaseJVRestore" }}
                      label="Restore archive"
                      success="Archive restored"
                    />,
                    { size: "sm" },
                  )
                }
              >
                Restore archive
              </Button>
            )}
          </div>
        </Panel>
      )}
    </div>
  );
}

// ── Audit log ──────────────────────────────────────────────────────────────────────────────────

type AuditRow = { id: string; created: string; who: string; action: string; record: string; detail: string };

function AuditLog({ S }: { S: ErpData }) {
  const users = useUsers(S.currentUser.isOwner);
  const [q, setQ] = useState("");
  const [range, setRange] = useState<DateRange>({ preset: "all" });
  const names = useMemo(() => new Map((users.data?.users ?? []).map((u) => [u.id, u.name || u.email])), [users.data]);
  const rows = useMemo<AuditRow[]>(() => {
    const query = q.trim().toLowerCase();
    return S.audit
      .map((a) => {
        const doc = a.record ? S.documents.find((d) => d.id === a.record) : undefined;
        const party = !doc && a.record ? S.parties.find((p) => p.id === a.record) : undefined;
        return {
          id: a.id,
          created: a.created,
          who: a.actor === S.currentUser.id ? "You" : (names.get(a.actor) ?? a.actor),
          action: a.action,
          record: doc ? `${labelType(doc.type)} ${doc.number}` : party ? `${party.type} ${party.name}` : (a.record ?? ""),
          detail: a.detail ?? "",
        };
      })
      .filter((r) => inRange(r.created.slice(0, 10), range) && (!query || `${r.who} ${r.action} ${r.record} ${r.detail}`.toLowerCase().includes(query)));
  }, [S, q, range, names]);
  const columns = useMemo(() => {
    const col = kitColumns<AuditRow>();
    return [
      col.accessor("created", { header: "Date changed", sortFn: "text", meta: { label: "Date", className: "w-44" }, cell: (c) => when(c.getValue()) }),
      col.accessor("who", { header: "User", meta: { label: "User" } }),
      col.accessor("action", { header: "Event", meta: { label: "Event" } }),
      col.accessor("record", { header: "Record", meta: { label: "Record", className: "max-w-56 truncate" }, cell: (c) => <span title={c.getValue()}>{c.getValue()}</span> }),
      col.accessor("detail", { header: "Detail", enableSorting: false, meta: { label: "Detail", className: "max-w-96 truncate" }, cell: (c) => <span title={c.getValue()}>{c.getValue()}</span> }),
    ] as KitColumn<AuditRow>[];
  }, []);
  const table = useDataTable({ data: rows, columns, getRowId: (r) => r.id, pageSize: 50 });
  return (
    <>
      <p className="text-sm text-muted-foreground">Review who changed what and when. Search, filter, or export the latest 500 recorded events.</p>
      <FilterBar
        onExport={() => exportCsv("crossy-audit-log.csv", ["When", "User", "Event", "Record", "Detail"], rows.map((r) => [r.created, r.who, r.action, r.record, r.detail]))}
        onPrint={printPage}
        settings={<ColumnSettings table={table} />}
      >
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input aria-label="Search the audit log" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} className="w-52 pl-8 sm:w-64" />
        </div>
        <DateRangeChip value={range} onChange={setRange} />
      </FilterBar>
      <DataTable table={table} empty={<p className="text-muted-foreground">No audit entries{range.preset !== "all" || q ? " match" : " yet"}.</p>} />
    </>
  );
}
