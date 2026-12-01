"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export type SimpleCol = { label: ReactNode; align?: "left" | "right"; className?: string; /** false = not printed. */ print?: boolean };

/**
 * A small static table (dialogs, report bodies, detail pages). Lists with sorting and paging use DataTable.
 * Columns are strings or {label, align}; money columns should be right-aligned.
 */
export function SimpleTable({
  cols,
  rows,
  empty = "No records yet.",
  loading,
  footer,
  className,
  dense,
}: {
  cols: (string | SimpleCol)[];
  rows: ReactNode[][];
  empty?: ReactNode;
  loading?: boolean;
  /** Totals row(s), rendered bold. */
  footer?: ReactNode[][];
  className?: string;
  dense?: boolean;
}) {
  const c = cols.map((x) => (typeof x === "string" ? { label: x } : x));
  // Not printed: columns marked print: false, and an unlabelled last column (row buttons).
  const noPrint = c.map((col, i) => col.print === false || (i === c.length - 1 && i > 0 && col.label === ""));
  const hide = (i: number) => (noPrint[i] ? "hide" : undefined);
  const cell = (i: number) => cn(c[i]?.align === "right" && "text-right tabular-nums", c[i]?.className, dense ? "py-1.5" : "py-2.5");
  return (
    <div className={cn("overflow-hidden rounded-xl border bg-card shadow-card", noPrint.filter((x) => !x).length > 7 && "print-landscape", className)}>
      <Table>
        <TableHeader>
          <TableRow className="bg-muted/50 hover:bg-muted/50">
            {c.map((col, i) => (
              <TableHead key={i} data-print={hide(i)} className={cn("h-9 text-xs font-semibold text-muted-foreground", col.align === "right" && "text-right", col.className)}>
                {col.label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading ? (
            Array.from({ length: 4 }, (_, r) => (
              <TableRow key={r} className="hover:bg-transparent">
                {c.map((col, i) => (
                  <TableCell key={i} className="py-3">
                    <Skeleton className={cn("h-4", col.align === "right" ? "ml-auto w-16" : "w-3/4")} />
                  </TableCell>
                ))}
              </TableRow>
            ))
          ) : rows.length === 0 ? (
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={c.length} className="h-24 text-center whitespace-normal text-muted-foreground" data-print-empty>
                {empty}
              </TableCell>
            </TableRow>
          ) : (
            rows.map((r, ri) => (
              <TableRow key={ri}>
                {r.map((v, i) => (
                  <TableCell key={i} data-print={hide(i)} className={cell(i)}>
                    {v}
                  </TableCell>
                ))}
              </TableRow>
            ))
          )}
          {!loading &&
            footer?.map((r, ri) => (
              <TableRow key={`f${ri}`} data-total className="border-t-2 bg-muted/30 font-semibold hover:bg-muted/30">
                {r.map((v, i) => (
                  <TableCell key={i} data-print={hide(i)} className={cell(i)}>
                    {v}
                  </TableCell>
                ))}
              </TableRow>
            ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** Label/value pairs in a responsive grid (document details). */
export function DetailGrid({ items, className }: { items: [ReactNode, ReactNode][]; className?: string }) {
  return (
    <dl className={cn("grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3", className)}>
      {items.map(([k, v], i) => (
        <div key={i} className="min-w-0">
          <dt className="text-xs text-muted-foreground">{k}</dt>
          <dd className="mt-0.5 break-words">{v === "" || v === undefined || v === null ? "—" : v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Section heading inside a page or dialog. */
export function SectionTitle({ children, action, className }: { children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("mb-2.5 flex items-center justify-between gap-2", className)}>
      <h2 className="text-base font-semibold">{children}</h2>
      {action}
    </div>
  );
}
