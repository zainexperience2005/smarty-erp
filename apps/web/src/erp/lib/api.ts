"use client";

import { useMutation, useQueries, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback, useRef } from "react";
import type { ErpData, Resource, ResourceMap } from "./types";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function onUnauthorized(status: number) {
  if (status === 401 && typeof window !== "undefined" && window.location.pathname !== "/login") {
    // Session expired: a full navigation lets the proxy route to the sign-in page.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/login");
  }
}

export async function fetchResource<R extends Resource>(r: R, signal?: AbortSignal): Promise<ResourceMap[R]> {
  const res = await fetch(`/api/erp?r=${encodeURIComponent(r)}`, { credentials: "same-origin", signal, cache: "no-store" });
  const body = await res.json().catch(() => ({ error: "Unexpected server response" }));
  if (!res.ok) {
    onUnauthorized(res.status);
    throw new ApiError(body.error ?? "Request failed", res.status);
  }
  return body as ResourceMap[R];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function postAction<T = any>(body: Record<string, unknown>): Promise<T> {
  const res = await fetch("/api/erp", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await res.json().catch(() => ({ error: "Unexpected server response" }));
  if (!res.ok) {
    onUnauthorized(res.status);
    throw new ApiError(result.error ?? "Request failed", res.status);
  }
  return result as T;
}

export const erpKey = (r: Resource) => ["erp", r] as const;
export const erpQuery = <R extends Resource>(r: R) => ({
  queryKey: erpKey(r),
  queryFn: ({ signal }: { signal: AbortSignal }) => fetchResource(r, signal),
});

export const prefetch = (qc: QueryClient, resources: Resource[]) =>
  Promise.all(resources.map((r) => qc.prefetchQuery(erpQuery(r))));

const EMPTY: Omit<ErpData, keyof ResourceMap["core"]> = {
  items: [],
  documents: [],
  deletedDocuments: [],
  ledger: [],
  allocations: [],
  budgets: [],
  statements: [],
  matches: [],
  bankCategories: [],
  bankRules: [],
  reconciliations: [],
  recurring: [],
  attachments: [],
  leads: [],
  opportunities: [],
  customerAgreements: [],
  appointments: [],
  customReports: [],
  cashPlan: [],
  projects: [],
  employees: [],
  timeActivities: [],
  mileage: [],
  stockAdjustments: [],
  periods: [],
  audit: [],
};

/**
 * Loads the datasets a screen needs (plus `core`) in parallel and merges them into the
 * original app's `S` shape. `ready` turns true once every requested dataset has arrived.
 */
export function useErp(resources: Resource[] = []) {
  const list: Resource[] = ["core", ...resources.filter((r) => r !== "core")];
  return useQueries({
    queries: list.map((r) => erpQuery(r)),
    combine: (results) => {
      const ready = results.every((r) => r.isSuccess);
      const error = results.find((r) => r.error)?.error as Error | undefined;
      if (!ready) return { ready: false as const, error, S: undefined };
      const S = { ...EMPTY } as ErpData;
      list.forEach((r, i) => {
        if (r === "core") Object.assign(S, results[i].data);
        else (S as unknown as Record<string, unknown>)[r] = results[i].data;
      });
      return { ready: true as const, error, S };
    },
  });
}

/** Run a write action, then refresh every dataset that is on screen. */
export function useAction() {
  const qc = useQueryClient();
  const busy = useRef(false);
  const { mutateAsync } = useMutation({ mutationFn: (body: Record<string, unknown>) => postAction(body) });
  return useCallback(
    async <T = Record<string, unknown>>(body: Record<string, unknown>): Promise<T | undefined> => {
      if (busy.current) return undefined;
      busy.current = true;
      try {
        const result = (await mutateAsync(body)) as T;
        await qc.invalidateQueries({ queryKey: ["erp"] });
        return result;
      } finally {
        busy.current = false;
      }
    },
    [qc, mutateAsync],
  );
}
