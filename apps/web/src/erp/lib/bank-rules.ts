/**
 * Bank rules (Accounting › Rules). Pure and shared by the engine (auto-add on import, "Run rules")
 * and the Bank transactions screen (suggested category), so both always pick the same rule.
 */
export type RuleDirection = "any" | "in" | "out";
export type RuleField = "description" | "reference" | "either";
export type RuleOperator = "contains" | "equals" | "starts";

export type BankRule = {
  id: string;
  name: string;
  priority: number;
  bank: string | null;
  direction: RuleDirection;
  field: RuleField;
  operator: RuleOperator;
  value: string;
  min_amount: number | null;
  max_amount: number | null;
  account: string;
  memo: string;
  auto: boolean;
  active: boolean;
  created: string;
};

type Row = { bank: string; amount: number; reference: string; description: string };

export const RULE_DIRECTIONS: [RuleDirection, string][] = [["any", "Money in or out"], ["out", "Money out"], ["in", "Money in"]];
export const RULE_FIELDS: [RuleField, string][] = [["description", "Description"], ["reference", "Reference"], ["either", "Description or reference"]];
export const RULE_OPERATORS: [RuleOperator, string][] = [["contains", "contains"], ["equals", "is exactly"], ["starts", "starts with"]];

const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

function textMatches(op: RuleOperator, haystack: string, needle: string) {
  const h = norm(haystack);
  if (op === "equals") return h === needle;
  if (op === "starts") return h.startsWith(needle);
  return h.includes(needle);
}

export function ruleMatches(rule: BankRule, row: Row) {
  if (!rule.active || (rule.bank && rule.bank !== row.bank)) return false;
  if ((rule.direction === "in" && row.amount <= 0) || (rule.direction === "out" && row.amount >= 0)) return false;
  const size = Math.abs(row.amount);
  if ((rule.min_amount != null && size < rule.min_amount) || (rule.max_amount != null && size > rule.max_amount)) return false;
  const needle = norm(rule.value);
  if (!needle) return false;
  const fields = rule.field === "either" ? [row.description, row.reference] : [rule.field === "reference" ? row.reference : row.description];
  return fields.some((f) => textMatches(rule.operator, f ?? "", needle));
}

/** Rules in the order they are tried: priority (lowest first), then oldest first. */
export const orderRules = (rules: BankRule[]) =>
  [...rules].sort((a, b) => a.priority - b.priority || a.created.localeCompare(b.created) || a.id.localeCompare(b.id));

/** The first matching rule, or undefined. */
export const findRule = (rules: BankRule[], row: Row) => orderRules(rules).find((r) => ruleMatches(r, row));

/** "Description contains 'uber' · money out · 100.00–5,000.00" */
export function describeRule(rule: BankRule, fmtMinor: (n: number) => string) {
  const field = RULE_FIELDS.find(([v]) => v === rule.field)?.[1] ?? rule.field;
  const op = RULE_OPERATORS.find(([v]) => v === rule.operator)?.[1] ?? rule.operator;
  const parts = [`${field} ${op} “${rule.value}”`];
  if (rule.direction !== "any") parts.push(rule.direction === "in" ? "money in" : "money out");
  if (rule.min_amount != null && rule.max_amount != null) parts.push(`${fmtMinor(rule.min_amount)}–${fmtMinor(rule.max_amount)}`);
  else if (rule.min_amount != null) parts.push(`at least ${fmtMinor(rule.min_amount)}`);
  else if (rule.max_amount != null) parts.push(`up to ${fmtMinor(rule.max_amount)}`);
  return parts.join(" · ");
}
