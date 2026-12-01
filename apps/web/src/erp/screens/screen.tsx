"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useErp } from "../lib/api";
import type { ErpData, Resource } from "../lib/types";

/** Page container: the QBO content column with its spacing. */
export function ScreenFrame({ children, className, wide }: { children: ReactNode; className?: string; wide?: boolean }) {
  return <div className={cn("mx-auto flex w-full flex-col gap-5 p-4 md:p-6 print:max-w-none print:gap-3 print:p-0", wide ? "max-w-[1440px]" : "max-w-7xl", className)}>{children}</div>;
}

/** Skeleton of a list page: header, filter row and table (QBO pattern). */
export function ListSkeleton({ cards = 0 }: { cards?: number }) {
  return (
    <ScreenFrame>
      <div aria-busy="true" aria-label="Loading" className="flex flex-col gap-5">
        <Skeleton className="h-3.5 w-40" />
        <div className="flex items-center justify-between gap-4">
          <Skeleton className="h-9 w-64" />
          <Skeleton className="h-9 w-36" />
        </div>
        {cards > 0 && (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: cards }, (_, i) => (
              <Skeleton key={i} className="h-28 rounded-xl" />
            ))}
          </div>
        )}
        <div className="flex gap-2">
          <Skeleton className="h-8 w-40" />
          <Skeleton className="h-8 w-24" />
          <Skeleton className="h-8 w-44" />
        </div>
        <div className="flex flex-col gap-0 overflow-hidden rounded-lg border">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="flex gap-4 border-b px-3 py-3.5 last:border-0">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-4 flex-1" />
              <Skeleton className="h-4 w-20" />
            </div>
          ))}
        </div>
      </div>
    </ScreenFrame>
  );
}

/**
 * Loads a screen's datasets and renders it once they are ready (skeleton first, error with retry).
 * `children` receives the merged data.
 */
export function WithData({ resources, children, skeleton }: { resources: Resource[]; children: (S: ErpData) => ReactNode; skeleton?: ReactNode }) {
  const { S, ready, error } = useErp(resources);
  if (error && !ready)
    return (
      <ScreenFrame>
        <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-20 text-center">
          <h1 className="text-xl font-bold">Couldn&apos;t load this page</h1>
          <p className="text-muted-foreground">{error.message}</p>
          <Button onClick={() => window.location.reload()}>Retry</Button>
        </div>
      </ScreenFrame>
    );
  if (!ready || !S) return <>{skeleton ?? <ListSkeleton />}</>;
  return <>{children(S)}</>;
}
