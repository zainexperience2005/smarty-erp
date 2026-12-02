"use client";

import {
  columnVisibilityFeature,
  createColumnHelper,
  createPaginatedRowModel,
  createSortedRowModel,
  rowPaginationFeature,
  rowSelectionFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  sortFn_datetime,
  sortFn_text,
  tableFeatures,
  useTable,
  type ColumnDef,
  type ReactTable,
  type RowData,
} from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Columns3 } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { usePrintMode } from "./print";

/** Per-column extras: alignment (money is right-aligned) and the name shown in column settings. */
export type KitColumnMeta = { align?: "left" | "right"; label?: string; className?: string; /** false = never printed (row actions, menus). */ print?: boolean };

/** Columns that never print: row checkboxes, the QBO "Action" column, and any column marked `print: false`. */
const printHidden = (id: string, meta?: KitColumnMeta) => id === "_select" || id === "action" || meta?.print === false;

/** The table features every Crossy list uses (TanStack Table v9 — features and row models are opt-in). */
export const kitFeatures = tableFeatures({
  rowSortingFeature,
  rowPaginationFeature,
  rowSelectionFeature,
  columnVisibilityFeature,
  sortedRowModel: createSortedRowModel(),
  paginatedRowModel: createPaginatedRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric, basic: sortFn_basic, datetime: sortFn_datetime, text: sortFn_text },
  columnMeta: {} as KitColumnMeta,
});
export type KitFeatures = typeof kitFeatures;
export type KitTable<T extends RowData> = ReactTable<KitFeatures, T>;
// Column value types differ per column; TanStack's ColumnDef is invariant in TValue, so a column list uses `any`.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type KitColumn<T extends RowData> = ColumnDef<KitFeatures, T, any>;

/** Typed column helper: `const col = kitColumns<Doc>(); col.accessor("date", {...})`. */
export const kitColumns = <T extends RowData>() => createColumnHelper<KitFeatures, T>();

function selectionColumn<T extends RowData>(): KitColumn<T> {
  return {
    id: "_select",
    enableSorting: false,
    enableHiding: false,
    meta: { className: "w-10" },
    header: ({ table }) => (
      <Checkbox
        aria-label="Select all rows on this page"
        checked={table.getIsAllPageRowsSelected()}
        indeterminate={table.getIsSomePageRowsSelected() && !table.getIsAllPageRowsSelected()}
        onCheckedChange={(v) => table.toggleAllPageRowsSelected(!!v)}
      />
    ),
    cell: ({ row }) => (
      <Checkbox aria-label="Select row" checked={row.getIsSelected()} onCheckedChange={(v) => row.toggleSelected(!!v)} onClick={(e) => e.stopPropagation()} />
    ),
  };
}

/** Builds a list table: sorting, "1–N of M" pagination, optional row selection, column visibility. */
export function useDataTable<T extends RowData>({
  data,
  columns,
  pageSize = 50,
  selectable = false,
  getRowId,
  hidden,
}: {
  data: T[];
  columns: KitColumn<T>[];
  pageSize?: number;
  selectable?: boolean;
  getRowId?: (row: T) => string;
  /** Column ids hidden at first; people can show them again from column settings. */
  hidden?: string[];
}): KitTable<T> {
  return useTable({
    features: kitFeatures,
    data,
    columns: selectable ? [selectionColumn<T>(), ...columns] : columns,
    getRowId: getRowId ? (row: T) => getRowId(row) : undefined,
    enableRowSelection: selectable,
    initialState: { pagination: { pageIndex: 0, pageSize }, columnVisibility: Object.fromEntries((hidden ?? []).map((id) => [id, false])) },
  });
}

