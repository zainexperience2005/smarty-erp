"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader, FilterBar, printPage } from "../kit";
import { SelectInput, TextAreaInput, TextInput, type Option } from "../kit/fields";
import { AGREEMENT_TRANSITIONS, type Agreement } from "../lib/customer-agreements";
import { money } from "../lib/format";
import type { ErpData } from "../lib/types";
import { useMutate, useUI } from "../ui/feedback";
import { ScreenFrame, WithData } from "./screen";

const HUB = { label: "Customer Hub", href: "/app/customer-hub" };
const PROPOSALS = { label: "Proposals", href: "/app/proposals" };
const ACTION_LABELS: Record<string, string> = {
  Sent: "Mark sent",
  Accepted: "Record acceptance",
  Declined: "Record decline",
  Active: "Activate contract",
  Completed: "Mark completed",
  Cancelled: "Cancel contract",
};

export function ProposalsScreen() {
  return <WithData resources={["customerAgreements"]}>{(data) => <AgreementList kind="Proposal" data={data} />}</WithData>;
}

export function ContractsScreen() {
  return <WithData resources={["customerAgreements"]}>{(data) => <AgreementList kind="Contract" data={data} />}</WithData>;
}

export function NewProposalScreen() {
  const router = useRouter();
  return (
    <WithData resources={[]}>
      {(data) => (
        <ScreenFrame>
          <PageHeader title="New proposal" crumbs={[HUB, PROPOSALS, { label: "New" }]} />
          <div className="max-w-2xl rounded-xl border bg-card p-5">
            <AgreementForm data={data} kind="Proposal" onSaved={() => router.push(PROPOSALS.href)} />
          </div>
        </ScreenFrame>
      )}
    </WithData>
  );
}

