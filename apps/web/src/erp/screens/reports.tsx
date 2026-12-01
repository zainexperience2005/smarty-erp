"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Fragment, useMemo, useState } from "react";
import { EllipsisVertical, FileDown, Save, Search, SlidersHorizontal, Sparkles, Star } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fmt, today } from "../lib/format";
import type { ErpData } from "../lib/types";
import { useErpActions } from "../actions";
import { useMutate, useUI } from "../ui/feedback";
import { DateRangeChip, FilterBar, FilterSelect, PageHeader, PrintedBy, resolveRange, type DateRange, printPage } from "../kit";
import { DialogForm, SelectInput, TextInput } from "../kit/fields";
import { filterRows, type CustomReport, type CustomReportSettings } from "../lib/custom-reports";
import { REPORTS, SECTIONS, reportBySlug, type ReportDef, type ReportResult } from "../reports/reports";
import { ScreenFrame, WithData } from "./screen";
import { exportCsv } from "./txn-list";
import type { ScreenProps } from "../shell/screens";
import { useAssistant } from "../assistant/assistant-panel";

const REPORTS_CRUMB = { label: "Reports", href: "/app/reports" };
/** Reports that print on A4 landscape (wide comparisons and ledgers); any report with more than 7 columns does too. */
const LANDSCAPE_REPORTS = new Set(["profit-and-loss-by-month", "profit-and-loss-comparison", "balance-sheet-comparison", "general-ledger", "transaction-list-by-date"]);

// ── Favourites (per user, stored server-side in /api/preferences) ───────────────────────────────

type Prefs = { favouriteReports: string[] };
const prefsKey = ["preferences"] as const;

function useFavourites() {
  const qc = useQueryClient();
  const { toast } = useUI();
  const q = useQuery({
    queryKey: prefsKey,
    queryFn: async (): Promise<Prefs> => {
      const res = await fetch("/api/preferences", { cache: "no-store" });
      if (!res.ok) throw new Error("Could not load your favourites");
      return res.json();
    },
  });
  const save = useMutation({
    mutationFn: async (favouriteReports: string[]) => {
      const res = await fetch("/api/preferences", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ favouriteReports }) });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Could not save favourites");
      return body as Prefs;
    },
    onMutate: async (favouriteReports) => {
      await qc.cancelQueries({ queryKey: prefsKey });
      const prev = qc.getQueryData<Prefs>(prefsKey);
      qc.setQueryData<Prefs>(prefsKey, { ...(prev ?? { favouriteReports: [] }), favouriteReports });
      return { prev };
    },
    onError: (e, _v, ctx) => {
      qc.setQueryData(prefsKey, ctx?.prev);
      toast((e as Error).message, "error");
    },
    onSuccess: (data) => qc.setQueryData(prefsKey, data),
  });
  const list = q.data?.favouriteReports ?? [];
  const toggle = (slug: string) => save.mutate(list.includes(slug) ? list.filter((s) => s !== slug) : [...list, slug]);
  return { list, toggle, loading: q.isPending };
}

// ── Catalog ────────────────────────────────────────────────────────────────────────────────────

