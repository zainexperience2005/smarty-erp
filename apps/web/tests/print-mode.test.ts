import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

/** A window whose print() fires beforeprint / afterprint around a blocking dialog, like Chrome. */
function fakeWindow(onDialog: () => void) {
  const handlers: Record<string, (() => void)[]> = {};
  const win = {
    onafterprint: null,
    addEventListener: (type: string, fn: () => void) => (handlers[type] ??= []).push(fn),
    print: () => {
      handlers.beforeprint?.forEach((fn) => fn());
      onDialog();
      handlers.afterprint?.forEach((fn) => fn());
    },
  };
  vi.stubGlobal("window", win);
  return handlers;
}

it("is in print mode while the print dialog is open, then switches back", async () => {
  let duringDialog: boolean | undefined;
  const { printPage, isPrinting } = await import("../src/erp/kit/print");
  fakeWindow(() => (duringDialog = isPrinting()));
  expect(isPrinting()).toBe(false);
  printPage();
  expect(duringDialog).toBe(true);
  expect(isPrinting()).toBe(false);
});

it("also turns on for Ctrl/⌘ + P, which fires beforeprint without the Print button", async () => {
  const { isPrinting, printPage } = await import("../src/erp/kit/print");
  const handlers = fakeWindow(() => {});
  printPage(); // installs the listeners (mounting usePrintMode does the same)
  handlers.beforeprint.forEach((fn) => fn());
  expect(isPrinting()).toBe(true);
  handlers.afterprint.forEach((fn) => fn());
  expect(isPrinting()).toBe(false);
});
