"use client";

import { useSyncExternalStore } from "react";
import { flushSync } from "react-dom";

/**
 * Print mode (CLAUDE.md Phase 11.1). On while the browser prints — from the Print button
 * (`printPage()`) or from Ctrl/⌘ + P (`beforeprint`) — so tables can render every row, not one page.
 * React state is flushed synchronously before the print dialog snapshots the page.
 */
export type PrintContext = {
  /** When printing started (shown as "Printed <date>"). */
  at: Date;
  /** The filters in use, read from the page's filter bar, e.g. "Dates: Last 12 months". */
  filters: string[];
};

let context: PrintContext | null = null;
const listeners = new Set<() => void>();
let installed = false;

function set(value: boolean) {
  if (!!context === value) return;
  context = value ? { at: new Date(), filters: typeof document === "undefined" ? [] : describeFilters(document) } : null;
  // Re-render now: the print dialog captures the DOM as soon as this handler returns.
  flushSync(() => listeners.forEach((l) => l()));
}

function install() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  window.addEventListener("beforeprint", () => set(true));
  window.addEventListener("afterprint", () => set(false));
}

function subscribe(listener: () => void) {
  install();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

/**
 * Human-readable filters from the screen as it is now (CLAUDE.md Phase 11.3): the date chip, chosen
 * selects (not their first "All …" option), typed search text and dates, the "Filter" popover count,
 * the selected money-bar tile and the selected tab. Read from the DOM so every screen gets it for free.
 */
export function describeFilters(root: ParentNode): string[] {
  const out: string[] = [];
  const main = root.querySelector('[data-slot="sidebar-inset"]') ?? root;
  // The filter bar, plus filter fields a screen keeps outside it (marked data-print-filters).
  for (const bar of main.querySelectorAll('[role="toolbar"][aria-label="Filters"], [data-print-filters]')) {
    for (const el of bar.querySelectorAll("button, select, input")) {
      if (el.closest('[data-print-filters="skip"]')) continue;
      const named = (fallback: string) =>
        clean(el.getAttribute("aria-label") || (el as HTMLInputElement).labels?.[0]?.textContent || (el as HTMLInputElement).placeholder) || fallback;
      if (el instanceof HTMLSelectElement) {
        if (el.selectedIndex > 0) out.push(`${named("Show")}: ${clean(el.selectedOptions[0]?.text)}`);
      } else if (el instanceof HTMLInputElement) {
        if (["checkbox", "radio", "hidden"].includes(el.type) || !el.value) continue;
        const label = named("Search");
        out.push(el.type === "date" ? `${label}: ${el.value}` : `${label.replace(/…$/, "")}: “${el.value}”`);
      } else {
        const text = clean(el.textContent);
        if (text.startsWith("Dates:")) out.push(text);
        else if (/^Filter\s*\d+$/.test(text)) out.push(`${text.replace(/\D/g, "")} more filter(s)`);
      }
    }
  }
  for (const tile of main.querySelectorAll('button[aria-pressed="true"]')) {
    const label = clean(tile.querySelector("span:nth-child(2)")?.textContent);
    if (label) out.push(`Showing: ${label}`);
  }
  for (const group of main.querySelectorAll('[role="radiogroup"][aria-label]')) {
    const chosen = group.querySelector('[role="radio"][aria-checked="true"]');
    const label = clean(chosen?.querySelector("span")?.textContent ?? chosen?.textContent);
    if (label) out.push(`${clean(group.getAttribute("aria-label"))}: ${label}`);
  }
  const tab = main.querySelector('[role="tab"][aria-selected="true"]');
  if (tab) out.push(`View: ${clean(tab.textContent)}`);
  return [...new Set(out)];
}

/** Current print mode, outside React. */
export const isPrinting = () => !!context;

/** True while the page is being printed or saved as PDF. */
export function usePrintMode() {
  return useSyncExternalStore(subscribe, () => !!context, () => false);
}

/** The print context (time and filters) while printing, otherwise null. */
export function usePrintContext() {
  return useSyncExternalStore(subscribe, () => context, () => null);
}

/** The one way screens print: switch to print mode, then open the browser's print dialog. */
export function printPage() {
  install();
  set(true);
  try {
    window.print();
  } finally {
    // Browsers without a blocking print() fire afterprint later; this covers the ones that never do.
    if (!("onafterprint" in window)) set(false);
  }
}

/** "30 Nov 2026, 14:05" in Pakistan time. */
export const printedAt = (d: Date) => d.toLocaleString("en-GB", { timeZone: "Asia/Karachi", dateStyle: "medium", timeStyle: "short" });
