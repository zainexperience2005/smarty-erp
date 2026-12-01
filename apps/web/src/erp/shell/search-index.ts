import type { Account, Doc, Party, Statement } from "../lib/types";
import { fmt, labelType } from "../lib/format";
import { NAV } from "./nav-config";
import { ROUTES } from "./routes";
import { REPORTS } from "../reports/reports";

export type SearchPage = { label: string; href: string; group: string; keywords?: string };

const groupFor = (path: string) => NAV.find((a) => a.items.some((i) => i.path === path))?.label ?? (path.startsWith("settings") ? "Settings" : "Smarty ERP");

/** Every page reachable from search: app pages and settings. */
export const SEARCH_PAGES: SearchPage[] = ROUTES.filter((r) => !r.path.includes(":")).map((r) => ({
  label: r.title,
  href: `/app/${r.path}`,
  group: groupFor(r.path),
  keywords: r.keywords,
})).concat(REPORTS.map((r) => ({ label: r.name, href: `/app/reports/${r.slug}`, group: "Reports", keywords: `${r.description} ${r.keywords ?? ""}` })));

/** Where a customer or supplier opens. */
export const contactPath = (p: Pick<Party, "id" | "type">) => `/app/${p.type === "Customer" ? "customers" : "suppliers"}/${p.id}`;

const normalize = (value: string) => value.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "");
const compactNumber = (value: string) => normalize(value).replace(/[\s\p{Pd}]/gu, "");

export function matchesSearch(query: string, ...fields: (string | null | undefined)[]) {
  const haystack = normalize(fields.filter(Boolean).join(" "));
  return normalize(query).split(/\s+/).filter(Boolean).every((word) => haystack.includes(word));
}

export function searchTransactions(query: string, documents: Doc[], parties: Party[], limit: number) {
  const names = new Map(parties.map((party) => [party.id, party.name]));
  const exact: Doc[] = [];
  const partial: Doc[] = [];
  const number = compactNumber(query);
  for (const doc of documents) {
    if (doc.status === "Deleted") continue;
    const docNumber = compactNumber(doc.number);
    if (number && docNumber === number) {
      exact.push(doc);
    } else if (partial.length < limit && (
      (number && docNumber.includes(number)) ||
      matchesSearch(query, doc.number, doc.type, labelType(doc.type), doc.status, names.get(doc.party ?? ""),
        doc.data.description, doc.data.memo, doc.data.reference, doc.currency, fmt(doc.amount),
        String(doc.amount / 100), doc.date, ...(doc.data.lines?.map((line) => line.memo) ?? []),
        ...(doc.document_lines?.map((line) => line.description) ?? []))
    )) {
      partial.push(doc);
    }
  }
  return [...exact, ...partial].slice(0, limit);
}

export function searchBankTransactions(query: string, statements: Statement[], accounts: Account[], limit: number) {
  const names = new Map(accounts.map((account) => [account.id, account.name]));
  return statements.filter((row) => {
    const amount = Math.abs(row.amount);
    return matchesSearch(query, row.reference, row.description, row.date, fmt(amount), String(amount / 100),
      row.bank, names.get(row.bank));
  }).slice(0, limit);
}
