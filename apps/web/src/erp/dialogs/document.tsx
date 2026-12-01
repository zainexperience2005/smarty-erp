"use client";

import { InvoiceReviewButton } from "./invoice-review";
import { MakeRecurringButton } from "../screens/recurring";
import { Fragment, useState } from "react";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useErp } from "../lib/api";
import { accountName, fmt, labelType, money, outstanding, partyName, POSTABLE, today } from "../lib/format";
import { AttachmentsPanel } from "../txn/attachments-panel";
import { EDITABLE, NEXT_STEP, txnForType } from "../lib/txn";
import type { Doc, ErpData } from "../lib/types";
import { useErpActions } from "../actions";
import { useMutate } from "../ui/feedback";
import { StatusBadge } from "../kit/status-badge";
import { DetailGrid, SectionTitle, SimpleTable } from "../kit/simple-table";
import { DialogActions, TextAreaInput, TextInput } from "../kit/fields";

/** Title for the document dialog: its number, once the documents have loaded. */
export function DocTitle({ id }: { id: string }) {
  const { S } = useErp(["documents"]);
  const d = S?.documents.find((z) => z.id === id);
  return <>{d ? `${labelType(d.type)} ${d.number}` : "Transaction"}</>;
}

/** Everything about one transaction: details, ledger lines, history, cycle links and the next actions. */
export function DocumentDetail({ id }: { id: string }) {
  const { S } = useErp(["documents", "ledger", "audit", "allocations"]);
  if (!S)
    return (
      <div className="flex flex-col gap-4" aria-busy="true">
        <Skeleton className="h-6 w-24" />
        <div className="grid gap-3 sm:grid-cols-3">
          {Array.from({ length: 9 }, (_, i) => (
            <Skeleton key={i} className="h-10" />
          ))}
        </div>
        <Skeleton className="h-32" />
      </div>
    );
  const d = S.documents.find((z) => z.id === id);
  if (!d) return <p className="text-muted-foreground">This transaction is no longer available.</p>;
  return <Detail S={S} d={d} />;
}

