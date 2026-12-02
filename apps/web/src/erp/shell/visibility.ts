"use client";

import { useMemo, useSyncExternalStore } from "react";
import { useErp } from "../lib/api";
import { txnForType } from "../lib/txn";
import { NAV, navPathFor, type NavApp } from "./nav-config";
import { useCompanies } from "./company-switcher";

/**
 * Which apps and pages the company uses (Settings › Apps, owners only). Hidden apps and pages
 * disappear from the rail, the sidebar, Home, the Create menu and search, and their URLs show a
 * "turned off" page. Nothing is deleted: switching an app back on brings everything back, and
 * existing transactions still open from reports and other pages.
 */
export type Visibility = { hiddenApps?: string[]; hiddenPages?: string[] };

/** The pages that can be switched off (every sidebar page, once; owner-only admin pages always stay). */
export const TOGGLEABLE_PAGES = [...new Set(NAV.flatMap((a) => a.items.filter((i) => !i.owner).map((i) => i.path)))];

export function visibleNav(v: Visibility, isOwner = false, isCeo = false): NavApp[] {
  const apps = new Set(v.hiddenApps ?? []);
  const pages = new Set(v.hiddenPages ?? []);
  return NAV.filter((a) => !apps.has(a.id))
    .map((a) => ({ ...a, items: a.items.filter((i) => !pages.has(i.path) && (!i.owner || isOwner) && (!i.ceo || isCeo)) }))
    .filter((a) => a.items.length > 0);
}

/** True when an /app path (or a detail page under it) belongs only to switched-off apps or pages. */
export function isPathOff(v: Visibility, path: string): boolean {
  const base = navPathFor(path);
  const owners = NAV.filter((a) => a.items.some((i) => i.path === base));
  if (!owners.length) return false; // Home, Settings, forms and pages outside the apps stay on
  if ((v.hiddenPages ?? []).includes(base)) return true;
  return owners.every((a) => (v.hiddenApps ?? []).includes(a.id));
}

/** A Create menu entry is offered only while the list it belongs to is on. */
export function isCreateOff(v: Visibility, it: { type?: string; href?: string }): boolean {
  const list = it.type ? txnForType(it.type)?.list : it.href?.split("?")[0];
  return list ? isPathOff(v, list.replace(/^\/app\//, "")) : false;
}

const noopSubscribe = () => () => {};

export function useVisibility() {
  const { S: data } = useErp();
  const companies = useCompanies().data;
  // The server renders the menu without data; the first client render must match it, even when the
  // query cache already holds the user's data (otherwise React reports a hydration mismatch).
  const hydrated = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const S = hydrated ? data : undefined;
  const hiddenApps = S?.config.hiddenApps;
  const hiddenPages = S?.config.hiddenPages;
  const isOwner = S?.currentUser.isOwner === true;
  const isCeo = hydrated && companies?.globalRole === "ceo";
  return useMemo(() => {
    const v: Visibility = { hiddenApps, hiddenPages };
    return { v, nav: visibleNav(v, isOwner, isCeo), off: (path: string) => isPathOff(v, path) };
  }, [hiddenApps, hiddenPages, isOwner, isCeo]);
}
