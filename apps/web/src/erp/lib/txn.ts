/**
 * Every transaction type the engine supports, with its QBO-style name, its full-page form slug
 * (/app/<slug>/new, /app/<slug>/<id>) and the list it belongs to. Engine type names are unchanged.
 */
export type TxnDef = {
  /** Engine document type. */
  type: string;
  /** Full-page form route: /app/<slug>/new. */
  slug: string;
  /** Name shown in the UI (CLAUDE.md §4 renames, e.g. Journal → Journal entry). */
  label: string;
  /** List page that ✕ and "save and close" return to. */
  list: string;
  /** "purchase" = Quotation → PO → Item receipt → Bill → Bill payment (fetches its source document). */
  flow: "purchase" | "sales" | "none";
};

export const TXNS: TxnDef[] = [
  { type: "Sales receipt", slug: "salesreceipt", label: "Sales receipt", list: "/app/sales", flow: "none" },
  { type: "Refund receipt", slug: "refundreceipt", label: "Refund receipt", list: "/app/sales", flow: "none" },
  { type: "Delayed charge", slug: "delayedcharge", label: "Delayed charge", list: "/app/sales", flow: "none" },
  { type: "Delayed credit", slug: "delayedcredit", label: "Delayed credit", list: "/app/sales", flow: "none" },
  { type: "Cheque", slug: "cheque", label: "Cheque", list: "/app/expenses", flow: "none" },
  { type: "Credit card credit", slug: "creditcardcredit", label: "Credit card credit", list: "/app/expenses", flow: "none" },
  { type: "Pay down credit card", slug: "paydowncreditcard", label: "Pay down credit card", list: "/app/expenses", flow: "none" },
  { type: "Bank deposit", slug: "bankdeposit", label: "Bank deposit", list: "/app/sales", flow: "none" },
  { type: "Journal", slug: "journalentry", label: "Journal entry", list: "/app/journal", flow: "none" },
  { type: "Transfer", slug: "transfer", label: "Transfer", list: "/app/journal", flow: "none" },
  { type: "Expense", slug: "expense", label: "Expense", list: "/app/expenses", flow: "none" },
  { type: "Supplier credit", slug: "suppliercredit", label: "Supplier credit", list: "/app/expenses", flow: "none" },
  { type: "Supplier quotation", slug: "quotation", label: "Supplier quotation", list: "/app/quotations", flow: "purchase" },
  { type: "Order", slug: "purchaseorder", label: "Purchase order", list: "/app/purchaseorders", flow: "purchase" },
  { type: "Acceptance", slug: "itemreceipt", label: "Item receipt", list: "/app/itemreceipts", flow: "purchase" },
  { type: "Bill", slug: "bill", label: "Bill", list: "/app/bills", flow: "purchase" },
  { type: "Payment", slug: "billpayment", label: "Bill payment", list: "/app/billpayments", flow: "purchase" },
  { type: "Sales quotation", slug: "estimate", label: "Estimate", list: "/app/estimates", flow: "sales" },
  { type: "Sales order", slug: "salesorder", label: "Sales order", list: "/app/salesorders", flow: "sales" },
  { type: "Delivery", slug: "delivery", label: "Delivery", list: "/app/deliveries", flow: "sales" },
  { type: "Invoice", slug: "invoice", label: "Invoice", list: "/app/invoices", flow: "sales" },
  { type: "Receipt", slug: "receivepayment", label: "Payment received", list: "/app/receipts", flow: "sales" },
  { type: "Customer credit", slug: "creditnote", label: "Credit note", list: "/app/creditnotes", flow: "sales" },
];

const byType = new Map(TXNS.map((t) => [t.type, t]));
const bySlug = new Map(TXNS.map((t) => [t.slug, t]));

export const txnForType = (type: string) => byType.get(type);
export const txnForSlug = (slug: string) => bySlug.get(slug);

/** /app/bill/new, or /app/billpayment/new?source=<bill id> to start from a source document. */
export function newTxnPath(type: string, source?: string) {
  const t = byType.get(type);
  if (!t) return "/app/homepage";
  return `/app/${t.slug}/new` + (source ? `?source=${encodeURIComponent(source)}` : "");
}
export const editTxnPath = (type: string, id: string) => `/app/${byType.get(type)?.slug ?? "journalentry"}/${encodeURIComponent(id)}`;

/** The next step of the purchase / sales cycle, used by "Continue →" on a document. */
export const NEXT_STEP: Record<string, string> = {
  "Supplier quotation": "Order",
  Order: "Acceptance",
  Acceptance: "Bill",
  Bill: "Payment",
  "Sales quotation": "Sales order",
  "Sales order": "Delivery",
  Delivery: "Invoice",
  Invoice: "Receipt",
  "Sales receipt": "Refund receipt",
  "Delayed charge": "Invoice",
  "Delayed credit": "Customer credit",
};

export const EDITABLE = ["Draft", "Submitted", "Approved"];
