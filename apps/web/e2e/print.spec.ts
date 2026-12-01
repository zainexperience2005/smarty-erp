import { expect, test } from "@playwright/test";
import { ROUTES } from "../src/erp/shell/routes";
import { REPORTS } from "../src/erp/reports/reports";

/**
 * Phase 11.7: every list, report and chart page prints all its rows inside an A4 page, with no
 * screen controls, and saves as a PDF. Forms, settings, chat and Home are not printouts.
 */
const NOT_PRINTED = /^(homepage|reports|settings(\/.*)?|agent|agent\/settings|proposals\/new|reclassify|managementreports|reports\/:slug)$/;
const PATHS = [
  ...ROUTES.map((r) => r.path).filter((p) => !p.includes(":id") && !NOT_PRINTED.test(p)),
  ...REPORTS.map((r) => `reports/${r.slug}`),
];
// A4 minus the 10 mm side margins from shell.css, in CSS pixels.
const PORTRAIT = 718;
const LANDSCAPE = 1047;

for (const path of PATHS) {
  test(`prints /app/${path}`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(`/app/${path}`);
    await page.locator('[data-slot="sidebar-inset"] h1').first().waitFor();
    await page.waitForLoadState("networkidle");
    // "1–50 of 97" under a paged list: printing must show all 97.
    const listTotal = await page.evaluate(() => {
      const match = document.querySelector<HTMLElement>('[data-slot="sidebar-inset"]')?.innerText.match(/\d+–\d+ of (\d+)/);
      return match ? Number(match[1]) : null;
    });

    await page.emulateMedia({ media: "print" });
    await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
    const landscape = (await page.locator('[data-slot="sidebar-inset"] .print-landscape').count()) > 0;
    const width = landscape ? LANDSCAPE : PORTRAIT;
    await page.setViewportSize({ width, height: 900 });

    const printed = await page.evaluate((width) => {
      const main = document.querySelector('[data-slot="sidebar-inset"]')!;
      const shown = (el: Element) => {
        const r = el.getBoundingClientRect();
        return r.width > 2 && r.height > 2 && getComputedStyle(el).visibility !== "hidden";
      };
      const name = (el: Element) => `${el.tagName.toLowerCase()} "${(el.textContent || el.getAttribute("aria-label") || "").trim().slice(0, 40)}"`;
      return {
        wide: [...main.querySelectorAll("*")].filter((el) => shown(el) && el.getBoundingClientRect().right > width + 1).map(name).slice(0, 5),
        rows: main.querySelectorAll("tbody tr:not(:has([data-print-empty]))").length,
        controls: [...main.querySelectorAll(
          '[data-slot="button"]:not(td *), [data-slot="checkbox"], [role="tablist"], [role="toolbar"], [data-slot="breadcrumb"], input:not([type="hidden"]), select, textarea',
        )].filter(shown).map(name).slice(0, 5),
        header: !!main.querySelector("[data-print-header], article header"),
        // Charts must have drawn something at their printed size (an SVG that collapsed to 0 px is blank).
        blankCharts: [...main.querySelectorAll('[data-slot="chart"]')].filter(shown).filter((c) => {
          const svg = c.querySelector("svg.recharts-surface");
          return !svg || svg.getBoundingClientRect().width < 20;
        }).length,
      };
    }, width);

    expect(printed.wide, "wider than the page").toEqual([]);
    expect(printed.controls, "screen controls on paper").toEqual([]);
    expect(printed.header, "a printed title").toBe(true);
    expect(printed.blankCharts, "charts with no drawing").toBe(0);
    if (listTotal) expect(printed.rows, "all rows printed").toBe(listTotal);
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(errors).toEqual([]);
  });
}