/** QBO-style data table. Pass the table from useDataTable. */
export function DataTable<T extends RowData>({
  table,
  loading = false,
  skeletonRows = 8,
  empty,
  onRowClick,
  className,
}: {
  table: KitTable<T>;
  loading?: boolean;
  skeletonRows?: number;
  /** Shown when there are no rows (after loading). */
  empty?: ReactNode;
  onRowClick?: (row: T) => void;
  className?: string;
}) {
  const printing = usePrintMode();
  const visible = table.getVisibleLeafColumns();
  // Printing shows every filtered and sorted row, not just the current page.
  const rows = printing ? table.getPrePaginatedRowModel().rows : table.getRowModel().rows;
  const total = table.getRowCount();
  const { pageIndex, pageSize } = table.state.pagination;
  const from = total === 0 ? 0 : printing ? 1 : pageIndex * pageSize + 1;
  const to = printing ? total : Math.min(total, (pageIndex + 1) * pageSize);
  // More than 7 printed columns do not fit an A4 portrait page.
  const landscape = visible.filter((c) => !printHidden(c.id, c.columnDef.meta)).length > 7;

  return (
    <div className={cn("overflow-hidden rounded-xl border bg-card shadow-card", landscape && "print-landscape", className)}>
      <Table>
        <TableHeader>
          {table.getHeaderGroups().map((group) => (
            <TableRow key={group.id} className="bg-muted/50 hover:bg-muted/50">
              {group.headers.map((header) => {
                const meta = header.column.columnDef.meta;
                const sorted = header.column.getIsSorted();
                const canSort = header.column.getCanSort();
                return (
                  <TableHead
                    key={header.id}
                    data-print={printHidden(header.column.id, meta) ? "hide" : undefined}
                    className={cn("h-10 text-xs font-semibold text-muted-foreground", meta?.align === "right" && "text-right", meta?.className)}
                    aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : undefined}
                  >
                    {header.isPlaceholder ? null : canSort ? (
                      <button
                        type="button"
                        onClick={header.column.getToggleSortingHandler()}
                        className={cn(
                          "-mx-1 inline-flex items-center gap-1 rounded px-1 py-0.5 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
                          meta?.align === "right" && "flex-row-reverse",
                          sorted && "text-foreground",
                        )}
                      >
                        <table.FlexRender header={header} />
                        {sorted === "asc" ? <ArrowUp className="size-3.5" data-print="hide" /> : sorted === "desc" ? <ArrowDown className="size-3.5" data-print="hide" /> : <ArrowUpDown className="size-3.5 opacity-40" data-print="hide" />}
                      </button>
                    ) : (
                      <table.FlexRender header={header} />
                    )}
                  </TableHead>
                );
              })}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {loading ? (
            Array.from({ length: skeletonRows }, (_, i) => (
              <TableRow key={`sk${i}`} className="hover:bg-transparent">
                {visible.map((c) => (
                  <TableCell key={c.id} className="h-12" data-print={printHidden(c.id, c.columnDef.meta) ? "hide" : undefined}>
                    <Skeleton className={cn("h-4", c.columnDef.meta?.align === "right" ? "ml-auto w-20" : "w-3/4")} />
                  </TableCell>
                ))}
              </TableRow>
            ))
          ) : rows.length === 0 ? (
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={visible.length} className="h-48 p-0 text-center whitespace-normal" data-print-empty>
                {/* Stays in view when the table scrolls sideways on a phone. */}
                <div className="sticky left-0 w-[calc(100vw-2rem)] px-2 py-6 md:w-auto">{empty ?? <p className="text-muted-foreground">No records yet.</p>}</div>
              </TableCell>
            </TableRow>
          ) : (
            rows.map((row) => (
              <TableRow
                key={row.id}
                data-state={row.getIsSelected() ? "selected" : undefined}
                className={cn("h-12", onRowClick && "cursor-pointer")}
                onClick={onRowClick ? () => onRowClick(row.original) : undefined}
              >
                {row.getVisibleCells().map((cell) => {
                  const meta = cell.column.columnDef.meta;
                  return (
                    <TableCell key={cell.id} data-print={printHidden(cell.column.id, meta) ? "hide" : undefined} className={cn(meta?.align === "right" && "text-right tabular-nums", meta?.className)}>
                      <table.FlexRender cell={cell} />
                    </TableCell>
                  );
                })}
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2 text-xs text-muted-foreground" data-print="hide">
        <span aria-live="polite">
          {table.getSelectedRowModel().rows.length > 0 && <>{table.getSelectedRowModel().rows.length} selected · </>}
          {from}–{to} of {total}
        </span>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" onClick={() => table.previousPage()} disabled={!table.getCanPreviousPage()}>
            <ChevronLeft aria-hidden /> Previous
          </Button>
          <Button variant="ghost" size="sm" onClick={() => table.nextPage()} disabled={!table.getCanNextPage()}>
            Next <ChevronRight aria-hidden />
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Table settings: show / hide columns (the ⚙ in the filter bar). */
export function ColumnSettings<T extends RowData>({ table }: { table: KitTable<T> }) {
  const hideable = table.getAllLeafColumns().filter((c) => c.getCanHide());
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="Table settings" />}>
        <Columns3 aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Columns</DropdownMenuLabel>
          {hideable.map((c) => (
            <DropdownMenuCheckboxItem key={c.id} checked={c.getIsVisible()} onCheckedChange={(v) => c.toggleVisibility(!!v)}>
              {c.columnDef.meta?.label ?? c.id}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