function AgreementList({ kind, data }: { kind: Agreement["kind"]; data: ErpData }) {
  const { dialog } = useUI();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const parties = new Map(data.parties.map((party) => [party.id, party.name]));
  const term = query.trim().toLowerCase();
  const rows = data.customerAgreements.filter((record) => record.kind === kind && (!status || record.status === status) &&
    [record.title, parties.get(record.customer) ?? ""].some((value) => value.toLowerCase().includes(term)));
  const title = kind === "Proposal" ? "Proposals" : "Contracts";
  const statuses = kind === "Proposal" ? ["Draft", "Sent", "Accepted", "Declined"] : ["Draft", "Active", "Completed", "Cancelled"];
  return (
    <ScreenFrame>
      <PageHeader title={title} crumbs={[HUB, { label: title }]}
        actions={kind === "Proposal"
          ? <Button nativeButton={false} render={<Link href="/app/proposals/new" />}>New proposal</Button>
          : <Button onClick={() => dialog("New contract", <AgreementForm kind={kind} data={data} />)}>New contract</Button>}
      />
      <FilterBar onPrint={printPage} />
      <div className="grid gap-3 sm:max-w-lg sm:grid-cols-2" data-print="hide" data-print-filters>
        <TextInput label={`Search ${title.toLowerCase()}`} type="search" value={query} onChange={(event) => setQuery(event.target.value)} />
        <SelectInput label="Status" value={status} options={[["", "All statuses"], ...statuses]} onChange={(event) => setStatus(event.target.value)} />
      </div>
      <div className="overflow-hidden rounded-xl border bg-card">
        <Table>
          <TableHeader><TableRow><TableHead>{kind}</TableHead><TableHead>Customer</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Value</TableHead><TableHead>{kind === "Proposal" ? "Valid until" : "End date"}</TableHead></TableRow></TableHeader>
          <TableBody>
            {rows.map((record) => (
              <TableRow key={record.id}>
                <TableCell>
                  <Button variant="link" size="sm" className="h-auto px-0 text-left text-brand-dark"
                    onClick={() => dialog(record.title, <AgreementDetails data={data} record={record} />)}>{record.title}</Button>
                </TableCell>
                <TableCell>{parties.get(record.customer) ?? "—"}</TableCell>
                <TableCell><Badge variant="secondary">{record.status}</Badge></TableCell>
                <TableCell className="text-right tabular-nums">{money(record.amount)}</TableCell>
                <TableCell>{record.end_date || "—"}</TableCell>
              </TableRow>
            ))}
            {rows.length === 0 && <TableRow><TableCell colSpan={5} className="py-8 text-center text-muted-foreground">No {title.toLowerCase()} match these filters.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </div>
    </ScreenFrame>
  );
}

function AgreementForm({ kind, data, record, onSaved }: { kind: Agreement["kind"]; data: ErpData; record?: Agreement; onSaved?: () => void }) {
  const mutate = useMutate();
  const options: Option[] = data.parties.filter((party) => party.type === "Customer" && (party.active || party.id === record?.customer))
    .map((party): Option => [party.id, party.name]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    const result = await mutate({ action: "saveCustomerAgreement", kind, id: record?.id, ...fields, customer: record?.proposal ? record.customer : fields.customer }, { success: `${kind} draft saved` });
    if (result) onSaved?.();
  }
  return (
    <form className="grid gap-4" onSubmit={(event) => void submit(event)}>
      <TextInput label="Title" name="title" defaultValue={record?.title} required maxLength={160} />
      <SelectInput label="Customer" name="customer" options={[["", "Choose a customer"], ...options]} defaultValue={record?.customer ?? ""} required disabled={!!record?.proposal} />
      <TextAreaInput label="Scope and terms" name="scope" rows={6} defaultValue={record?.scope} required maxLength={10000} />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextInput label="Value (PKR)" name="amount" type="number" defaultValue={record ? (record.amount / 100).toFixed(2) : ""} />
        {kind === "Contract" && <TextInput label="Start date" type="date" name="start_date" defaultValue={record?.start_date ?? ""} />}
        <TextInput label={kind === "Proposal" ? "Valid until" : "End date"} type="date" name="end_date" defaultValue={record?.end_date ?? ""} />
      </div>
      <Button type="submit" className="justify-self-end">Save draft</Button>
    </form>
  );
}

function AgreementDetails({ data, record }: { data: ErpData; record: Agreement }) {
  const router = useRouter();
  const mutate = useMutate();
  const { close, dialog } = useUI();
  const contract = data.customerAgreements.find((item) => item.proposal === record.id);
  const proposal = data.customerAgreements.find((item) => item.id === record.proposal);
  const customer = data.parties.find((party) => party.id === record.customer);
  const transitions = AGREEMENT_TRANSITIONS[`${record.kind}:${record.status}`] ?? [];
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <Badge variant="secondary">{record.status}</Badge>
        <Link href={`/app/customers/${record.customer}`} onClick={close} className="text-brand-dark hover:underline">{customer?.name ?? "Customer"}</Link>
        <strong className="tabular-nums">{money(record.amount)}</strong>
      </div>
      {(record.start_date || record.end_date) && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
          {record.start_date && <span>Starts {record.start_date}</span>}
          {record.end_date && <span>{record.kind === "Proposal" ? "Valid until" : "Ends"} {record.end_date}</span>}
        </div>
      )}
      <p className="whitespace-pre-wrap break-words rounded-lg border bg-muted/30 p-3 text-sm">{record.scope}</p>
      {proposal && <Link href="/app/proposals" onClick={close} className="text-sm text-brand-dark hover:underline">Proposal · {proposal.title}</Link>}
      <div className="flex flex-wrap justify-end gap-2">
        {record.status === "Draft" && <Button variant="outline" onClick={() => dialog(`Edit ${record.kind.toLowerCase()}`, <AgreementForm kind={record.kind} data={data} record={record} />)}>Edit draft</Button>}
        {transitions.map((next) => <Button variant="outline" key={next} onClick={() => dialog(ACTION_LABELS[next], <AgreementStatusForm record={record} next={next} />, { size: "sm" })}>{ACTION_LABELS[next]}</Button>)}
        {record.kind === "Proposal" && record.status === "Accepted" && (contract
          ? <Button variant="outline" nativeButton={false} render={<Link href="/app/contracts" onClick={close} />}>View contracts</Button>
          : <Button onClick={async () => {
              if (await mutate({ action: "contractFromProposal", id: record.id }, { success: "Contract draft created" })) router.push("/app/contracts");
            }}>Create contract</Button>)}
      </div>
    </div>
  );
}

function AgreementStatusForm({ record, next }: { record: Agreement; next: string }) {
  const mutate = useMutate();
  return (
    <form className="grid gap-4" onSubmit={(event) => {
      event.preventDefault();
      void mutate({ action: "transitionCustomerAgreement", id: record.id, next }, { success: `${record.kind} marked ${next.toLowerCase()}` });
    }}>
      <p className="text-sm">Set the status of <strong>{record.title}</strong> to <strong>{next}</strong>.</p>
      <Button type="submit" className="justify-self-end">{ACTION_LABELS[next]}</Button>
    </form>
  );
}
