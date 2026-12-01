/**
 * What a document PDF shows (CLAUDE.md Phase 11.5), as plain data. The pdfkit renderer
 * (src/server/erp/document-pdf.ts) only draws it, so the figures can be tested without reading PDFs.
 */
import { customerStatement } from "../reports/reports";
import { fmt, outstanding, partyName } from "./format";
import type { Doc, ErpData } from "./types";

export type PdfColumn = { label: string; align?: "left" | "right"; /** Share of the table width. */ width: number };
export type PdfModel = {
  /** "Invoice", "Purchase order", "Statement" … */
  title: string;
  number: string;
  /** "Bill to", "Supplier", "Customer" … */
  partyLabel: string;
  party: { name: string; email: string; address: string } | null;
  /** Label / value pairs shown beside the party: dates, terms, reference, status. */
  details: [string, string][];
  columns: PdfColumn[];
  rows: string[][];
  /** Right-aligned totals; `strong` rows are bold (Total, Balance due). */
  totals: { label: string; value: string; strong?: boolean }[];
  message: string;
  /** Short notes under the totals (e.g. "Prices are not shown on a delivery note"). */
  notes: string[];
  filename: string;
};

/** Document types with a PDF, and their printed titles (QBO names). */
export const PDF_TITLES: Record<string, string> = {
  Invoice: "Invoice",
  "Sales quotation": "Estimate",
  "Sales order": "Sales order",
  Delivery: "Delivery note",
  "Customer credit": "Credit note",
  "Sales receipt": "Sales receipt",
  "Refund receipt": "Refund receipt",
  Receipt: "Payment receipt",
  Order: "Purchase order",
  Bill: "Bill",
  Payment: "Remittance advice",
};
const SUPPLIER_TYPES = new Set(["Order", "Bill", "Payment"]);

export const hasPdf = (type: string) => type in PDF_TITLES;

const amount = (currency: string, minor: number) => `${currency} ${fmt(minor)}`;
const fileName = (kind: string, number: string) => `${kind}-${number}`.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/-+/g, "-") + ".pdf";

function party(S: Pick<ErpData, "parties">, id: string | null | undefined) {
  const p = S.parties.find((x) => x.id === id);
  return p ? { name: p.name, email: p.email ?? "", address: p.address ?? "" } : null;
}

/** The PDF content for one document. Throws for types without a PDF. */
export function documentPdfModel(S: ErpData, d: Doc): PdfModel {
  const title = PDF_TITLES[d.type];
  if (!title) throw new Error(`No PDF for ${d.type}`);
  const supplier = SUPPLIER_TYPES.has(d.type);
  const isPayment = d.type === "Receipt" || d.type === "Payment";
  const details: [string, string][] = [[`${title === "Remittance advice" ? "Payment" : title} date`, d.date]];
  if (d.data.due && ["Invoice", "Bill"].includes(d.type)) details.push(["Due date", d.data.due]);
  if (d.data.terms) details.push(["Terms", d.data.terms]);
  if (d.data.reference) details.push(["Reference", d.data.reference]);
  if (!["Posted", "Approved"].includes(d.status)) details.push(["Status", d.status]);

  let columns: PdfColumn[];
  let rows: string[][];
  const notes: string[] = [];
  const totals: PdfModel["totals"] = [];

  if (isPayment) {
    // A payment lists what it settled.
    columns = [{ label: "Date", width: 0.16 }, { label: "Applied to", width: 0.54 }, { label: "Amount applied", align: "right", width: 0.3 }];
    const applied = S.allocations.filter((a) => a.source === d.id);
    rows = applied.map((a) => {
      const target = S.documents.find((x) => x.id === a.target);
      return [target?.date ?? "", target ? `${PDF_TITLES[target.type] ?? target.type} ${target.number}` : a.target, amount(d.currency, a.amount)];
    });
    const used = applied.reduce((s, a) => s + a.amount, 0);
    if (!rows.length) rows = [["", d.data.description || "Payment on account", amount(d.currency, d.amount)]];
    totals.push({ label: d.type === "Receipt" ? "Amount received" : "Amount paid", value: amount(d.currency, d.amount), strong: true });
    if (applied.length && d.amount - used > 0) totals.push({ label: "Not yet applied", value: amount(d.currency, d.amount - used) });
  } else {
    const lines = d.document_lines?.length
      ? d.document_lines.map((l) => ({
          description: l.description || S.items?.find((i) => i.id === l.item)?.name || "Item",
          quantity: l.quantity,
          rate: l.rate,
          amount: l.amount,
        }))
      : [{ description: d.data.description || d.data.memo || title, quantity: "1", rate: d.amount, amount: d.amount }];
    if (d.type === "Delivery") {
      columns = [{ label: "Description", width: 0.8 }, { label: "Qty", align: "right", width: 0.2 }];
      rows = lines.map((l) => [l.description, l.quantity]);
      notes.push("Quantities delivered. Prices are on the invoice.");
    } else {
      columns = [
        { label: "Description", width: 0.52 },
        { label: "Qty", align: "right", width: 0.1 },
        { label: "Rate", align: "right", width: 0.18 },
        { label: "Amount", align: "right", width: 0.2 },
      ];
      rows = lines.map((l) => [l.description, l.quantity, fmt(l.rate), fmt(l.amount)]);
      const subtotal = lines.reduce((s, l) => s + l.amount, 0);
      totals.push({ label: "Subtotal", value: amount(d.currency, subtotal) });
      totals.push({ label: "Total", value: amount(d.currency, d.amount), strong: true });
      if (d.type === "Invoice" || d.type === "Bill") {
        const due = d.status === "Posted" ? outstanding(S, d) : d.amount;
        totals.push({ label: "Amount paid", value: amount(d.currency, d.amount - due) });
        totals.push({ label: "Balance due", value: amount(d.currency, due), strong: true });
      }
    }
  }

  const salesSide = !supplier;
  return {
    title,
    number: d.number,
    partyLabel: d.type === "Invoice" || d.type === "Sales quotation" ? "Bill to" : supplier ? "Supplier" : d.type === "Delivery" ? "Deliver to" : "Customer",
    party: party(S, d.party),
    details,
    columns,
    rows,
    totals,
    message: salesSide ? (d.data.customerMessage ?? "") : "",
    notes,
    filename: fileName(title, d.number),
  };
}

/** A customer statement for a period (the Customer statement report as a PDF). */
export function statementPdfModel(S: ErpData, customer: string, from: string, to: string): PdfModel {
  const result = customerStatement(S, { from, to, party: customer });
  const p = party(S, customer);
  if (!p) throw new Error("Customer not found");
  const money = new Set(result.cols.flatMap((c, i) => (c.money ? [i] : [])));
  const widths = [0.13, 0.27, 0.16, 0.1, 0.16, 0.18];
  return {
    title: "Statement",
    number: "",
    partyLabel: "Customer",
    party: p,
    details: [["Period", `${from} – ${to}`], ["Statement date", to]],
    columns: result.cols.map((c, i) => ({ label: c.label, align: c.money ? "right" : "left", width: widths[i] ?? 0.15 })),
    rows: result.rows.map((r) => r.cells.map((v, i) => (v === null ? "" : money.has(i) && typeof v === "number" ? fmt(v) : String(v)))),
    totals: [],
    message: "",
    notes: result.note ? [result.note] : [],
    filename: fileName("statement", `${partyName(S, customer)}-${to}`),
  };
}
