"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import { fmt, labelType, outstanding, partyName, PARENTS, today } from "../lib/format";
import { ADDITIONAL_FORMS, isAdditionalAccount, isCreditCard } from "../lib/additional-transactions";
import { hasCustomerMessage } from "../lib/document-details";
import { DocumentNotes, PaymentTermsFields } from "./document-details";
import { AttachmentsPanel } from "./attachments-panel";
import { LINE_DOCUMENT_TYPES, lineAccountType } from "../lib/document-lines";
import { DocumentLineGrid, editableLineAmount, newLine, type EditableLine } from "./document-line-grid";
import { newTxnPath, txnForType } from "../lib/txn";
import type { Doc, ErpData } from "../lib/types";
import { useApprovals } from "../lib/workflow";
import { useUI } from "../ui/feedback";
import { InfoNote, ReadOnlyField, SelectInput, TextAreaInput, TextInput, type Option } from "../kit/fields";
import { TransactionFormLayout, type SaveMode } from "../kit/transaction-form";
import { InvoiceReviewButton } from "../dialogs/invoice-review";
import { PrintOrDownloadButton } from "../dialogs/document-pdf";
import { MakeRecurringButton } from "../screens/recurring";
import { ProjectSelect } from "./project-select";
import { TxnPage } from "./txn-page";
import { useTxnSave } from "./use-txn-save";
import { readDraft } from "../assistant/drafts";

type Values = Record<string, string>;

/** Factory for the full-page form of one document type (registered in FORM_ROUTES). */
export function docFormPage(type: string) {
  const usesLines = LINE_DOCUMENT_TYPES.includes(type);
  const purchase = txnForType(type)?.flow === "purchase";
  function DocFormPage({ id, listPath }: { id?: string; listPath: string }) {
    const params = useSearchParams();
    const draftId = !id && type === "Expense" ? params.get("draft") : null;
    return (
      <TxnPage
        id={id}
        type={type}
        listPath={listPath}
        resources={usesLines ? ["documents", "ledger", "allocations", "projects", "items"] : ["documents", "ledger", "allocations", "projects"]}
        form={(S, editing) => (purchase ? <PurchaseDocForm S={S} type={type} editing={editing} listPath={listPath} /> : <GeneralDocForm key={draftId} S={S} type={type} editing={editing} draftId={draftId} listPath={listPath} />)}
      />
    );
  }
  DocFormPage.displayName = `DocFormPage(${type})`;
  return DocFormPage;
}

function encodeLines(rows: EditableLine[]) {
  return JSON.stringify(rows);
}

function draftLines(S: ErpData, type: string, source?: Doc, editing = false): string {
  if (!LINE_DOCUMENT_TYPES.includes(type) || (editing && !source?.document_lines?.length)) return "";
  const category = lineAccountType(type);
  const defaultAccount = category === "Revenue" ? "4000" : "5000";
  if (source?.document_lines?.length) {
    return encodeLines(source.document_lines.map((line) => newLine(defaultAccount, {
      item: line.item && (editing || S.items.some((item) => item.id === line.item && item.active)) ? line.item : "",
      description: line.description,
      quantity: line.quantity,
      rate: (line.rate / 100).toFixed(2),
      account: line.account,
      game: line.game,
    })));
  }
  const sourceAccount = S.accounts.find((account) => account.id === source?.data.account && account.active && account.type === category);
  return encodeLines([newLine(sourceAccount?.id ?? defaultAccount, {
    description: source?.data.description || "",
    rate: source ? (source.amount / 100).toFixed(2) : "",
    game: source?.data.game || "",
  })]);
}

function formLines(v: Values): EditableLine[] | undefined {
  return v.documentLines ? JSON.parse(v.documentLines) as EditableLine[] : undefined;
}

function linePayload(rows?: EditableLine[]) {
  return rows?.map(({ item, description, quantity, rate, account, game }) => ({ item, description, quantity, rate, account, game }));
}

function formAmount(v: Values, rows?: EditableLine[]) {
  return rows ? (rows.reduce((sum, row) => sum + (editableLineAmount(row) ?? 0), 0) / 100).toFixed(2) : v.amount;
}

/** Values of an existing document, for editing. */
function fromDoc(base: Values, d: Doc): Values {
  const out = { ...base };
  for (const [k, val] of Object.entries({ ...d.data, date: d.date, party: d.party || "", currency: d.currency, amount: (d.amount / 100).toFixed(2) }))
    if (k in out && (typeof val === "string" || typeof val === "number")) out[k] = String(val);
  return out;
}

