import { ADDITIONAL_POSTABLE, SALES_ADDITIONS } from "./additional-transactions";
import type { Doc, ErpData } from "./types";

export const fmt = (n: number | null | undefined) =>
  Number((n || 0) / 100).toLocaleString("en-PK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const money = (n: number | null | undefined) => "PKR " + fmt(n);
const MONTH_ABBR = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-11-05" → "05 Nov 2026" (fixed month names: some locales print "Sept"). */
export const shortDate = (iso: string | null | undefined) => {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return iso ?? "";
  return `${iso.slice(8, 10)} ${MONTH_ABBR[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
};
export const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });

export const PARENTS: Record<string, string[]> = {
  RFQ: ["Request"],
  Order: ["Supplier quotation"],
  Acceptance: ["Order"],
  Bill: ["Order"],
  Payment: ["Bill"],
  "Supplier credit": ["Bill"],
  "Sales order": ["Sales quotation"],
  Delivery: ["Sales order"],
  Invoice: ["Sales order"],
  Receipt: ["Invoice"],
  "Customer credit": ["Invoice"],
  "Refund receipt": ["Sales receipt"],
};

export const FLOWS: Record<"Purchase" | "Sales", [string, string][]> = {
  Purchase: [
    ["Supplier quotation", "Quotation"],
    ["Order", "Purchase Order"],
    ["Acceptance", "GRN"],
    ["Bill", "Invoice"],
    ["Payment", "Payment"],
  ],
  Sales: [
    ["Sales quotation", "Sales quotations"],
    ["Sales order", "Sales orders"],
    ["Delivery", "Delivery / service completion"],
    ["Invoice", "Sales invoices"],
    ["Receipt", "Customer receipts"],
    ["Customer credit", "Customer credits"],
  ],
};

export const PURCHASE_NAMES: Record<string, string> = {
  "Supplier quotation": "Quotation",
  Order: "Purchase Order",
  Acceptance: "GRN",
  Bill: "Purchase Invoice",
  Payment: "Payment",
};
export const SALES_TYPES = ["Sales quotation", "Sales order", "Delivery", "Invoice", "Receipt", "Customer credit", ...SALES_ADDITIONS];
export const POSTABLE = ["Bill", "Invoice", "Expense", "Journal", "Payment", "Receipt", "Transfer", "Supplier credit", "Customer credit", ...ADDITIONAL_POSTABLE];
export const STATUSES = ["Draft", "Submitted", "Approved", "Posted", "Reversed", "Cancelled"];

/** UI name of an engine document type (QBO wording; engine names are unchanged). */
export function labelType(t: string) {
  return (
    (
      {
        Journal: "Journal entry",
        Request: "Purchase request",
        RFQ: "Request for quotation",
        "Supplier quotation": "Supplier quotation",
        Order: "Purchase order",
        Acceptance: "Item receipt",
        Bill: "Bill",
        Payment: "Bill payment",
        Invoice: "Invoice",
        Receipt: "Payment received",
        Delivery: "Delivery",
        "Sales quotation": "Estimate",
        "Customer credit": "Credit note",
      } as Record<string, string>
    )[t] || t
  );
}

export const partyName = (S: Pick<ErpData, "parties">, id: string | null | undefined) => S.parties.find((p) => p.id === id)?.name || "—";
export const accountName = (S: Pick<ErpData, "accounts">, id: string | null | undefined) => S.accounts.find((a) => a.id === id)?.name || id || "";

export function ledgerSum(S: Pick<ErpData, "ledger">, id: string, asof = "9999", from = "0000") {
  let s = 0;
  for (const l of S.ledger) if (l.account === id && l.date <= asof && l.date >= from) s += l.debit - l.credit;
  return s;
}

export function outstanding(S: Pick<ErpData, "ledger" | "allocations" | "documents">, d: Doc, asof = "9999") {
  if (S.ledger.some((l) => l.document === d.id && l.id.endsWith("-R") && l.date <= asof)) return 0;
  return (
    d.amount -
    S.allocations
      .filter((a) => a.target === d.id && (S.documents.find((x) => x.id === a.source)?.date ?? "9999") <= asof)
      .reduce((s, a) => s + a.amount, 0)
  );
}

export function pnl(S: Pick<ErpData, "accounts" | "ledger">, type: string, from = "0000", to = "9999") {
  return S.accounts.filter((a) => a.type === type).reduce((s, a) => s + ledgerSum(S, a.id, to, from), 0);
}

export function csvCell(v: unknown) {
  let s = String(v ?? "");
  if (/^[=+@-]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}

export function download(name: string, body: BlobPart, type = "application/json") {
  const a = document.createElement("a");
  const u = URL.createObjectURL(new Blob([body], { type }));
  a.href = u;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
}

/** Client-side mirror of the server's amount parser (used for JV totals). */
export function jvMinor(v: string) {
  if (!/^\d+(\.\d{1,2})?$/.test(v || "0")) throw Error("Use amounts with at most two decimals");
  const [a, b = ""] = (v || "0").split(".");
  return Number(a) * 100 + Number(b.padEnd(2, "0"));
}

export function parseCSV(input: string) {
  const text = input.replace(/^﻿/, "");
  const records: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (quoted) quoted = false;
      else if (!cell) quoted = true;
      else throw Error("Invalid CSV quote");
    } else if (c === "," && !quoted) {
      row.push(cell);
      cell = "";
    } else if ((c === "\n" || c === "\r") && !quoted) {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((v) => v.trim())) records.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (quoted) throw Error("Unclosed CSV quote");
  if (cell || row.length) {
    row.push(cell);
    records.push(row);
  }
  const header = (records.shift() || []).map((x) => x.trim().toLowerCase());
  const statement = ["date", "description", "deposit", "withdrawal", "running balance"].every((key) => header.includes(key));
  const legacy = ["date", "reference", "amount"].every((key) => header.includes(key));
  if ((!statement && !legacy) || new Set(header).size !== header.length)
    throw Error("Use the bank statement columns or date,reference,description,amount.");
  return records.map((r, i) => {
    if (r.length !== header.length) throw Error("Wrong number of columns on row " + (i + 2));
    const obj = Object.fromEntries(header.map((h, n) => [h, r[n].trim()]));
    if (statement) {
      const bankDate = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(obj.date);
      if (bankDate) {
        const [, month, day, year] = bankDate;
        obj.date = `${year.length === 2 ? "20" + year : year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
      }
      if ((obj.deposit && !/^\d+(\.\d{1,2})?$/.test(obj.deposit)) ||
          (obj.withdrawal && !/^-?\d+(\.\d{1,2})?$/.test(obj.withdrawal)) ||
          Boolean(Number(obj.deposit)) === Boolean(Number(obj.withdrawal))) {
        throw Error("Enter one deposit or withdrawal on row " + (i + 2));
      }
      obj.amount = Number(obj.deposit) ? obj.deposit : "-" + obj.withdrawal.replace(/^-/, "");
      obj.reference ||= `CSV: ${obj.description || (Number(obj.deposit) ? "Deposit" : "Withdrawal")}`;
      obj.balance = obj["running balance"];
    }
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(obj.date) ||
      isNaN(Date.parse(obj.date)) ||
      new Date(obj.date).toISOString().slice(0, 10) !== obj.date ||
      !obj.reference ||
      !/^[-]?\d+(\.\d{1,2})?$/.test(obj.amount) ||
      Number(obj.amount) === 0
    )
      throw Error("Invalid date, reference or amount on row " + (i + 2));
    const valueDate = obj.value_date;
    if (valueDate && (!/^\d{4}-\d{2}-\d{2}$/.test(valueDate) || isNaN(Date.parse(valueDate)) || new Date(valueDate).toISOString().slice(0, 10) !== valueDate))
      throw Error("Invalid value date on row " + (i + 2));
    if (obj.balance && !/^[-]?\d+(\.\d{1,2})?$/.test(obj.balance)) throw Error("Invalid balance on row " + (i + 2));
    return {
      date: obj.date, reference: obj.reference, description: obj.description || "", amount: obj.amount,
      ...(valueDate ? { value_date: valueDate } : {}),
      ...(obj.balance ? { balance: obj.balance } : {}),
    };
  });
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "U";
