import { cn } from "@/lib/utils";

/** Document statuses (plus payment states) as QBO-like pills. Colour is never the only signal: the text is always shown. */
const GOOD = "bg-success-soft text-success";
const WAIT = "bg-warning-soft text-warning";
const BAD = "bg-danger-soft text-destructive";
const INFO = "bg-accent text-accent-foreground";
const NONE = "bg-secondary text-muted-foreground";
const TONE: Record<string, string> = {
  Draft: NONE,
  Submitted: WAIT,
  Approved: INFO,
  Posted: GOOD,
  Paid: GOOD,
  Reversed: INFO,
  Cancelled: NONE + " line-through",
  Deleted: NONE,
  Overdue: BAD,
  Open: WAIT,
  "Partially paid": WAIT,
  Active: GOOD,
  Accepted: GOOD,
  Pending: WAIT,
  Expired: NONE,
  "Locked · too many wrong codes": BAD,
  Inactive: NONE,
  Completed: GOOD,
  Current: GOOD,
  Blocked: BAD,
  Error: BAD,
  "Over budget": WAIT,
};

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  return (
    <span data-slot="badge" className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap", TONE[status] ?? NONE, className)}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden />
      {status}
    </span>
  );
}
