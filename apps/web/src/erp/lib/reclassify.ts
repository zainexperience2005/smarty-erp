export const MAX_RECLASSIFY_LINES = 100;
export const RECLASSIFY_OFFSET = "-class-out";
export const RECLASSIFY_DESTINATION = "-class-in";

export function reclassifiableAccount(account: { type: string }) {
  return account.type === "Expense" || account.type === "Revenue";
}