/** /app/reports — QBO Standard reports: search, favourites, sections, ☆ and ⋮ per report. */
export function ReportsCatalogScreen() {
  const assistant = useAssistant();
  const [q, setQ] = useState("");
  const fav = useFavourites();
  const query = q.trim().toLowerCase();
  const match = (r: ReportDef) => !query || `${r.name} ${r.description} ${r.keywords ?? ""}`.toLowerCase().includes(query);
  const favourites = REPORTS.filter((r) => fav.list.includes(r.slug) && match(r));
  const extras = [
    { name: "Audit log", href: "/app/settings/audit-log", description: "Review recorded changes by user, date, and event.", section: "Business overview" },
    { name: "Budgets", href: "/app/budgets", description: "Monthly budgets against actuals and commitments (Financial planning).", section: "Business overview" },
    { name: "Reconciliation Reports", href: "/app/reconcile", description: "Finished bank and credit card reconciliations: cleared and uncleared transactions.", section: "For my accountant" },
  ].filter((x) => !query || `${x.name} ${x.description}`.toLowerCase().includes(query));

  return (
    <ScreenFrame wide>
      <PageHeader crumbs={[REPORTS_CRUMB, { label: "Standard reports" }]} title="Reports" description="Posted entries only. Ledger reports are in PKR; ageing keeps each document's currency."
        actions={<Button variant="outline" onClick={() => assistant.open()}><Sparkles aria-hidden /> Ask a question</Button>}
      />
      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input aria-label="Find a report" placeholder="Type report name here" value={q} onChange={(e) => setQ(e.target.value)} className="h-10 rounded-full pl-9" autoFocus />
      </div>

      <section aria-labelledby="sec-fav" className="flex flex-col gap-3">
        <h2 id="sec-fav" className="text-lg font-semibold tracking-tight">
          Favourites
        </h2>
        {favourites.length === 0 ? (
          <p className="rounded-xl border border-dashed bg-card px-4 py-5 text-sm text-muted-foreground">{fav.loading ? "Loading…" : "Star a report to keep it here."}</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {favourites.map((r) => (
              <div key={r.slug} className="flex items-center gap-2 rounded-xl border bg-card px-3 py-2 shadow-card transition-all hover:-translate-y-px hover:border-primary/30 hover:shadow-md">
                <Button variant="ghost" size="icon" onClick={() => fav.toggle(r.slug)} aria-label={`Remove ${r.name} from favourites`}>
                  <Star className="fill-amber-500 text-amber-500" aria-hidden />
                </Button>
                <Link href={`/app/reports/${r.slug}`} className="min-w-0 flex-1 truncate font-semibold outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring">
                  {r.name}
                </Link>
              </div>
            ))}
          </div>
        )}
      </section>
      <div className="grid items-start gap-4 lg:grid-cols-2">
      {SECTIONS.map((section) => {
        const items = REPORTS.filter((r) => r.section === section && match(r));
        const more = extras.filter((x) => x.section === section);
        if (!items.length && !more.length) return null;
        return (
          <CatalogSection key={section} title={section}>
            {items.map((r) => (
              <ReportLine key={r.slug} r={r} fav={fav} />
            ))}
            {more.map((x) => (
              <Link key={x.href} href={x.href} className="flex items-center gap-3 px-4 py-3 text-sm outline-none hover:bg-accent/50 focus-visible:bg-accent">
                <span className="size-8 shrink-0" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="font-medium text-brand-dark">{x.name}</span>
                  <span className="block text-xs text-muted-foreground">{x.description}</span>
                </span>
              </Link>
            ))}
          </CatalogSection>
        );
      })}
      </div>
      {query && !REPORTS.some(match) && !extras.length && <p className="text-muted-foreground">No report matches “{q}”.</p>}
    </ScreenFrame>
  );
}

function CatalogSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={`sec-${title}`} className="overflow-hidden rounded-xl border bg-card shadow-card">
      <h2 id={`sec-${title}`} className="border-b px-5 py-4 text-base font-semibold tracking-tight">
        {title}
      </h2>
      <div className="divide-y">{children}</div>
    </section>
  );
}

