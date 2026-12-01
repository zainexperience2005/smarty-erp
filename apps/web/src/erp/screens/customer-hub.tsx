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
        const stages = [
          { label: "Open opportunities", count: open.length, href: "/app/opportunities" },
          { label: "Open estimates", count: data.documents.filter((doc) => doc.type === "Sales quotation" && ["Draft", "Submitted", "Approved"].includes(doc.status)).length, href: "/app/estimates" },
          { label: "Active contracts", count: data.customerAgreements.filter((agreement) => agreement.kind === "Contract" && agreement.status === "Active").length, href: "/app/contracts" },
          { label: "Unpaid invoices", count: data.documents.filter((doc) => doc.type === "Invoice" && doc.status === "Posted" && outstanding(data, doc) > 0).length, href: "/app/invoices" },
        ];
        const maximum = Math.max(1, ...stages.map((stage) => stage.count));
        return (
          <ScreenFrame>
            <PageHeader crumbs={[HUB, { label: "Overview" }]} title="Customer Hub overview" />
            <FilterBar onPrint={printPage} />
            <section className="rounded-xl border bg-card p-5 sm:p-6">
              <div className="mb-5 flex flex-wrap items-baseline justify-between gap-3">
                <h2 className="text-lg font-semibold">Sales funnel</h2>
                <p className="text-sm text-muted-foreground">Open pipeline value <strong className="ml-1 text-foreground">{money(open.reduce((total, opportunity) => total + opportunity.amount, 0))}</strong></p>
              </div>
              <ol className="space-y-4">
                {stages.map(({ label, count, href }) => (
                  <li key={href}>
                    <Link href={href} className="block rounded-lg p-2 outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring">
                      <span className="mb-2 flex justify-between gap-3 text-sm font-medium"><span>{label}</span><span className="tabular-nums">{count}</span></span>
                      <span aria-hidden className="block h-3 overflow-hidden rounded-full bg-muted">
                        <span className="block h-full rounded-full bg-primary" style={{ width: `${count / maximum * 100}%` }} />
                      </span>
                    </Link>
                  </li>
                ))}
              </ol>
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
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" data-print-grid>
        {OPPORTUNITY_STAGES.map((stage) => {
          const opportunities = rows.filter((opportunity) => opportunity.stage === stage);
          return (
            <section key={stage} className="min-w-0 rounded-xl border bg-muted/25 p-4">
              <header className="mb-3 flex items-center justify-between gap-2">
                <h2 className="font-semibold">{stage} <span className="ml-1 text-xs font-normal text-muted-foreground">{opportunities.length}</span></h2>
                <span className="text-xs tabular-nums text-muted-foreground">{money(opportunities.reduce((sum, entry) => sum + entry.amount, 0))}</span>
              </header>
              <div className="space-y-2">
                {opportunities.map((opportunity) => (
                  <button key={opportunity.id} type="button" className="block w-full rounded-lg border bg-card p-3 text-left text-sm hover:border-primary focus-visible:outline-2 focus-visible:outline-ring"
                    onClick={() => dialog("Opportunity details", <OpportunityForm data={data} opportunity={opportunity} />, { size: "sm" })}>
                    <span className="block break-words font-medium">{opportunity.title}</span>
                    <span className="block break-words text-muted-foreground">{contactName(opportunity)}</span>
                    <span className="mt-2 flex flex-wrap justify-between gap-2 text-xs tabular-nums"><span>{money(opportunity.amount)}</span>{opportunity.close_date && <span className="text-muted-foreground">{opportunity.close_date}</span>}</span>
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
