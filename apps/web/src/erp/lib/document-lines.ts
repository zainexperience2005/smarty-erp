export const LINE_DOCUMENT_TYPES = ["Invoice", "Sales quotation", "Sales order", "Bill", "Order", "Acceptance", "Expense"];
export const lineAccountType = (type: string) => ["Bill", "Order", "Acceptance", "Expense"].includes(type) ? "Expense" : "Revenue";

export type DocumentLineInput = {
  item: string | null;
  description: string;
  quantity: string;
  rate: string;
  account: string;
  game: string;
};

export type DocumentLine = Omit<DocumentLineInput, "rate"> & {
  position: number;
  rate: number;
  amount: number;
};

export const MAX_DOCUMENT_AMOUNT = 1_000_000_000_000;
export const MAX_DOCUMENT_LINES = 100;

/** Multiply a quantity (up to six decimals) by a unit rate in minor units, rounding half up. */
export function lineAmount(quantity: string, rate: number): number | undefined {
  if (!/^\d{1,12}(\.\d{1,6})?$/.test(quantity) || !Number.isSafeInteger(rate) || rate < 0) return;
  const [whole, fraction = ""] = quantity.split(".");
  const scaled = BigInt(whole) * 1_000_000n + BigInt(fraction.padEnd(6, "0"));
  if (scaled === 0n) return;
  const amount = (scaled * BigInt(rate) + 500_000n) / 1_000_000n;
  if (amount <= BigInt(MAX_DOCUMENT_AMOUNT)) return Number(amount);
}