function ReportLine({ r, fav }: { r: ReportDef; fav: ReturnType<typeof useFavourites> }) {
  const router = useRouter();
  const starred = fav.list.includes(r.slug);
  return (
    <div className="flex items-center gap-3 px-4 py-2.5">
      <Button variant="ghost" size="icon" onClick={() => fav.toggle(r.slug)} aria-pressed={starred} aria-label={starred ? `Remove ${r.name} from favourites` : `Add ${r.name} to favourites`}>
        <Star className={cn(starred ? "fill-amber-500 text-amber-500" : "text-muted-foreground")} aria-hidden />
      </Button>
      <Link href={`/app/reports/${r.slug}`} className="min-w-0 flex-1 rounded-sm text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span className="font-medium text-foreground hover:text-primary">{r.name}</span>
        <span className="block text-xs text-muted-foreground">{r.description}</span>
      </Link>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={`More for ${r.name}`} />}>
          <EllipsisVertical aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-44">
          <DropdownMenuItem onClick={() => router.push(`/app/reports/${r.slug}`)}>Run report</DropdownMenuItem>
          <DropdownMenuItem onClick={() => fav.toggle(r.slug)}>{starred ? "Remove from favourites" : "Add to favourites"}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

// ── One report ─────────────────────────────────────────────────────────────────────────────────

export function ReportScreen({ params }: ScreenProps) {
  const def = reportBySlug(params.slug);
  if (!def)
    return (
      <ScreenFrame>
        <PageHeader crumbs={[REPORTS_CRUMB, { label: "Not found" }]} title="Report not found" description={<Link href="/app/reports" className="text-brand-dark hover:underline">Back to reports</Link>} />
      </ScreenFrame>
    );
  return <CustomKeyed def={def} />;
}

/** Re-mount when switching between custom reports of the same standard report, so settings reload. */
function CustomKeyed({ def }: { def: ReportDef }) {
  const custom = useSearchParams().get("custom") ?? "";
  return <WithData resources={["ledger", "documents", "allocations", "customReports"]}>{(S) => <Report key={custom} S={S} def={def} />}</WithData>;
}

/** Save the current settings as a custom report (new, or over the open one). */
function SaveCustomForm({ def, settings, custom, canUpdate }: { def: ReportDef; settings: CustomReportSettings; custom?: CustomReport; canUpdate: boolean }) {
  const mutate = useMutate();
  const router = useRouter();
  const [asNew, setAsNew] = useState(!canUpdate);
  return (
    <DialogForm
      columns={1}
      submitLabel={asNew ? "Save as new" : "Save changes"}
      onSubmit={async (v) => {
        const r = await mutate<{ report: string }>(
          { action: "saveCustomReport", id: asNew ? undefined : custom?.id, name: v.name, base: def.slug, settings, shared: v.shared === "yes" },
          { success: asNew ? "Custom report saved" : "Custom report updated" },
        );
        if (r) router.replace(`/app/reports/${def.slug}?custom=${r.report}`);
      }}
    >
      <TextInput label="Report name" name="name" required maxLength={80} autoFocus defaultValue={asNew ? (custom ? `${custom.name} (copy)` : def.name) : custom?.name} />
      <SelectInput label="Share with" name="shared" options={[["no", "Only me"], ["yes", "Everyone in the company"]]} defaultValue={custom?.shared ? "yes" : "no"} />
      {canUpdate && custom && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={asNew} onChange={(e) => setAsNew(e.target.checked)} /> Save as a new report instead of updating “{custom.name}”
        </label>
      )}
    </DialogForm>
  );
}

