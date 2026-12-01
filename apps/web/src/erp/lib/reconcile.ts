/**
 * Reconcile (Accounting › Reconcile). Pure helpers shared by the engine and the screens so both
 * compute the same cleared balance and difference. Amounts are PKR minor units in the account's
 * natural sign: a bank account grows with debits, a credit card (liability) with credits.
 */
export type ReconcileStatus = "In progress" | "Reconciled";

export type Reconciliation = {
  id: string;
  account: string;
  statement_date: string;
  beginning: number;
  ending: number;
  status: ReconcileStatus;
  creator: string;
  created: string;
  finisher: string | null;
  finished: string | null;
  /** Ledger line ids ticked as cleared. */
  cleared: string[];
};

type AccountLike = { id: string; type: string; currency?: string | null; credit_card?: boolean; active?: boolean };
type LineLike = { id: string; debit: number; credit: number };

/** PKR bank accounts and PKR credit cards can be reconciled (bank statements are imported in PKR). */
export const reconcilable = (a: AccountLike) => a.currency === "PKR" && (a.type === "Bank" || (a.type === "Liability" && a.credit_card === true));

/** +1 for a bank (debit raises the balance), −1 for a credit card (credit raises what is owed). */
export const sign = (a: AccountLike) => (a.type === "Bank" ? 1 : -1);

/** A line's effect on the natural balance. */
export const effect = (a: AccountLike, l: LineLike) => sign(a) * (l.debit - l.credit);

/**
 * QBO wording: for a bank, money out is a "payment" and money in a "deposit"; for a credit card,
 * a purchase is a "charge" and a repayment a "payment".
 */
export function columns(a: AccountLike) {
  return a.type === "Bank" ? { decrease: "Payments", increase: "Deposits" } : { decrease: "Payments", increase: "Charges" };
}

export function summary(a: AccountLike, r: Pick<Reconciliation, "beginning" | "ending">, cleared: LineLike[]) {
  let decrease = 0;
  let increase = 0;
  let decreaseCount = 0;
  let increaseCount = 0;
  for (const l of cleared) {
    const e = effect(a, l);
    if (e < 0) {
      decrease += -e;
      decreaseCount++;
    } else {
      increase += e;
      increaseCount++;
    }
  }
  const clearedBalance = r.beginning + increase - decrease;
  return { decrease, increase, decreaseCount, increaseCount, clearedBalance, difference: r.ending - clearedBalance };
}