/** Shared plumbing: dirty tracking, saving, reset for "save and new", the edit notice. */
function useDocForm(type: string, init: () => Values) {
  const router = useRouter();
  const save = useTxnSave(type);
  const [initial, setInitial] = useState<Values>(init);
  const [v, setV] = useState<Values>(initial);
  const [saving, setSaving] = useState(false);
  const dirty = JSON.stringify(v) !== JSON.stringify(initial);
  const set = (k: string) => (e: { target: { value: string } }) => setV((s) => ({ ...s, [k]: e.target.value }));
  const submit = async (body: Record<string, unknown>, mode: SaveMode) => {
    setSaving(true);
    const doc = await save(body, mode);
    setSaving(false);
    if (doc) setInitial(v);
    return !!doc;
  };
  const reset = (blank: Values, editing?: Doc) => {
    // "Save and new" starts clean (also drops ?source= from the URL).
    router.replace(newTxnPath(type));
    if (editing) return;
    setInitial(blank);
    setV(blank);
  };
  return { v, setV, set, dirty, saving, submit, reset };
}

function EditNotice({ approvals }: { approvals: boolean }) {
  return (
    <InfoNote className="mb-5">{approvals ? "Saving resets this transaction to Draft; it needs approval again." : "Saving re-checks this transaction and approves it again."}</InfoNote>
  );
}

/** The amount, large, at the top right of the form (QBO "Balance due" / "Amount"). */
function AmountHeader({ label, currency, amount, children }: { label: string; currency: string; amount: string; children?: ReactNode }) {
  const n = Number(amount);
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b pb-5">
      <div className="min-w-0 flex-1">{children}</div>
      <div className="text-right">
        <div className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{label}</div>
        <div className="text-3xl font-bold tabular-nums">
          {currency || "PKR"} {Number.isFinite(n) ? n.toLocaleString("en-PK", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "0.00"}
        </div>
      </div>
    </div>
  );
}

const opt = (d: Doc, S: ErpData, amount = d.amount) => [d.id, `${d.number} · ${partyName(S, d.party)} · ${d.currency} ${fmt(amount)}`] as [string, string];

// ── Purchase cycle: Supplier quotation → Purchase order → Item receipt → Bill → Bill payment ─────────

const PURCHASE_NOTES: Record<string, string> = {
  "Supplier quotation": "Record the supplier's offer. Once approved, create a purchase order from it.",
  Order: "Choose an approved quotation to fetch the supplier, currency, description, quantity and amount.",
  Acceptance: "Choose a purchase order to fetch what was ordered, then confirm the goods or services received.",
  Bill: "Choose an item receipt to fetch the received details and its purchase order. Enter the supplier's invoice number and review the line items.",
  Payment: "Choose an unpaid bill to fetch the supplier and open balance. Enter the amount paid and the bank reference.",
};
const PURCHASE_SOURCE: Record<string, { prev: string; label: string }> = {
  Order: { prev: "Supplier quotation", label: "Approved supplier quotation" },
  Acceptance: { prev: "Order", label: "Approved purchase order" },
  Bill: { prev: "Acceptance", label: "Approved item receipt" },
  Payment: { prev: "Bill", label: "Unpaid bill" },
};

function purchaseSources(S: ErpData, type: string) {
  const prev = PURCHASE_SOURCE[type]?.prev;
  return S.documents.filter((d) => d.type === prev && (type === "Payment" ? d.status === "Posted" && outstanding(S, d) > 0 : d.status === "Approved"));
}

