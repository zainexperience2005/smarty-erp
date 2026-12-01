import { cn } from "@/lib/utils";

/**
 * Money in minor units (paisa/cents), right-aligned with tabular digits.
 * Negative amounts show in parentheses like QBO; the currency code is muted.
 */
export function MoneyCell({ minor, currency = "PKR", className, showCurrency = true }: { minor: number | null | undefined; currency?: string; className?: string; showCurrency?: boolean }) {
  const value = Number(minor ?? 0) / 100;
  const text = Math.abs(value).toLocaleString("en-PK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (
    <span className={cn("tabular-nums whitespace-nowrap", value < 0 && "text-destructive", className)}>
      {showCurrency && <span className="mr-1 text-xs text-muted-foreground">{currency}</span>}
      {value < 0 ? `(${text})` : text}
    </span>
  );
}
