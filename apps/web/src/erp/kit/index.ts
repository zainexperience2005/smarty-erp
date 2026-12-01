/** Page kit (CLAUDE.md Phase 0.4): building blocks for every QBO-style list page. */
export { PageHeader, SplitButton, type Crumb, type MenuAction } from "./page-header";
export { FilterBar, FilterPopover, FilterSelect, DateRangeChip, DATE_PRESETS, inRange, resolveRange, type DateRange, type DatePreset } from "./filter-bar";
export { DataTable, ColumnSettings, useDataTable, kitColumns, kitFeatures, type KitColumn, type KitTable, type KitColumnMeta } from "./data-table";
export { MoneyCell } from "./money-cell";
export { StatusBadge } from "./status-badge";
export { TransactionFormLayout, saveLabels, useUnsavedChangesWarning, type SaveMode } from "./transaction-form";
export { printPage, printedAt, usePrintContext, usePrintMode } from "./print";
export { PrintHeader, PrintedBy } from "./print-header";
