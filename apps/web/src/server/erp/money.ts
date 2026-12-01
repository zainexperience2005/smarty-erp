import type { PaymentTerm } from "../../erp/lib/document-details";

/**
 * Exact money arithmetic. Amounts are integer minor units (1 PKR = 100 paisa);
 * exchange rates are scaled to six decimals and converted with BigInt, then rounded half-up.
 * Ported unchanged from the original Smarty ERP worker.
 */

export class ValidationError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}
export const fail = (message: string, status = 400): never => {
  throw new ValidationError(message, status);
};

export function minor(v: unknown): number {
  if (!/^\d+(\.\d{1,2})?$/.test(String(v))) fail("Enter a positive amount with at most two decimals");
  const [a, b = ""] = String(v).split(".");
  const n = BigInt(a) * 100n + BigInt(b.padEnd(2, "0"));
  if (n > 1000000000000n) fail("Amount too large");
  return Number(n);
}

export function convert(n: number, r: unknown): number {
  if (!/^\d+(\.\d{1,6})?$/.test(String(r))) fail("Invalid exchange rate");
  const [a, b = ""] = String(r).split(".");
  const rate = BigInt(a) * 1000000n + BigInt(b.padEnd(6, "0"));
  if (rate <= 0n) fail("Rate must be positive");
  const result = (BigInt(n) * rate + 500000n) / 1000000n;
  if (result > 1000000000000n) fail("Base amount too large");
  return Number(result);
}

export type JournalLine = { account: string; debit?: string; credit?: string; memo?: string };
export type DocData = {
  bankStatement?: string | null;
  demoKey?: string | null;
  preinvoice?: boolean;
  purchaseMinimal?: boolean;
  workflow?: boolean;
  fulfilment?: string;
  description?: string;
  account?: string | null;
  bank?: string;
  rate?: string;
  due?: string;
  terms?: PaymentTerm;
  memo?: string;
  customerMessage?: string;
  game?: string;
  department?: string;
  related?: string;
  delayedSource?: string;
  reference?: string;
  reason?: string;
  evidence?: string;
  quantity?: string;
  lines?: JournalLine[];
};

/** Ledger pairs [account, debit, credit] for a financial document. */
export function posting(d: { type: string; base: number; data: DocData }): [string, number, number][] {
  const x = d.data;
  const n = d.base;
  let pairs: [string, number, number][];
  switch (d.type) {
    case "Bill":
      pairs = [[x.account!, n, 0], ["2000", 0, n]];
      break;
    case "Invoice":
      pairs = [["1100", n, 0], [x.account!, 0, n]];
      break;
    case "Expense":
    case "Cheque":
    case "Refund receipt":
      pairs = [[x.account!, n, 0], [x.bank!, 0, n]];
      break;
    case "Sales receipt":
    case "Bank deposit":
    case "Credit card credit":
      pairs = [[x.bank!, n, 0], [x.account!, 0, n]];
      break;
    case "Pay down credit card":
      pairs = [[x.account!, n, 0], [x.bank!, 0, n]];
      break;
    case "Payment":
      pairs = [["2000", n, 0], [x.bank!, 0, n]];
      break;
    case "Receipt":
      pairs = [[x.bank!, n, 0], ["1100", 0, n]];
      break;
    case "Transfer":
      if (x.account === x.bank) fail("Choose different bank accounts");
      pairs = [[x.account!, n, 0], [x.bank!, 0, n]];
      break;
    case "Supplier credit":
      pairs = [["2000", n, 0], [x.account!, 0, n]];
      break;
    case "Customer credit":
      pairs = [[x.account!, n, 0], ["1100", 0, n]];
      break;
    case "Journal":
      pairs = (x.lines || []).map((l) => {
        if (["1100", "2000"].includes(l.account)) fail("Control accounts cannot be used in manual journals");
        return [l.account, minor(l.debit || "0"), minor(l.credit || "0")] as [string, number, number];
      });
      break;
    default:
      return fail("This document does not post to the ledger");
  }
  if (
    !pairs.length ||
    pairs.reduce((a, l) => a + l[1] - l[2], 0) !== 0 ||
    pairs.some((l) => l[1] < 0 || l[2] < 0 || (l[1] && l[2]))
  )
    fail("Journal debits and credits must balance");
  return pairs;
}
