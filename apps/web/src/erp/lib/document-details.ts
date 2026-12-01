export const PAYMENT_TERMS = ["Net 15", "Net 30", "Net 60"] as const;
export type PaymentTerm = (typeof PAYMENT_TERMS)[number];

export const hasPaymentTerms = (type: string) => type === "Invoice" || type === "Bill";
export const hasCustomerMessage = (type: string) => ["Sales quotation", "Sales order", "Invoice", "Customer credit", "Delivery", "Receipt", "Sales receipt", "Refund receipt"].includes(type);

export function isPaymentTerm(value: string): value is PaymentTerm {
  return PAYMENT_TERMS.some((term) => term === value);
}

/** Calendar days in UTC, so browser and server agree across months and time zones. */
export function dueDateForTerm(date: string, terms: PaymentTerm): string | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
  const due = new Date(date + "T00:00:00Z");
  if (Number.isNaN(due.getTime()) || due.toISOString().slice(0, 10) !== date) return;
  due.setUTCDate(due.getUTCDate() + Number(terms.slice(4)));
  const result = due.toISOString();
  if (result.length === 24) return result.slice(0, 10);
}
