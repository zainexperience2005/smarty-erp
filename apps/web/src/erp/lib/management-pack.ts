import { REPORTS, reportBySlug } from "../reports/reports";

/**
 * Management reports pack (Phase 6.3): which reports go in, in what order, and the request shape
 * shared by the page and the PDF route.
 */
export const DEFAULT_PACK = ["profit-and-loss", "profit-and-loss-comparison", "balance-sheet", "statement-of-cash-flows", "ar-ageing-summary", "ap-ageing-summary"];
export const MAX_PACK_REPORTS = 12;

/** Reports that can go in a pack: everything that does not need one chosen customer or supplier. */
export const PACK_REPORTS = REPORTS.filter((r) => r.party !== "customer");

export type PackRequest = { from: string; to: string; reports: string[]; title: string; subtitle: string; preparedBy: string };

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function parsePackRequest(q: URLSearchParams, fallbackName: string): PackRequest | string {
  const from = q.get("from") ?? "";
  const to = q.get("to") ?? "";
  if (!DATE.test(from) || !DATE.test(to) || from > to) return "Choose a valid period";
  const reports = (q.get("reports") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!reports.length || reports.length > MAX_PACK_REPORTS) return `Choose 1 to ${MAX_PACK_REPORTS} reports`;
  if (new Set(reports).size !== reports.length || reports.some((slug) => !reportBySlug(slug) || !PACK_REPORTS.some((r) => r.slug === slug))) return "Unknown report in the pack";
  const text = (k: string, max: number, dflt: string) => (q.get(k) ?? "").trim().slice(0, max) || dflt;
  return { from, to, reports, title: text("title", 80, "Management report"), subtitle: text("subtitle", 120, ""), preparedBy: text("preparedBy", 80, fallbackName) };
}

/** The pack URL for the given request. */
export const packUrl = (r: PackRequest, download?: boolean) =>
  "/api/reports/pack?" + new URLSearchParams({ from: r.from, to: r.to, reports: r.reports.join(","), title: r.title, subtitle: r.subtitle, preparedBy: r.preparedBy, ...(download ? { download: "1" } : {}) }).toString();
