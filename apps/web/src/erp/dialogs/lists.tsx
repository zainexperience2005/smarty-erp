"use client";

import { useState } from "react";
import { useErp } from "../lib/api";
import { today } from "../lib/format";
import type { ErpData, Party } from "../lib/types";
import { useMutate } from "../ui/feedback";
import { DialogActions, DialogForm, SelectInput, TextAreaInput, TextInput } from "../kit/fields";
import { SimpleTable } from "../kit/simple-table";

/** Add a customer or supplier. */
export function PartyForm({ type = "Supplier" }: { type?: "Supplier" | "Customer" }) {
  const mutate = useMutate();
  return (
    <DialogForm onSubmit={(v) => mutate({ action: "party", ...v }, { success: `${v.type} ${v.name} added` })} submitLabel={`Add ${type.toLowerCase()}`}>
      <TextInput label="Name" name="name" required autoFocus className="sm:col-span-2" />
      <SelectInput label="Type" name="type" options={["Customer", "Supplier"]} defaultValue={type} />
      <TextInput label="Email" name="email" type="email" />
      <TextAreaInput label="Address" name="address" maxLength={500} hint="Printed on invoices, orders and statements." className="sm:col-span-2" />
    </DialogForm>
  );
}

/** Edit a customer's or supplier's name, email and address. */
export function EditPartyForm({ party }: { party: Party }) {
  const mutate = useMutate();
  return (
    <DialogForm onSubmit={(v) => mutate({ action: "updateParty", id: party.id, ...v }, { success: `${v.name} updated` })} submitLabel="Save details">
      <TextInput label="Name" name="name" required defaultValue={party.name} autoFocus className="sm:col-span-2" />
      <TextInput label="Email" name="email" type="email" defaultValue={party.email ?? ""} className="sm:col-span-2" />
      <TextAreaInput label="Address" name="address" maxLength={500} defaultValue={party.address} hint="Printed on invoices, orders and statements." className="sm:col-span-2" />
    </DialogForm>
  );
}

export function DeletePartyForm({ party }: { party: Party }) {
  const mutate = useMutate();
  const [busy, setBusy] = useState(false);
  const kind = party.type.toLowerCase();
  return (
    <>
      <div className="flex flex-col gap-2 text-sm">
        <p>
          Make <strong>{party.name}</strong> inactive? It leaves the active {kind} list.
        </p>
        <p className="text-muted-foreground">Transaction history and balances are kept, and open invoices can still be settled. An owner can restore it from the Inactive view.</p>
      </div>
      <DialogActions
        destructive
        busy={busy}
        cancelLabel="Keep"
        submitLabel={`Make ${kind} inactive`}
        onSubmit={async () => {
          setBusy(true);
          await mutate({ action: "deleteParty", id: party.id }, { success: `${party.name} made inactive` });
          setBusy(false);
        }}
      />
    </>
  );
}

/** New account in the chart of accounts. */
export function AccountForm() {
  const mutate = useMutate();
  const [type, setType] = useState("Expense");
  return (
    <DialogForm onSubmit={(v) => mutate({ action: "account", ...v, type: v.type === "Credit card" ? "Liability" : v.type, creditCard: v.type === "Credit card" }, { success: `Account ${v.id} · ${v.name} added` })} submitLabel="Save account">
      <SelectInput label="Account type" name="type" options={["Bank", "Expense", "Revenue", "Asset", "Liability", "Credit card", "Equity"]} value={type} onChange={(e) => setType(e.target.value)} />
      <TextInput label="Account code" name="id" required hint="Unique, e.g. 5300" />
      <TextInput label="Account name" name="name" required className="sm:col-span-2" />
      {type === "Bank" && <SelectInput label="Bank account currency" name="currency" options={["PKR", "USD", "AED"]} />}
      {type === "Credit card" && <SelectInput label="Credit card currency" name="currency" options={["PKR", "USD", "AED"]} />}
    </DialogForm>
  );
}

/** Close or reopen an accounting month. */
export function PeriodForm() {
  const mutate = useMutate();
  return (
    <DialogForm onSubmit={(v) => mutate({ action: "period", ...v, closed: v.state === "Closed" }, { success: `${v.month} ${v.state === "Closed" ? "closed" : "reopened"}` })}>
      <TextInput label="Month" name="month" type="month" defaultValue={today().slice(0, 7)} required />
      <SelectInput label="Status" name="state" options={["Closed", "Open"]} />
      <TextInput label="Reason" name="reason" required className="sm:col-span-2" hint="Complete your closing checks before closing a month." />
    </DialogForm>
  );
}

/** Monthly budget for an expense account (optionally per game / project). */
export function BudgetForm({ S }: { S: ErpData }) {
  const mutate = useMutate();
  return (
    <DialogForm onSubmit={(v) => mutate({ action: "budget", ...v }, { success: "Budget saved" })} submitLabel="Save budget">
      <TextInput label="Month" name="month" type="month" defaultValue={today().slice(0, 7)} required />
      <SelectInput label="Expense account" name="account" options={S.accounts.filter((a) => a.type === "Expense").map((a) => [a.id, a.name] as [string, string])} />
      <TextInput label="Budget (PKR)" name="amount" type="number" required />
      <TextInput label="Game / project" name="game" placeholder="Optional" />
      <TextInput label="Approval reason" name="reason" required className="sm:col-span-2" hint="Recorded in the audit log as the owner's approval." />
    </DialogForm>
  );
}

/** Company exchange rates (PKR per unit), used for USD / AED bills. */
export function ExchangeRatesForm() {
  const { S } = useErp();
  const mutate = useMutate();
  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-muted-foreground">
        Bills in USD or AED use the latest rate effective on or before the bill date. Saved bills keep their rate. A rate is required before saving a foreign-currency bill.
      </p>
      <DialogForm onSubmit={(v) => mutate({ action: "exchangeRate", ...v }, { keepOpen: true, success: `${v.currency} rate saved` })} submitLabel="Add rate">
        <SelectInput label="Currency" name="currency" options={["USD", "AED"]} />
        <TextInput label="Effective from" name="date" type="date" defaultValue={today()} required />
        <TextInput label="PKR per 1 unit" name="rate" required hint="Up to 6 decimals" className="sm:col-span-2" />
      </DialogForm>
      <RatesTable S={S} />
    </div>
  );
}

export function RatesTable({ S }: { S?: ErpData }) {
  return (
    <SimpleTable
      loading={!S}
      cols={["Effective date", "Currency", { label: "PKR per unit", align: "right" }]}
      rows={[...(S?.config.rates || [])].sort((a, b) => b.date.localeCompare(a.date)).map((r) => [r.date, r.currency, r.rate])}
      empty="No exchange rates yet."
    />
  );
}
