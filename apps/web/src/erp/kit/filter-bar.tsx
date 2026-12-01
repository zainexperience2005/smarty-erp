"use client";

import { Children, useState, type ReactNode } from "react";
import { Calendar, ChevronDown, Download, Filter, Printer } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

// ── Date ranges (ISO yyyy-mm-dd, inclusive; financial year runs July–June) ─────────────

export type DateRange = { preset: DatePreset; from?: string; to?: string };
export type DatePreset = "all" | "today" | "thisMonth" | "lastMonth" | "last30" | "last12Months" | "thisFY" | "lastFY" | "custom";

export const DATE_PRESETS: { id: DatePreset; label: string }[] = [
  { id: "all", label: "All dates" },
  { id: "today", label: "Today" },
  { id: "thisMonth", label: "This month" },
  { id: "lastMonth", label: "Last month" },
  { id: "last30", label: "Last 30 days" },
  { id: "last12Months", label: "Last 12 months" },
  { id: "thisFY", label: "This financial year" },
  { id: "lastFY", label: "Last financial year" },
  { id: "custom", label: "Custom dates" },
];

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Resolves a preset to concrete from/to dates (undefined = open-ended). */
export function resolveRange(r: DateRange, now = new Date()): { from?: string; to?: string } {
  const y = now.getFullYear();
  const m = now.getMonth();
  const fyStart = m >= 6 ? y : y - 1; // July = month 6
  switch (r.preset) {
    case "all":
      return {};
    case "today":
      return { from: iso(now), to: iso(now) };
    case "thisMonth":
      return { from: iso(new Date(y, m, 1)), to: iso(new Date(y, m + 1, 0)) };
    case "lastMonth":
      return { from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 0)) };
    case "last30":
      return { from: iso(new Date(y, m, now.getDate() - 29)), to: iso(now) };
    case "last12Months":
      return { from: iso(new Date(y, m - 11, 1)), to: iso(now) };
    case "thisFY":
      return { from: `${fyStart}-07-01`, to: `${fyStart + 1}-06-30` };
    case "lastFY":
      return { from: `${fyStart - 1}-07-01`, to: `${fyStart}-06-30` };
    case "custom":
      return { from: r.from || undefined, to: r.to || undefined };
  }
}

/** True when an ISO date falls inside the range. */
export function inRange(date: string, r: DateRange) {
  const { from, to } = resolveRange(r);
  return (!from || date >= from) && (!to || date <= to);
}

/** "Dates: Last 12 months" chip with presets and custom from/to. */
export function DateRangeChip({ value, onChange }: { value: DateRange; onChange: (r: DateRange) => void }) {
  const [open, setOpen] = useState(false);
  const label = value.preset === "custom" ? [value.from || "…", value.to || "…"].join(" – ") : DATE_PRESETS.find((p) => p.id === value.preset)?.label;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button variant="outline" className="rounded-full" />}>
        <Calendar aria-hidden />
        <span className="text-muted-foreground">Dates:</span> {label}
        <ChevronDown className="opacity-60" aria-hidden />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-2">
        <div className="flex flex-col" role="listbox" aria-label="Date range">
          {DATE_PRESETS.filter((p) => p.id !== "custom").map((p) => (
            <button
              key={p.id}
              type="button"
              role="option"
              aria-selected={value.preset === p.id}
              onClick={() => {
                onChange({ preset: p.id });
                setOpen(false);
              }}
              className={cn("rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent", value.preset === p.id && "bg-accent font-semibold")}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2 border-t pt-2">
          <div className="flex flex-col gap-1">
            <Label htmlFor="range-from" className="text-xs">
              From
            </Label>
            <Input id="range-from" type="date" value={value.preset === "custom" ? (value.from ?? "") : ""} onChange={(e) => onChange({ preset: "custom", from: e.target.value, to: value.preset === "custom" ? value.to : undefined })} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="range-to" className="text-xs">
              To
            </Label>
            <Input id="range-to" type="date" value={value.preset === "custom" ? (value.to ?? "") : ""} onChange={(e) => onChange({ preset: "custom", from: value.preset === "custom" ? value.from : undefined, to: e.target.value })} />
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

// ── Filter bar pieces ─────────────────────────────────────────────────────────────────

/** A compact select, e.g. "All transactions ▾". */
export function FilterSelect<V extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: V;
  onChange: (v: V) => void;
  options: { value: V; label: string }[];
  label: string;
}) {
  return (
    <NativeSelect aria-label={label} value={value} onChange={(e) => onChange(e.target.value as V)}>
      {options.map((o) => (
        <NativeSelectOption key={o.value} value={o.value}>
          {o.label}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );
}

/** "Filter" button opening a popover with extra filters; shows how many are active. */
export function FilterPopover({ active = 0, children, onReset }: { active?: number; children: ReactNode; onReset?: () => void }) {
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="outline" />}>
        <Filter aria-hidden /> Filter
        {active > 0 && <span className="ml-0.5 rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground">{active}</span>}
      </PopoverTrigger>
      <PopoverContent align="start" className="flex w-72 flex-col gap-3">
        {children}
        {onReset && (
          <Button variant="ghost" size="sm" className="self-end" onClick={onReset}>
            Reset filters
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** Row of filters (left) and table tools (right): export, print, table settings. */
export function FilterBar({
  children,
  onExport,
  onPrint,
  settings,
}: {
  children?: ReactNode;
  onExport?: () => void;
  onPrint?: () => void;
  /** Usually <ColumnSettings table={table} />. */
  settings?: ReactNode;
}) {
  // Only icons (no filters): a slim right-aligned strip instead of an empty card.
  const bare = Children.toArray(children).length === 0;
  return (
    <div className={cn("flex flex-wrap items-center gap-2", bare ? "-mt-2 -mb-1" : "rounded-xl border bg-card p-3 shadow-card")} role="toolbar" aria-label="Filters">
      {children}
      <div className="ml-auto flex items-center gap-0.5">
        {onExport && (
          <Button variant="ghost" size="icon" onClick={onExport} aria-label="Export to CSV">
            <Download aria-hidden />
          </Button>
        )}
        {onPrint && (
          <Button variant="ghost" size="icon" onClick={onPrint} aria-label="Print">
            <Printer aria-hidden />
          </Button>
        )}
        {settings}
      </div>
    </div>
  );
}
