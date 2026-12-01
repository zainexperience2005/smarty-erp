"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader, FilterBar, printPage } from "../kit";
import { SelectInput, TextAreaInput, TextInput, type Option } from "../kit/fields";
import { isOpenOpportunity, LEAD_STATUSES, OPPORTUNITY_STAGES, type Lead, type Opportunity } from "../lib/customer-hub";
import { money, outstanding } from "../lib/format";
import type { ErpData } from "../lib/types";
import { useMutate, useUI } from "../ui/feedback";
import { ScreenFrame, WithData } from "./screen";

const HUB = { label: "Customer Hub", href: "/app/customer-hub" };
const linkStyle = "font-medium text-brand-dark hover:underline";

export function CustomerHubOverview() {
  return (
    <WithData resources={["documents", "ledger", "allocations", "opportunities", "customerAgreements"]}>
      {(data) => {
        const open = data.opportunities.filter(isOpenOpportunity);
        const estimates = data.documents.filter((doc) => doc.type === "Sales quotation" && ["Draft", "Submitted", "Approved"].includes(doc.status));
        const contracts = data.customerAgreements.filter((agreement) => agreement.kind === "Contract" && agreement.status === "Active");
        const unpaid = data.documents.filter((doc) => doc.type === "Invoice" && doc.status === "Posted" && outstanding(data, doc) > 0);
        const stages = [
          { label: "Open opportunities", unit: "deals", count: open.length, value: open.reduce((t, o) => t + o.amount, 0), href: "/app/opportunities", bar: "bg-primary", text: "text-primary", pill: "bg-accent text-accent-foreground" },
          { label: "Estimates sent", unit: "quotes", count: estimates.length, value: estimates.reduce((t, d) => t + d.base, 0), href: "/app/estimates", bar: "bg-brand-teal", text: "text-foreground", pill: "bg-secondary text-foreground" },
          { label: "Active contracts", unit: "active", count: contracts.length, value: contracts.reduce((t, a) => t + (a.amount ?? 0), 0), href: "/app/contracts", bar: "bg-success", text: "text-success", pill: "bg-success-soft text-success" },
          { label: "Unpaid invoices", unit: "open", count: unpaid.length, value: unpaid.reduce((t, d) => t + (d.amount ? Math.round((outstanding(data, d) * d.base) / d.amount) : 0), 0), href: "/app/invoices", bar: "bg-warning", text: "text-warning", pill: "bg-warning-soft text-warning" },
        ];
        const maxValue = Math.max(1, ...stages.map((stage) => stage.value));
        const byStage = OPPORTUNITY_STAGES.filter((st) => !["Won", "Lost"].includes(st)).map((st) => {
          const list = open.filter((o) => o.stage === st);
          return { stage: st, count: list.length, value: list.reduce((t, o) => t + o.amount, 0) };
        });
        return (
          <ScreenFrame>
            <PageHeader crumbs={[HUB, { label: "Overview" }]} title="Customer Hub" description="Your commercial funnel, from open opportunities to active contracts and receivables." />
            <FilterBar onPrint={printPage} />
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" data-print-grid>
              {stages.map((stage, i) => (
                <Link key={stage.href} href={stage.href} className="flex flex-col gap-2 rounded-xl border bg-card p-5 shadow-card outline-none transition-all hover:-translate-y-px hover:border-primary/30 hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring">
                  <span className="flex items-center justify-between gap-2">
                    <span className={"text-[13px] font-medium " + stage.text}>
                      {i + 1}. {stage.label}
                    </span>
                    <span className={"rounded-full px-2 py-0.5 text-[11px] font-semibold " + stage.pill}>
                      {stage.count} {stage.unit}
                    </span>
                  </span>
                  <span className="text-2xl font-bold tracking-tight tabular-nums">{money(stage.value)}</span>
                  <span aria-hidden className="block h-2 overflow-hidden rounded-full bg-muted">
                    <span className={"block h-full rounded-full " + stage.bar} style={{ width: `${Math.max(4, (stage.value / maxValue) * 100)}%` }} />
                  </span>
                </Link>
              ))}
            </div>
            <section className="grid gap-4 lg:grid-cols-[2fr_3fr]">
              <div className="flex flex-col rounded-xl border bg-card p-5 shadow-card">
                <span className="text-[13px] font-medium text-muted-foreground">Open pipeline value</span>
                <span className="text-3xl font-bold tracking-tight tabular-nums">{money(open.reduce((total, opportunity) => total + opportunity.amount, 0))}</span>
                <span className="mt-1 text-sm text-success">{open.length} open deals</span>
                <dl className="mt-6 divide-y border-t">
                  {byStage.map((st) => (
                    <div key={st.stage} className="flex justify-between gap-3 py-2 text-sm">
                      <dt className="text-muted-foreground">
                        {st.stage} ({st.count})
                      </dt>
                      <dd className="font-semibold tabular-nums">{money(st.value)}</dd>
                    </div>
                  ))}
                </dl>
              </div>
              <div className="rounded-xl border bg-card p-5 shadow-card">
                <h2 className="mb-3 font-semibold">Deals to watch</h2>
                <ul className="divide-y">
                  {[...open]
                    .sort((a, b) => b.amount - a.amount)
                    .slice(0, 6)
                    .map((o) => (
                      <li key={o.id} className="flex items-center gap-3 py-3">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-bold text-primary" aria-hidden>
                          {o.stage.slice(0, 2).toUpperCase()}
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate font-medium">{o.title}</span>
                          <span className="truncate text-xs text-muted-foreground">
                            {o.stage}
                            {o.close_date ? ` · closes ${o.close_date}` : ""}
                          </span>
                        </span>
                        <span className="font-semibold tabular-nums text-success">{money(o.amount)}</span>
                      </li>
                    ))}
                  {!open.length && <li className="py-3 text-sm text-muted-foreground">No open opportunities yet.</li>}
                </ul>
              </div>
            </section>
          </ScreenFrame>
        );
      }}
    </WithData>
  );
}