function Detail({ S, d }: { S: ErpData; d: Doc }) {
  const { view } = useErpActions();
  const x = d.data;
  const lines = S.ledger.filter((l) => l.document === d.id);
  const linked = S.documents.filter((z) => z.data.related === d.id || z.data.fulfilment === d.id);
  const history = S.audit.filter((a) => a.record === d.id);
  const settles = ["Bill", "Invoice"].includes(d.type);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <StatusBadge status={d.status} />
        <span className="text-2xl font-bold tabular-nums">
          {d.currency} {fmt(d.amount)}
        </span>
        {settles && d.status === "Posted" && (
          <span className="text-sm text-muted-foreground">
            Open balance {d.currency} {fmt(outstanding(S, d))}
          </span>
        )}
      </div>

      <DetailGrid
        items={[
          ["Type", labelType(d.type)],
          ["Date", d.date],
          ["Customer / supplier", partyName(S, d.party)],
          ["PKR equivalent", x.preinvoice ? "Valued at bill stage" : money(d.base)],
          ["Exchange rate", x.rate ?? ""],
          ["Due date", x.due ?? ""],
          ...(x.terms ? [["Payment terms", x.terms] as [string, string]] : []),
          ...(!d.document_lines?.length ? [["Account", x.account ? accountName(S, x.account) : ""] as [string, string]] : []),
          ["Bank / cash", x.bank ? accountName(S, x.bank) : ""],
          ["Reference", x.reference ?? ""],
          ["Execution evidence", x.evidence ?? ""],
          ["Source document", S.documents.find((z) => z.id === x.related)?.number ?? ""],
          ["Receipt / delivery", S.documents.find((z) => z.id === x.fulfilment)?.number ?? ""],
          ["Game / project", x.game ?? ""],
          ["Department", x.department ?? ""],
          ["Quantity", x.quantity ?? ""],
        ]}
      />
      {(x.description || x.reason) && (
        <div className="rounded-lg bg-muted/40 px-3 py-2.5 text-sm">
          {x.description && <p className="whitespace-pre-wrap">{x.description}</p>}
          {x.reason && <p className="mt-1 text-muted-foreground">Exception reason: {x.reason}</p>}
        </div>
      )}

      {(x.memo || x.customerMessage) && (
        <div className="grid gap-4 sm:grid-cols-2">
          {x.memo && <section><SectionTitle>Internal memo</SectionTitle><p className="break-words whitespace-pre-wrap">{x.memo}</p></section>}
          {x.customerMessage && <section><SectionTitle>Message to customer</SectionTitle><p className="break-words whitespace-pre-wrap">{x.customerMessage}</p></section>}
        </div>
      )}

      <AttachmentsPanel document={d.id} className="mt-0" />
      <CycleTrace S={S} d={d} onOpen={view} />

      {!!d.document_lines?.length && (
        <section>
          <SectionTitle>Products &amp; services</SectionTitle>
          <SimpleTable
            cols={["Description", { label: "Qty", align: "right" }, { label: "Rate", align: "right" }, { label: "Amount", align: "right" }, "Account", "Game / project"]}
            rows={d.document_lines.map((line) => [line.description, line.quantity, fmt(line.rate), fmt(line.amount), accountName(S, line.account), line.game])}
          />
        </section>
      )}

      {d.type === "Journal" && (
        <section>
          <SectionTitle>Journal lines</SectionTitle>
          <SimpleTable
            dense
            cols={["Account", "Description", { label: "Debit PKR", align: "right" }, { label: "Credit PKR", align: "right" }]}
            rows={(x.lines || []).map((l) => [accountName(S, l.account), l.memo || "", l.debit && l.debit !== "0" ? l.debit : "", l.credit && l.credit !== "0" ? l.credit : ""])}
          />
        </section>
      )}

      {lines.length > 0 && (
        <section>
          <SectionTitle>Ledger entries</SectionTitle>
          <SimpleTable
            dense
            cols={["Date", "Account", { label: "Debit PKR", align: "right" }, { label: "Credit PKR", align: "right" }]}
            rows={lines.map((l) => [l.date, accountName(S, l.account), l.debit ? fmt(l.debit) : "", l.credit ? fmt(l.credit) : ""])}
          />
        </section>
      )}

      {linked.length > 0 && (
        <section>
          <SectionTitle>Linked transactions</SectionTitle>
          <SimpleTable
            dense
            cols={["No.", "Type", "Date", { label: "Amount", align: "right" }, "Status"]}
            rows={linked.map((z) => [
              <Button key="n" variant="link" className="h-auto p-0" onClick={() => view(z.id)}>
                {z.number}
              </Button>,
              labelType(z.type),
              z.date,
              `${z.currency} ${fmt(z.amount)}`,
              <StatusBadge key="s" status={z.status} />,
            ])}
          />
        </section>
      )}

      <section>
        <SectionTitle>History</SectionTitle>
        <SimpleTable
          dense
          cols={["When", "Action", "Detail"]}
          rows={history.map((a) => [new Date(a.created).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }), a.action, <span key="d" className="break-all whitespace-normal">{a.detail ?? ""}</span>])}
          empty="No history recorded."
        />
      </section>

      <div className="-mx-5 -mb-5 flex flex-wrap items-center justify-end gap-2 rounded-b-xl border-t bg-muted/40 px-5 py-3">
        <DocumentActions S={S} d={d} />
        <NextStep S={S} d={d} />
      </div>
    </div>
  );
}

/** Quotation → Purchase order → Item receipt → Bill → Payment (and the sales equivalent), as chips. */
function CycleTrace({ S, d, onOpen }: { S: ErpData; d: Doc; onOpen: (id: string) => void }) {
  const flow = txnForType(d.type)?.flow;
  if (flow !== "purchase" && flow !== "sales") return null;
  const chain: Doc[] = [];
  const seen = new Set<string>();
  let current: Doc | undefined = d;
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    chain.unshift(current);
    const x: Doc["data"] = current.data;
    current = S.documents.find((z) => z.id === (current!.type === "Bill" && x.fulfilment ? x.fulfilment : x.related));
  }
  if (chain.length < 2) return null;
  return (
    <section>
      <SectionTitle>{flow === "purchase" ? "Purchase cycle" : "Sales cycle"}</SectionTitle>
      <div className="flex flex-wrap items-center gap-1.5">
        {chain.map((z, i) => (
          <Fragment key={z.id}>
            {i > 0 && <ArrowRight className="size-3.5 text-muted-foreground" aria-hidden />}
            <Button variant={z.id === d.id ? "secondary" : "outline"} size="sm" onClick={() => onOpen(z.id)} aria-current={z.id === d.id ? "true" : undefined}>
              {labelType(z.type)} · {z.number}
            </Button>
          </Fragment>
        ))}
      </div>
    </section>
  );
}