function Report({ S, def }: { S: ErpData; def: ReportDef }) {
  const router = useRouter();
  const sp = useSearchParams();
  const { view } = useErpActions();
  const { dialog } = useUI();
  const custom = S.customReports.find((r) => r.id === sp.get("custom") && r.base === def.slug);
  const saved = custom?.settings;
  const [range, setRange] = useState<DateRange>(() =>
    sp.get("from") || sp.get("to")
      ? { preset: "custom", from: sp.get("from") ?? undefined, to: sp.get("to") ?? undefined }
      : saved?.range
        ? (saved.range as DateRange)
        : { preset: "thisFY" },
  );
  const [asof, setAsof] = useState(sp.get("to") ?? (saved?.asOf && saved.asOf !== "today" ? saved.asOf : today()));
  const [party, setParty] = useState(sp.get("party") ?? saved?.party ?? "");
  const [hidden, setHidden] = useState<number[]>(saved?.hidden ?? []);
  const [rowFilter, setRowFilter] = useState(saved?.filter ?? "");
  const canUpdate = !!custom && (custom.owner === S.currentUser.id || S.currentUser.isOwner);

  const resolved = resolveRange(range);
  const from = def.mode === "asof" ? "0000-01-01" : (resolved.from ?? "0000-01-01");
  const to = def.mode === "asof" ? asof : (resolved.to ?? today());
  const full = useMemo<ReportResult>(() => def.run(S, { from, to, party }), [S, def, from, to, party]);
  // Custom report view: hidden columns and a row text filter (sections and totals stay).
  const result = useMemo<ReportResult>(() => {
    const keep = full.cols.map((_, i) => i === 0 || !hidden.includes(i));
    return { ...full, cols: full.cols.filter((_, i) => keep[i]), rows: filterRows(full.rows, rowFilter).map((r) => ({ ...r, cells: r.cells.filter((_, i) => keep[i]) })) };
  }, [full, hidden, rowFilter]);
  const settings: CustomReportSettings = {
    ...(def.mode === "range" ? { range: { preset: range.preset, ...(range.preset === "custom" ? { from: range.from, to: range.to } : {}) } } : { asOf: asof === today() ? "today" : asof }),
    ...(party ? { party } : {}),
    ...(hidden.length ? { hidden } : {}),
    ...(rowFilter.trim() ? { filter: rowFilter.trim() } : {}),
  };
  const period =
    def.mode === "asof"
      ? `As of ${new Date(to + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}`
      : from === "0000-01-01"
        ? `All dates to ${to}`
        : `${new Date(from + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })} – ${new Date(to + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}`;

  const csv = () =>
    exportCsv(
      `crossy-${def.slug}-${to}.csv`,
      result.cols.map((c) => c.label || "Account"),
      result.rows.map((r) => r.cells.map((v, i) => (v === null ? "" : result.cols[i]?.money && typeof v === "number" ? (v / 100).toFixed(2) : String(v)))),
    );
  const drill = (r: ReportResult["rows"][number]) => {
    if (r.doc) view(r.doc);
    else if (r.account) router.push(`/app/chartofaccounts/${r.account}?from=${def.mode === "asof" ? "" : from}&to=${to}`);
  };

  return (
    <ScreenFrame>
      <PageHeader
        print={false}
        crumbs={custom ? [REPORTS_CRUMB, { label: "Custom reports", href: "/app/customreports" }, { label: custom.name }] : [REPORTS_CRUMB, { label: def.name }]}
        title={custom?.name ?? def.name}
        description={custom ? `Custom report based on ${def.name}.` : def.description}
        actions={
          <Popover>
            <PopoverTrigger render={<Button variant="outline" size="lg" />}>
              <SlidersHorizontal aria-hidden /> Customise{hidden.length || rowFilter ? " •" : ""}
            </PopoverTrigger>
            <PopoverContent align="end" className="w-72">
              <div className="flex flex-col gap-3">
                <TextInput label="Only rows containing" value={rowFilter} maxLength={100} onChange={(e) => setRowFilter(e.target.value)} hint="Sections and totals stay; totals are not recalculated." />
                <fieldset className="flex flex-col gap-1.5">
                  <legend className="mb-1 text-sm font-medium">Columns</legend>
                  {full.cols.map((c, i) =>
                    i === 0 ? null : (
                      <label key={i} className="flex items-center gap-2 text-sm">
                        <Checkbox checked={!hidden.includes(i)} onCheckedChange={(on) => setHidden((h) => (on ? h.filter((x) => x !== i) : [...h, i]))} />
                        {c.label || `Column ${i + 1}`}
                      </label>
                    ),
                  )}
                </fieldset>
                {(hidden.length > 0 || rowFilter) && (
                  <Button variant="ghost" size="sm" className="self-start" onClick={() => { setHidden([]); setRowFilter(""); }}>
                    Reset
                  </Button>
                )}
              </div>
            </PopoverContent>
          </Popover>
        }
        primary={
          <Button size="lg" onClick={() => dialog(custom ? "Save custom report" : "Save customisation", <SaveCustomForm def={def} settings={settings} custom={custom} canUpdate={canUpdate} />, { size: "sm" })}>
            <Save aria-hidden /> {custom ? "Save" : "Save customisation"}
          </Button>
        }
      />
      <FilterBar onExport={csv} onPrint={printPage}>
        {def.mode === "range" ? (
          <DateRangeChip value={range} onChange={setRange} />
        ) : (
          <div className="w-44">
            <TextInput label={<span className="sr-only">As of</span>} type="date" value={asof} onChange={(e) => setAsof(e.target.value || today())} aria-label="As of date" />
          </div>
        )}
        {def.party && (
          <FilterSelect
            label={def.party === "customer" ? "Customer" : "Customer or supplier"}
            value={party}
            onChange={setParty}
            options={[{ value: "", label: def.party === "customer" ? "Choose a customer" : "All customers and suppliers" }, ...S.parties.filter((p) => def.party !== "customer" || p.type === "Customer").map((p) => ({ value: p.id, label: def.party === "customer" ? p.name : `${p.name} · ${p.type}` }))]}
          />
        )}
        {def.slug === "customer-statement" && party && (
          <Button variant="outline" nativeButton={false} data-print-filters="skip" render={<a href={`/api/statements/${encodeURIComponent(party)}/pdf?from=${from === "0000-01-01" ? "" : from}&to=${to}`} target="_blank" rel="noreferrer" />}>
            <FileDown aria-hidden /> Statement PDF
          </Button>
        )}
      </FilterBar>

      <article className={cn("overflow-hidden rounded-xl border bg-card shadow-card print:rounded-none print:border-0 print:shadow-none", (LANDSCAPE_REPORTS.has(def.slug) || result.cols.length > 7) && "print-landscape")}>
        <header className="mx-6 border-b px-4 pt-7 pb-5 text-center">
          <h2 className="text-2xl font-semibold tracking-tight">{custom?.name ?? def.name}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{S.config.name || "Smarty ERP"}</p>
          {def.party === "customer" && party && <p className="text-sm">{S.parties.find((p) => p.id === party && p.type === "Customer")?.name}</p>}
          <p className="text-sm text-muted-foreground">{period}</p>
          {rowFilter && <p className="hidden text-sm print:block">Only rows containing “{rowFilter}”</p>}
        </header>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                {result.cols.map((c, i) => (
                  <TableHead key={i} className={cn("h-9 text-xs font-semibold text-muted-foreground", c.money && "text-right")}>
                    {c.label}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {result.rows.length === 0 ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={result.cols.length} className="h-28 text-center text-muted-foreground">
                    Nothing posted for these dates.
                  </TableCell>
                </TableRow>
              ) : (
                result.rows.map((r, ri) => {
                  const clickable = !!(r.doc || r.account) && r.kind !== "subtotal" && r.kind !== "total";
                  return (
                    <TableRow
                      key={ri}
                      onClick={clickable ? () => drill(r) : undefined}
                      data-total={r.kind === "total" || r.kind === "subtotal" ? "" : undefined}
                      className={cn(
                        clickable && "cursor-pointer",
                        r.kind === "section" && "bg-muted/60 text-[13px] font-semibold hover:bg-muted/60",
                        r.kind === "subtotal" && "font-semibold [&_td:not(:first-child)]:text-primary",
                        r.kind === "total" && "bg-success-soft/70 text-base font-bold hover:bg-success-soft/70 [&_td:not(:first-child)]:text-success",
                      )}
                    >
                      {r.cells.map((v, i) => (
                        <TableCell key={i} className={cn("py-2", result.cols[i]?.money && "text-right tabular-nums", i === 0 && r.indent && "pl-7")}>
                          {i === 0 && clickable ? (
                            <span className="text-brand-dark hover:underline">{v}</span>
                          ) : v === null || v === "" ? (
                            ""
                          ) : result.cols[i]?.money && typeof v === "number" ? (
                            <span className={cn(v < 0 && "text-destructive")}>{v < 0 ? `(${fmt(-v)})` : fmt(v)}</span>
                          ) : (
                            <Fragment>{v}</Fragment>
                          )}
                        </TableCell>
                      ))}
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
        <footer className="border-t px-4 py-3 text-xs text-muted-foreground">
          {result.note && <p className="mb-1">{result.note}</p>}
          Accrual basis · posted entries only
          <span className="print:hidden"> · generated {new Date().toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}</span>
          <PrintedBy />
        </footer>
      </article>
    </ScreenFrame>
  );
}