export function LeadsScreen() {
  return <WithData resources={["leads"]}>{(data) => <LeadsList leads={data.leads} />}</WithData>;
}

function LeadsList({ leads }: { leads: Lead[] }) {
  const { dialog } = useUI();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const query = search.trim().toLowerCase();
  const rows = leads.filter((lead) => (!status || status === (lead.customer ? "Converted" : lead.status)) &&
    [lead.name, lead.email].some((field) => field.toLowerCase().includes(query)));
  return (
    <ScreenFrame>
      <PageHeader crumbs={[HUB, { label: "Leads" }]} title="Leads"
        actions={<Button onClick={() => dialog("New lead", <LeadForm />, { size: "sm" })}>New lead</Button>} />
      <FilterBar onPrint={printPage} />
      <div className="grid gap-3 sm:max-w-lg sm:grid-cols-2" data-print="hide" data-print-filters>
        <TextInput label="Search leads" type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
        <SelectInput label="Status" value={status} options={[["", "All statuses"], ...LEAD_STATUSES, "Converted"]} onChange={(event) => setStatus(event.target.value)} />
      </div>
      <div className="overflow-hidden rounded-xl border bg-card">
        <Table>
          <TableHeader><TableRow><TableHead>Lead</TableHead><TableHead>Email</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Action</TableHead></TableRow></TableHeader>
          <TableBody>
            {rows.map((lead) => (
              <TableRow key={lead.id}>
                <TableCell className="font-medium">{lead.name}</TableCell>
                <TableCell>{lead.email || "—"}</TableCell>
                <TableCell><Badge variant="secondary">{lead.customer ? "Converted" : lead.status}</Badge></TableCell>
                <TableCell className="text-right">
                  {lead.customer ? <Link className={linkStyle} href={`/app/customers/${lead.customer}`}>View customer</Link> :
                    <Button variant="ghost" size="sm" onClick={() => dialog("Lead details", <LeadForm lead={lead} />, { size: "sm" })}>Edit lead</Button>}
                </TableCell>
              </TableRow>
            ))}
            {!rows.length && <TableRow><TableCell colSpan={4} className="py-10 text-center text-muted-foreground">No leads match these filters.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </div>
    </ScreenFrame>
  );
}

function LeadForm({ lead }: { lead?: Lead }) {
  const mutate = useMutate();
  const { dialog } = useUI();
  return (
    <form className="flex flex-col gap-4" onSubmit={(event) => {
      event.preventDefault();
      void mutate({ action: "saveLead", id: lead?.id, ...Object.fromEntries(new FormData(event.currentTarget)) }, { success: "Lead saved" });
    }}>
      <TextInput label="Name" name="name" defaultValue={lead?.name} maxLength={160} required />
      <TextInput label="Email" name="email" type="email" defaultValue={lead?.email} maxLength={254} />
      <SelectInput label="Status" name="status" options={[...LEAD_STATUSES]} defaultValue={lead?.status ?? "New"} />
      <TextAreaInput label="Notes" name="notes" defaultValue={lead?.notes} maxLength={2000} />
      <div className="flex flex-wrap justify-end gap-2">
        {lead && lead.status !== "Lost" && <Button type="button" variant="outline" onClick={() => dialog("Convert lead to customer", <ConvertLeadForm lead={lead} />, { size: "sm" })}>Convert to customer</Button>}
        <Button type="submit">Save lead</Button>
      </div>
    </form>
  );
}

function ConvertLeadForm({ lead }: { lead: Lead }) {
  const mutate = useMutate();
  return (
    <form className="flex flex-col gap-4" onSubmit={(event) => {
      event.preventDefault();
      void mutate({ action: "convertLead", id: lead.id }, { success: "Customer created" });
    }}>
      <p className="text-sm">Create a customer for <strong>{lead.name}</strong> using the saved contact details.</p>
      <Button type="submit" className="self-end">Create customer</Button>
    </form>
  );
}

export function OpportunitiesScreen() {
  return <WithData resources={["leads", "opportunities"]}>{(data) => <OpportunityPipeline data={data} />}</WithData>;
}

function OpportunityPipeline({ data }: { data: ErpData }) {
  const { dialog } = useUI();
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const names = new Map([...data.parties, ...data.leads].map((contact) => [contact.id, contact.name]));
  const contactName = (opportunity: Opportunity) => names.get(opportunity.customer ?? opportunity.lead ?? "") ?? "";
  const rows = data.opportunities.filter((opportunity) => [opportunity.title, contactName(opportunity)].some((value) => value.toLowerCase().includes(query)));
  return (
    <ScreenFrame wide>
      <PageHeader crumbs={[HUB, { label: "Opportunities" }]} title="Opportunities"
        actions={<Button onClick={() => dialog("New opportunity", <OpportunityForm data={data} />, { size: "sm" })}>New opportunity</Button>} />
      <FilterBar onPrint={printPage} />
      <div className="max-w-sm" data-print="hide" data-print-filters>
        <TextInput label="Search opportunities" type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
      </div>
      <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-2" data-print-grid>
        {OPPORTUNITY_STAGES.map((stage) => {
          const opportunities = rows.filter((opportunity) => opportunity.stage === stage);
          return (
            <section key={stage} className={"w-64 min-w-64 shrink-0 rounded-xl p-3 " + (stage === "Won" ? "bg-success-soft/60" : stage === "Lost" ? "bg-danger-soft/40" : "bg-muted/70")}>
              <header className="mb-3 flex flex-col gap-1 px-1">
                <span className="flex items-center justify-between gap-2">
                  <h2 className={"text-sm font-semibold " + (stage === "Won" ? "text-success" : stage === "Lost" ? "text-destructive" : "")}>{stage}</h2>
                  <span className="flex size-6 items-center justify-center rounded-full bg-card text-xs font-bold shadow-xs">{opportunities.length}</span>
                </span>
                <span className="text-xs tabular-nums text-muted-foreground">{money(opportunities.reduce((sum, entry) => sum + entry.amount, 0))}</span>
              </header>
              <div className="space-y-2">
                {opportunities.map((opportunity) => (
                  <button key={opportunity.id} type="button" className="block w-full rounded-lg border bg-card p-3 text-left text-sm shadow-card transition-all hover:-translate-y-px hover:border-primary/40 hover:shadow-md focus-visible:outline-2 focus-visible:outline-ring"
                    onClick={() => dialog("Opportunity details", <OpportunityForm data={data} opportunity={opportunity} />, { size: "sm" })}>
                    <span className="block break-words font-medium">{opportunity.title}</span>
                    <span className="block break-words text-muted-foreground">{contactName(opportunity)}</span>
                    <span className="mt-2 flex flex-wrap justify-between gap-2 text-xs tabular-nums"><span className="font-semibold text-primary">{money(opportunity.amount)}</span>{opportunity.close_date && <span className="text-muted-foreground">{opportunity.close_date}</span>}</span>
                  </button>
                ))}
                {!opportunities.length && <p className="text-sm text-muted-foreground">No opportunities</p>}
              </div>
            </section>
          );
        })}
      </div>
    </ScreenFrame>
  );
}

function OpportunityForm({ data, opportunity }: { data: ErpData; opportunity?: Opportunity }) {
  const mutate = useMutate();
  const contacts: Option[] = [
    ...data.leads.filter((lead) => lead.id === opportunity?.lead || (!lead.customer && lead.status !== "Lost")).map((lead): Option => [`lead:${lead.id}`, `${lead.name} · Lead`]),
    ...data.parties.filter((party) => party.type === "Customer" && (party.active || party.id === opportunity?.customer)).map((party): Option => [`customer:${party.id}`, `${party.name} · Customer`]),
  ];
  const contact = opportunity?.lead ? `lead:${opportunity.lead}` : opportunity?.customer ? `customer:${opportunity.customer}` : "";
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { contact, ...fields } = Object.fromEntries(new FormData(event.currentTarget));
    const [kind, id] = String(contact).split(":");
    void mutate({ action: "saveOpportunity", id: opportunity?.id, ...fields, lead: kind === "lead" ? id : undefined, customer: kind === "customer" ? id : undefined }, { success: "Opportunity saved" });
  }
  return (
    <form className="flex flex-col gap-4" onSubmit={submit}>
      <TextInput label="Opportunity name" name="title" defaultValue={opportunity?.title} maxLength={160} required />
      <SelectInput label="Lead or customer" name="contact" options={[["", "Choose a contact"], ...contacts]} defaultValue={contact} required />
      <SelectInput label="Stage" name="stage" options={[...OPPORTUNITY_STAGES]} defaultValue={opportunity?.stage ?? "Discovery"} />
      <div className="grid grid-cols-2 gap-3">
        <TextInput label="Estimated value (PKR)" name="amount" type="number" defaultValue={opportunity ? (opportunity.amount / 100).toFixed(2) : ""} />
        <TextInput label="Expected close" name="close_date" type="date" defaultValue={opportunity?.close_date ?? ""} />
      </div>
      <TextAreaInput label="Notes" name="notes" defaultValue={opportunity?.notes} maxLength={2000} />
      <Button type="submit" className="self-end">Save opportunity</Button>
    </form>
  );
}