function PurchaseDocForm({ S, type, editing, listPath }: { S: ErpData; type: string; editing?: Doc; listPath: string }) {
  const approvals = useApprovals();
  const { toast } = useUI();
  const source = useSearchParams().get("source") ?? "";
  const [pending, setPending] = useState<string[]>([]);
  const quotation = type === "Supplier quotation";
  const payment = type === "Payment";
  const bill = type === "Bill";
  const receipt = type === "Acceptance";
  const sources = purchaseSources(S, type);
  const banks = S.accounts.filter((a) => a.type === "Bank");

  const fetchFrom = (id: string, base: Values): Values => {
    const d = S.documents.find((z) => z.id === id);
    if (!d) return { ...base, documentLines: draftLines(S, type), source: "", related: "", fulfilment: "", party: "", currency: quotation ? "PKR" : "", amount: "" };
    const x = d.data;
    const order = bill ? S.documents.find((entry) => entry.id === x.related && entry.amount === d.amount) : undefined;
    const lineSource = d.document_lines?.length || !order?.document_lines?.length ? d : order;
    const next: Values = {
      ...base,
      source: id,
      documentLines: draftLines(S, type, lineSource),
      related: bill ? x.related || "" : d.id,
      fulfilment: bill ? d.id : "",
      party: d.party || "",
      currency: d.currency,
      amount: ((payment ? outstanding(S, d) : d.amount) / 100).toFixed(2),
      quantity: x.quantity || "",
      description: x.description || "",
      department: x.department || "",
      due: x.due || today(),
    };
    if (payment) next.bank = banks.find((a) => a.currency === d.currency)?.id || "";
    return next;
  };

  const blank = (): Values => ({
    documentLines: draftLines(S, type),
    source: "",
    related: "",
    fulfilment: "",
    date: today(),
    party: "",
    currency: quotation ? "PKR" : "",
    account: "",
    amount: "",
    quantity: "",
    reference: "",
    due: today(),
    terms: "",
    memo: "",
    customerMessage: "",
    bank: banks[0]?.id ?? "",
    evidence: "",
    department: "",
    description: "",
  });

  const f = useDocForm(type, () => {
    let base = blank();
    let src = source;
    // A bill started from a purchase order uses that order's approved item receipt.
    if (bill && src && !sources.some((d) => d.id === src)) src = sources.find((d) => d.data.related === src)?.id || "";
    if (src && sources.some((d) => d.id === src)) base = fetchFrom(src, base);
    if (editing) {
      base = { ...fromDoc(base, editing), documentLines: draftLines(S, type, editing, true) };
      if (!quotation && !base.source) base.source = bill ? editing.data.fulfilment || "" : editing.data.related || "";
    }
    return base;
  });
  const { v, setV, set } = f;
  const rows = formLines(v);
  const fetched = S.documents.find((d) => d.id === v.source);
  const sourceOptions = fetched && !sources.some((d) => d.id === fetched.id) ? [fetched, ...sources] : sources;
  const name = labelType(type);

  const onSave = async (mode: SaveMode) => {
    if (!quotation && !v.related) {
      toast("Choose a source document first", "error");
      return false;
    }
    const { source: _source, ...rest } = v; // eslint-disable-line @typescript-eslint/no-unused-vars
    const body: Record<string, unknown> = { ...rest, type, workflow: "true", purchaseMinimal: "true", action: editing ? "edit" : "create" };
    if (!editing && pending.length) body.attachments = pending;
    body.documentLines = linePayload(rows);
    if (editing) body.id = editing.id;
    return f.submit(body, mode);
  };

  return (
    <TransactionFormLayout
      title={editing ? `${name} ${editing.number}` : name}
      type={type}
      listPath={listPath}
      dirty={f.dirty}
      saving={f.saving}
      onSave={onSave}
      onNew={() => {
        f.reset(blank(), editing);
        setPending([]);
      }}
      footerLeft={editing && !f.dirty ? <MakeRecurringButton S={S} doc={editing} /> : undefined}
    >
      {editing && <EditNotice approvals={approvals} />}
      <AmountHeader label={payment ? "Amount paid" : bill ? "Bill amount" : receipt ? "Received value" : "Amount"} currency={v.currency} amount={formAmount(v, rows)}>
        <div className="grid max-w-xl gap-4">
          {quotation ? (
            <SelectInput
              label="Supplier"
              options={[["", "Choose a supplier"], ...S.parties.filter((p) => p.type === "Supplier" && (p.active || p.id === v.party)).map((p) => [p.id, p.name] as Option)]}
              value={v.party}
              onChange={set("party")}
              required
            />
          ) : (
            <SelectInput
              label={PURCHASE_SOURCE[type].label}
              required
              options={[["", "Choose a source document"], ...sourceOptions.map((d) => opt(d, S, payment ? outstanding(S, d) : d.amount))]}
              value={v.source}
              onChange={(e) => setV((s) => fetchFrom(e.target.value, s))}
              hint={PURCHASE_NOTES[type]}
            />
          )}
        </div>
      </AmountHeader>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {!quotation && <ReadOnlyField label="Supplier" value={v.party ? partyName(S, v.party) : ""} placeholder="From the source document" />}
        <TextInput
          label={receipt ? "Receipt date" : payment ? "Payment date" : bill ? "Bill date" : quotation ? "Quotation date" : "Order date"}
          type="date"
          value={v.date}
          onChange={set("date")}
          required
        />
        {quotation ? (
          <SelectInput label="Currency" options={["PKR", "USD", "AED"]} value={v.currency} onChange={set("currency")} />
        ) : (
          <ReadOnlyField label="Currency" value={v.currency} placeholder="From the source document" />
        )}
        {bill && <PaymentTermsFields date={v.date} terms={v.terms} due={v.due} onTerms={set("terms")} onDue={set("due")} />}
        {quotation && <TextInput label="Valid until" type="date" value={v.due} onChange={set("due")} />}
        {bill && !rows && (
          <SelectInput
            label="Expense account"
            required
            options={[["", "Choose an expense account"], ...S.accounts.filter((a) => a.type === "Expense" && (a.active || a.id === v.account)).map((a) => [a.id, a.name] as Option)]}
            value={v.account}
            onChange={set("account")}
          />
        )}
        {!rows && <TextInput
          label={payment ? "Amount paid" : receipt ? "Received value" : bill ? "Bill amount" : quotation ? "Quoted amount" : "Order amount"}
          type="number"
          value={v.amount}
          onChange={set("amount")}
          required
        />}
        {!rows && !payment && <TextInput label={receipt ? "Quantity received" : "Quantity"} value={v.quantity} onChange={set("quantity")} />}
        {bill ? (
          <TextInput label="Supplier's invoice no." value={v.reference} onChange={set("reference")} required />
        ) : (
          <TextInput
            label={quotation ? "Quotation reference" : payment ? "Payment reference" : receipt ? "Delivery note reference" : "Order reference"}
            value={v.reference}
            onChange={set("reference")}
          />
        )}
        {payment && (
          <>
            <SelectInput label="Pay from (bank or cash)" options={banks.map((a) => [a.id, `${a.name} · ${a.currency}`] as Option)} value={v.bank} onChange={set("bank")} />
            <TextInput label="Bank reference / evidence" value={v.evidence} onChange={set("evidence")} required />
          </>
        )}
        <TextInput label="Department" value={v.department} onChange={set("department")} />
        {!rows && <TextAreaInput
          className="sm:col-span-2 lg:col-span-4"
          label={receipt ? "What was received" : payment ? "Payment description" : "Items / services"}
          value={v.description}
          onChange={set("description")}
          required
        />}
      </div>
      {rows && <DocumentLineGrid S={S} type={type} currency={v.currency} rows={rows} onChange={(value) => setV((current) => ({ ...current, documentLines: encodeLines(value) }))} />}

      {fetched && (
        <InfoNote className="mt-5">
          Fetched from <strong>{fetched.number}</strong> ({labelType(fetched.type)}).{" "}
          {payment ? `Open balance: ${fetched.currency} ${fmt(outstanding(S, fetched))}.` : `Approved value: ${fetched.currency} ${fmt(fetched.amount)}.`}
          {bill && <> Purchase order: {S.documents.find((z) => z.id === fetched.data.related)?.number || "—"}.</>}
        </InfoNote>
      )}
      <DocumentNotes memo={v.memo} onMemo={set("memo")} />
      <AttachmentsPanel document={editing?.id} pending={pending} onPending={setPending} />
    </TransactionFormLayout>
  );
}

