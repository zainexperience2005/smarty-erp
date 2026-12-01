export const SALES_ADDITIONS = ["Sales receipt", "Refund receipt", "Delayed charge", "Delayed credit"];
export const ADDITIONAL_POSTABLE = ["Sales receipt", "Refund receipt", "Cheque", "Credit card credit", "Pay down credit card", "Bank deposit"];

export const ADDITIONAL_FORMS: Record<string, {
  description: string;
  account: string;
  accountLabel: string;
  bankLabel?: string;
  party?: "Customer" | "Supplier";
}> = {
  "Sales receipt": { description: "Record a sale paid at the time of purchase.", account: "Revenue", accountLabel: "Income account", bankLabel: "Deposit to", party: "Customer" },
  "Refund receipt": { description: "Return money against a posted sales receipt.", account: "Revenue", accountLabel: "Income account", bankLabel: "Refund from", party: "Customer" },
  "Delayed charge": { description: "Record an approved charge for future invoicing.", account: "Revenue", accountLabel: "Income account", party: "Customer" },
  "Delayed credit": { description: "Record a pending credit to apply to an invoice later.", account: "Revenue", accountLabel: "Income account", party: "Customer" },
  Cheque: { description: "Record an expense paid by cheque.", account: "Expense", accountLabel: "Expense account", bankLabel: "Pay from" },
  "Credit card credit": { description: "Reduce a credit card balance for a refund or adjustment.", account: "Expense", accountLabel: "Expense account", bankLabel: "Credit card" },
  "Pay down credit card": { description: "Move funds from a bank account to pay down a credit card.", account: "Liability", accountLabel: "Credit card", bankLabel: "Pay from" },
  "Bank deposit": { description: "Deposit funds from an asset, income, equity or liability account.", account: "Deposit source", accountLabel: "Source account", bankLabel: "Deposit to" },
};

export function isAdditionalAccount(type: string, account: { id: string; type: string; currency?: string | null; credit_card?: boolean }, currency: string) {
  if (type === "Bank deposit") return !account.credit_card && !["1100", "2000"].includes(account.id) && ["Asset", "Revenue", "Equity", "Liability"].includes(account.type) && (!account.currency || account.currency === currency);
  if (type === "Pay down credit card") return isCreditCard(account, currency);
  return account.type === ADDITIONAL_FORMS[type]?.account;
}

export function isCreditCard(account: { id: string; type: string; currency?: string | null; credit_card?: boolean }, currency: string) {
  return account.type === "Liability" && account.credit_card === true && account.id !== "2000" && account.currency === currency;
}
