/**
 * Custom reports (CLAUDE.md §3.4 "Custom reports", Phase 6.2): a standard report saved with its
 * settings. Shared by the engine (validation on save) and the report page (apply on open).
 */
export type CustomReportSettings = {
  /** Range reports: a date preset (e.g. "thisFY", "lastMonth") or "custom" with from / to. */
  range?: { preset: string; from?: string; to?: string };
  /** As-of reports: "today" (moves with time) or a fixed date. */
  asOf?: string;
  party?: string;
  /** Column indexes to hide (never the first column). */
  hidden?: number[];
  /** Show only rows whose text contains this (section and total rows are kept). */
  filter?: string;
};

export type CustomReport = {
  id: string;
  name: string;
  base: string;
  settings: CustomReportSettings;
  owner: string;
  shared: boolean;
  created: string;
  updated: string;
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Normalises settings from the client; returns an error message instead of throwing. */
export function cleanSettings(input: unknown): CustomReportSettings | string {
  if (!input || typeof input !== "object" || Array.isArray(input)) return "Invalid report settings";
  const s = input as Record<string, unknown>;
  const out: CustomReportSettings = {};
  if (s.range !== undefined) {
    const r = s.range as Record<string, unknown>;
    if (!r || typeof r.preset !== "string" || !/^[A-Za-z0-9]{1,20}$/.test(r.preset)) return "Invalid date range";
    if (r.preset === "custom" && ((r.from !== undefined && !DATE.test(String(r.from))) || (r.to !== undefined && !DATE.test(String(r.to))))) return "Invalid custom dates";
    out.range = { preset: r.preset, ...(r.preset === "custom" ? { from: r.from as string | undefined, to: r.to as string | undefined } : {}) };
  }
  if (s.asOf !== undefined) {
    if (s.asOf !== "today" && !DATE.test(String(s.asOf))) return "Invalid as-of date";
    out.asOf = String(s.asOf);
  }
  if (s.party !== undefined && s.party !== "") {
    if (typeof s.party !== "string" || s.party.length > 64) return "Invalid customer or supplier";
    out.party = s.party;
  }
  if (s.hidden !== undefined) {
    if (!Array.isArray(s.hidden) || s.hidden.length > 30 || s.hidden.some((n) => !Number.isInteger(n) || n < 1 || n > 60)) return "Invalid hidden columns";
    out.hidden = [...new Set(s.hidden as number[])].sort((a, b) => a - b);
  }
  if (s.filter !== undefined && s.filter !== "") {
    if (typeof s.filter !== "string" || s.filter.length > 100) return "The row filter can be up to 100 characters";
    out.filter = s.filter.trim();
  }
  return out;
}

/** Keeps section/total rows; other rows must contain the filter text in some cell. */
export function filterRows<R extends { cells: (string | number | null)[]; kind?: string }>(rows: R[], filter?: string): R[] {
  const q = filter?.trim().toLowerCase();
  if (!q) return rows;
  return rows.filter((r) => r.kind || r.cells.some((c) => c !== null && String(c).toLowerCase().includes(q)));
}