// ── Everything else: expense, transfer, supplier credit and the sales cycle ────────────────────────

const GENERAL_NOTES: Record<string, string> = {
  Expense: "Money paid straight from a bank or cash account, recorded against an expense account.",
  Transfer: "Move money between two bank or cash accounts in the same currency.",
  "Supplier credit": "A credit from a supplier against a posted bill. It reduces what you owe.",
  "Sales quotation": "An estimate for a customer. Once approved, turn it into a sales order.",
  "Sales order": "Choose an approved estimate to fetch the customer and amount.",
  Delivery: "Confirm the goods delivered or the service completed for a sales order.",
  Invoice: "Choose the sales order and its approved delivery, then review the line items.",
  Receipt: "Choose an open invoice to fetch the customer and balance due, then the bank account it was paid into.",
  "Customer credit": "A credit note against a posted invoice. It reduces what the customer owes.",
};

function GeneralDocForm({ S, type, editing, draftId, listPath }: { S: ErpData; type: string; editing?: Doc; draftId: string | null; listPath: string }) {
  const approvals = useApprovals();
  const params = useSearchParams();
  const source = params.get("source") ?? "";
  // "Create expense" on the Receipts page opens this form with ?attachment=<id>.
  const fromReceipt = params.get("attachment");
  const [pending, setPending] = useState<string[]>(() => (fromReceipt && !editing ? [fromReceipt] : []));
  const sales = txnForType(type)?.flow === "sales";
  const extra = ADDITIONAL_FORMS[type];
  const refund = type === "Refund receipt";
  const banks = S.accounts.filter((a) => a.type === "Bank");
  const parents = PARENTS[type];
  const needsBank = !!extra?.bankLabel || ["Expense", "Receipt", "Transfer"].includes(type);
  const settles = type === "Receipt" || type === "Customer credit" || type === "Supplier credit";
  const refundable = (sale: Doc) => sale.amount - S.documents
    .filter((entry) => entry.type === "Refund receipt" && entry.status === "Posted" && entry.data.related === sale.id)
    .reduce((total, entry) => total + entry.amount, 0);

  const fromSource = (id: string, base: Values): Values => {
    const selected = S.documents.find((d) => d.id === id);
    const delivery = type === "Invoice" && selected?.type === "Delivery" ? selected : undefined;
    const src = delivery ? S.documents.find((d) => d.id === delivery.data.related) : selected;
    if (!src) return { ...base, related: "", delayedSource: type === "Invoice" ? "" : base.delayedSource, fulfilment: "", documentLines: draftLines(S, type) };
    const x = src.data;
    const charge = type === "Invoice" && src.type === "Delayed charge";
    const credit = type === "Customer credit" && src.type === "Delayed credit";
    const delayedCredit = type === "Customer credit" ? S.documents.find((d) => d.id === base.delayedSource) : undefined;
    const next: Values = {
      ...base,
      related: credit ? "" : src.id,
      delayedSource: charge || credit ? src.id : delayedCredit?.id ?? "",
      documentLines: draftLines(S, type, delivery && delivery.amount !== src.amount ? delivery : src),
      party: src.party || "",
      currency: src.currency,
      rate: x.rate || "1",
      amount: ((credit || charge ? src.amount : delayedCredit?.amount ?? (refund ? refundable(src) : settles ? outstanding(S, src) : src.amount)) / 100).toFixed(2),
      account: delayedCredit?.data.account || (type === "Supplier credit" ? base.account : x.account || base.account),
      game: x.game || "",
      department: x.department || "",
      description: x.description || base.description,
    };
    if (type === "Invoice") {
      const fulfil = S.documents.find((z) => z.type === "Delivery" && (z.data.related === src.id || z.data.fulfilment === src.id) && z.status === "Approved");
      next.fulfilment = delivery?.id ?? fulfil?.id ?? "";
    }
    if (type === "Receipt" || refund) next.bank = banks.find((a) => a.currency === src.currency)?.id || base.bank;
    return next;
  };

  const blank = (): Values => ({
    documentLines: draftLines(S, type),
    date: today(),
    currency: "PKR",
    rate: "1",
    amount: "",
    due: today(),
    terms: "",
    memo: "",
    customerMessage: "",
    party: "",
    account: extra ? (extra.account === "Revenue" ? "4000" : extra.account === "Expense" ? "5000" : "") : sales || type === "Invoice" || type === "Customer credit" ? "4000" : type === "Transfer" ? "" : "5000",
    bank: type === "Credit card credit" ? "" : banks[0]?.id ?? "",
    related: "",
    delayedSource: "",
    fulfilment: "",
    reference: "",
    evidence: "",
    game: "",
    department: "",
    quantity: "",
    description: "",
    reason: "",
  });

  const f = useDocForm(type, () => {
    let base = blank();
    if (source) base = fromSource(source, base);
    if (editing) base = { ...fromDoc(base, editing), documentLines: draftLines(S, type, editing, true) };
    const draft = readDraft(draftId, "expense");
    if (draft) {
      const { payee, ...fields } = draft.fields;
      base = {
        ...base,
        ...fields,
        party: payee,
        rate: fields.currency === "PKR" ? "1" : "",
        documentLines: encodeLines([newLine(fields.account, {
          rate: fields.amount,
          description: fields.description,
          game: fields.game,
        })]),
      };
    }
    return base;
  });
  const { v, setV, set } = f;
  const rows = formLines(v);

  const partyType = extra?.party ?? (sales ? "Customer" : type === "Supplier credit" ? "Supplier" : undefined);
  const parties = S.parties.filter((p) => (p.active || p.id === v.party) && (!partyType || p.type === partyType));
  const accountFilter = (a: ErpData["accounts"][number]) =>
    extra ? isAdditionalAccount(type, a, v.currency) : ["Expense", "Supplier credit"].includes(type)
      ? a.type === "Expense"
      : ["Invoice", "Customer credit"].includes(type)
        ? a.type === "Revenue"
        : type === "Transfer"
          ? a.type === "Bank" && a.id !== v.bank
          : !["1100", "2000"].includes(a.id);
  const accounts = S.accounts.filter((a) => (a.active || a.id === v.account) && accountFilter(a));
  const paymentAccounts = type === "Credit card credit"
    ? S.accounts.filter((a) => a.active && isCreditCard(a, v.currency))
    : extra ? banks.filter((a) => a.active && a.currency === v.currency) : banks;
  const sourceDocs = parents
    ? S.documents.filter((d) => (parents.includes(d.type) || (type === "Invoice" && d.type === "Delayed charge")) && (refund ? d.status === "Posted" && refundable(d) > 0 : settles ? d.status === "Posted" && outstanding(S, d) > 0 : ["Approved", "Posted"].includes(d.status)) || d.id === v.related)
    : [];
  const name = labelType(type);
  const amountLabel = refund ? "Refund amount" : type === "Receipt" ? "Amount received" : type === "Transfer" ? "Transfer amount" : type === "Expense" ? "Amount paid" : "Amount";

  const onSave = async (mode: SaveMode) => {
    const body: Record<string, unknown> = { ...v, type, workflow: sales ? "true" : "", action: editing ? "edit" : "create" };
    if (!editing && pending.length) body.attachments = pending;
    body.documentLines = linePayload(rows);
    if (v.currency === "PKR") body.rate = "1";
    if (editing) body.id = editing.id;
    return f.submit(body, mode);
  };

  return (
    <TransactionFormLayout
      title={editing ? `${name} ${editing.number}` : name}
      type={type}
      listPath={listPath}
      dirty={f.dirty}
      saving={f.saving}
      onSave={onSave}
      onNew={() => {
        f.reset(blank(), editing);
        setPending([]);
      }}
      footerLeft={
        editing && !f.dirty ? (
          <>
            <PrintOrDownloadButton doc={editing} />
            {type === "Invoice" && <InvoiceReviewButton doc={editing} email={S.parties.find((party) => party.id === editing.party)?.email} />}
            <MakeRecurringButton S={S} doc={editing} />
          </>
        ) : undefined
      }
    >
      {editing && <EditNotice approvals={approvals} />}
      <AmountHeader label={amountLabel} currency={v.currency} amount={formAmount(v, rows)}>
        <div className="grid max-w-xl gap-4 sm:grid-cols-2">
          {type === "Transfer" ? (
            <>
              <SelectInput label="Transfer funds from" options={banks.map((a) => [a.id, `${a.name} · ${a.currency}`] as Option)} value={v.bank} onChange={set("bank")} />
              <SelectInput label="Transfer funds to" required options={[["", "Choose an account"], ...accounts.map((a) => [a.id, `${a.name} · ${a.currency}`] as Option)]} value={v.account} onChange={set("account")} />
            </>
          ) : (
            <SelectInput
              label={sales || extra?.party ? "Customer" : extra || type === "Expense" ? "Payee (optional)" : "Supplier"}
              options={[["", sales || settles || extra?.party ? `Choose a ${sales || extra?.party ? "customer" : "supplier"}` : "No payee"], ...parties.map((p) => [p.id, partyType ? p.name : `${p.name} · ${p.type}`] as Option)]}
              value={v.party}
              onChange={set("party")}
              required={sales || settles || !!extra?.party}
              className={parents ? "" : "sm:col-span-2"}
            />
          )}
          {parents && (
            <SelectInput
              label={type === "Receipt" || type === "Customer credit" ? "Invoice" : type === "Supplier credit" ? "Bill" : refund ? "Sales receipt" : "Previous step"}
              options={[["", "Choose a source document"], ...sourceDocs.map((d) => opt(d, S, refund ? refundable(d) : settles ? outstanding(S, d) : d.amount))]}
              value={v.related}
              onChange={(e) => setV((s) => fromSource(e.target.value, s))}
              required={settles || sales || refund}
            />
          )}
        </div>
        <p className="mt-2 max-w-xl text-xs text-muted-foreground">{extra?.description ?? GENERAL_NOTES[type]}</p>
      </AmountHeader>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <TextInput label={type === "Receipt" ? "Payment date" : type === "Sales quotation" ? "Estimate date" : `${name} date`} type="date" value={v.date} onChange={set("date")} required />
        {type === "Invoice" && <PaymentTermsFields date={v.date} terms={v.terms} due={v.due} onTerms={set("terms")} onDue={set("due")} />}
        {["Sales quotation", "Sales order"].includes(type) && (
          <TextInput label={type === "Sales quotation" ? "Expiry date" : "Due date"} type="date" value={v.due} onChange={set("due")} />
        )}
        <SelectInput label="Currency" options={["PKR", "USD", "AED"]} value={v.currency} onChange={set("currency")} />
        {v.currency !== "PKR" && <TextInput label={`PKR per 1 ${v.currency}`} value={v.rate} onChange={set("rate")} required hint="Up to 6 decimals" />}
        {needsBank && type !== "Transfer" && (
          <SelectInput
            label={extra?.bankLabel ?? (type === "Receipt" ? "Deposit to" : "Payment account")}
            options={extra ? [["", "Choose an account"], ...paymentAccounts.map((a): Option => [a.id, a.name])] : paymentAccounts.map((a): Option => [a.id, `${a.name} · ${a.currency}`])}
            required={!!extra}
            value={v.bank}
            onChange={set("bank")}
          />
        )}
        {!rows && type !== "Transfer" && type !== "Receipt" && (
          <SelectInput
            label={extra?.accountLabel ?? (type === "Expense" || type === "Supplier credit" ? "Category (expense account)" : "Income account")}
            options={extra ? [["", "Choose an account"], ...accounts.map((a): Option => [a.id, `${a.id} · ${a.name}`])] : accounts.map((a): Option => [a.id, `${a.id} · ${a.name}`])}
            required={!!extra}
            value={v.account}
            onChange={set("account")}
          />
        )}
        {!rows && <TextInput label={amountLabel} type="number" value={v.amount} onChange={set("amount")} required />}
        {type === "Invoice" && !v.delayedSource && (
          <SelectInput
            label="Delivery / service completion"
            options={[
              ["", "Choose an approved delivery"],
              ...S.documents.filter((d) => d.type === "Delivery" && (d.status === "Approved" || d.id === v.fulfilment) && (!v.related || d.data.related === v.related)).map((d) => [d.id, d.number] as Option),
            ]}
            value={v.fulfilment}
            onChange={set("fulfilment")}
            required
          />
        )}
        <TextInput label={type === "Cheque" ? "Cheque number" : sales ? "Customer reference" : "Reference no."} required={type === "Cheque"} value={v.reference} onChange={set("reference")} />
        {type === "Receipt" && <TextInput label="Receipt evidence / bank reference" value={v.evidence} onChange={set("evidence")} required />}
        {!rows && ["Sales quotation", "Sales order", "Delivery", "Invoice"].includes(type) && <TextInput label="Quantity" value={v.quantity} onChange={set("quantity")} />}
        <ProjectSelect label="Project" projects={S.projects} value={v.game} onChange={set("game")} />
        <TextInput label="Department" value={v.department} onChange={set("department")} />
        {!rows && <TextAreaInput className="sm:col-span-2 lg:col-span-4" label={sales ? "Description of products / services" : "Description"} value={v.description} onChange={set("description")} required />}
      </div>
      {rows && <DocumentLineGrid S={S} type={type} currency={v.currency} rows={rows} onChange={(value) => setV((current) => ({ ...current, documentLines: encodeLines(value) }))} />}
      <DocumentNotes memo={v.memo} onMemo={set("memo")} message={v.customerMessage} onMessage={hasCustomerMessage(type) ? set("customerMessage") : undefined} />
      <AttachmentsPanel document={editing?.id} pending={pending} onPending={setPending} />
      <p className="mt-5 text-xs text-muted-foreground">No tax is applied. Exchange rates are entered manually.</p>
    </TransactionFormLayout>
  );
}