function NextStep({ S, d }: { S: ErpData; d: Doc }) {
  const { create } = useErpActions();
  const next = NEXT_STEP[d.type];
  if (!next || !["Approved", "Posted"].includes(d.status)) return null;
  if (["Bill", "Invoice"].includes(d.type) && (d.status !== "Posted" || outstanding(S, d) <= 0)) return null;
  // An invoice is raised against the sales order the delivery fulfilled.
  const source = d.type === "Delivery" ? S.documents.find((x) => x.id === d.data.related) : d;
  if (!source) return null;
  if (["Delayed charge", "Delayed credit"].includes(d.type) && S.documents.some((entry) => entry.data.delayedSource === d.id && !["Cancelled", "Reversed"].includes(entry.status))) return null;
  return (
    <Button size="lg" onClick={() => create(next, source.id)}>
      {d.type === "Bill" ? "Pay bill" : d.type === "Invoice" ? "Receive payment" : `Create ${labelType(next).toLowerCase()}`} <ArrowRight aria-hidden />
    </Button>
  );
}

function DocumentActions({ S, d }: { S: ErpData; d: Doc }) {
  const { edit, transition, deleteEntry } = useErpActions();
  const initiator = d.creator === (S.currentUser?.id || S.config.owner);
  const owner = S.currentUser?.isOwner === true;
  return (
    <>
      {owner && ["Draft", "Submitted", "Approved", "Cancelled"].includes(d.status) && (
        <Button variant="destructive" size="lg" onClick={() => deleteEntry(d)} className="mr-auto">
          Delete
        </Button>
      )}
      {initiator && EDITABLE.includes(d.status) && (
        <Button variant="outline" size="lg" onClick={() => transition(d, "Cancelled")}>
          Cancel transaction
        </Button>
      )}
      {d.type === "Invoice" && <InvoiceReviewButton doc={d} email={S.parties.find((party) => party.id === d.party)?.email} />}
      <MakeRecurringButton S={S} doc={d} />
      {initiator && d.status === "Posted" && (
        <Button variant="outline" size="lg" onClick={() => transition(d, "Reversed")}>
          Reverse
        </Button>
      )}
      {initiator && EDITABLE.includes(d.status) && (
        <Button variant="outline" size="lg" onClick={() => edit(d)}>
          Edit
        </Button>
      )}
      {initiator && d.status === "Draft" && (
        <Button size="lg" onClick={() => transition(d, "Submitted")}>
          Submit for approval
        </Button>
      )}
      {owner && d.status === "Submitted" && (
        <Button size="lg" onClick={() => transition(d, "Approved")}>
          Approve
        </Button>
      )}
      {initiator && d.status === "Approved" && POSTABLE.includes(d.type) && (
        <Button size="lg" onClick={() => transition(d, "Posted")}>
          Post to ledger
        </Button>
      )}
    </>
  );
}

/** Reversal: date + reason, posts equal and opposite ledger lines. */
export function ReverseForm({ doc }: { doc: Doc }) {
  const mutate = useMutate();
  const [busy, setBusy] = useState(false);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        const f = Object.fromEntries(new FormData(e.currentTarget));
        setBusy(true);
        await mutate({ action: "transition", id: doc.id, next: "Reversed", reason: f.reason, date: f.date }, { success: `${doc.number} reversed` });
        setBusy(false);
      }}
    >
      <p className="mb-4 text-sm">
        Reversing <strong>{doc.number}</strong> posts equal and opposite ledger lines on the date you choose. The original entry stays in the ledger history.
      </p>
      <div className="grid gap-4">
        <TextInput label="Reversal date" name="date" type="date" defaultValue={today()} required />
        <TextAreaInput label="Reason for reversal" name="reason" required />
      </div>
      <DialogActions busy={busy} submitLabel="Reverse entry" busyLabel="Reversing…" />
    </form>
  );
}

export function DeleteEntryForm({ doc }: { doc: Doc }) {
  const mutate = useMutate();
  const [busy, setBusy] = useState(false);
  return (
    <>
      <div className="flex flex-col gap-2 text-sm">
        <p>
          Move <strong>{doc.number}</strong> to Deleted entries? It disappears from lists. An owner can restore it as a draft from Settings → Tools.
        </p>
        <p className="text-muted-foreground">Posted or linked financial entries are protected. This action is recorded in the audit log.</p>
      </div>
      <DialogActions
        destructive
        busy={busy}
        submitLabel="Delete entry"
        busyLabel="Deleting…"
        cancelLabel="Keep entry"
        onSubmit={async () => {
          setBusy(true);
          await mutate({ action: "deleteDocument", id: doc.id }, { success: `${doc.number} deleted` });
          setBusy(false);
        }}
      />
    </>
  );
}
