import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type pg from "pg";
import { freshDatabase } from "./helpers";
import { readResource, requireOwner, runAction } from "@/server/erp/engine";
import { isCreateOff, isPathOff, TOGGLEABLE_PAGES, visibleNav } from "@/erp/shell/visibility";

describe("app visibility rules", () => {
  it("shows the Agent app's Incidents and Settings to owners only, and never offers them in Settings › Apps", () => {
    const pages = (isOwner: boolean) => visibleNav({}, isOwner).find((a) => a.id === "agent")!.items.map((i) => i.path);
    expect(pages(true)).toEqual(["agent", "agent/runs", "agent/incidents", "agent/settings"]);
    expect(pages(false)).toEqual(["agent", "agent/runs"]);
    expect(TOGGLEABLE_PAGES).not.toContain("agent/settings");
  });

  it("hides apps, pages and their detail pages, and keeps shared pages while one app still uses them", () => {
    const v = { hiddenApps: ["inventory"], hiddenPages: ["bills"] };
    const nav = visibleNav(v);
    expect(nav.some((a) => a.id === "inventory")).toBe(false);
    expect(nav.find((a) => a.id === "expenses")!.items.some((i) => i.path === "bills")).toBe(false);
    expect(isPathOff(v, "purchaseorders")).toBe(true);
    // Sales orders sit in Sales and Inventory: still on through Sales.
    expect(isPathOff(v, "salesorders")).toBe(false);
    expect(isPathOff(v, "bills")).toBe(true);
    expect(isPathOff({ hiddenApps: ["expenses"] }, "suppliers/abc")).toBe(true);
    expect(isPathOff({ hiddenPages: ["reports"] }, "reports/profit-and-loss")).toBe(true);
    // Home, Settings and unknown paths are never switched off.
    expect(isPathOff({ hiddenApps: ["reports", "accounting"] }, "homepage")).toBe(false);
    expect(isPathOff({ hiddenApps: ["reports", "accounting"] }, "settings/apps")).toBe(false);
    // An app with every page hidden disappears.
    expect(visibleNav({ hiddenPages: ["agent", "agent/runs"] }).some((a) => a.id === "agent")).toBe(false);
  });

  it("drops Create entries whose list is switched off", () => {
    expect(isCreateOff({ hiddenPages: ["bills"] }, { type: "Bill" })).toBe(true);
    expect(isCreateOff({ hiddenPages: ["bills"] }, { type: "Expense" })).toBe(false);
    expect(isCreateOff({ hiddenApps: ["sales"] }, { href: "/app/productsandservices?new=1" })).toBe(true);
    expect(isCreateOff({ hiddenApps: ["sales"] }, { label: "Task" } as { type?: string })).toBe(false);
  });
});

describe("appVisibility action", () => {
  const OWNER = { id: "owner-1", name: "Owner", email: "owner@example.com" };
  let pool: pg.Pool;
  beforeAll(async () => {
    pool = await freshDatabase();
    await requireOwner(OWNER.id);
  });
  afterAll(async () => {
    await pool.end();
  });

  it("lets owners save hidden apps and pages, audited, and refuses members and bad input", async () => {
    await runAction(OWNER.id, { action: "appVisibility", hiddenApps: ["inventory", "inventory"], hiddenPages: ["bills"] });
    const core = (await readResource("core", OWNER)) as { config: { hiddenApps: string[]; hiddenPages: string[] } };
    expect(core.config.hiddenApps).toEqual(["inventory"]);
    expect(core.config.hiddenPages).toEqual(["bills"]);
    expect((await pool.query("SELECT 1 FROM audit WHERE action='Apps changed'")).rowCount).toBe(1);
    await expect(runAction("member-1", { action: "appVisibility", hiddenApps: [], hiddenPages: [] })).rejects.toThrow("Only an owner");
    await expect(runAction(OWNER.id, { action: "appVisibility", hiddenApps: ["<script>"], hiddenPages: [] })).rejects.toThrow("Choose apps and pages");
    await runAction(OWNER.id, { action: "appVisibility", hiddenApps: [], hiddenPages: [] });
    expect(((await readResource("core", OWNER)) as { config: { hiddenApps: string[] } }).config.hiddenApps).toEqual([]);
  });
});
