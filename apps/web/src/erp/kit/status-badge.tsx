import { cn } from "@/lib/utils";

/** Document statuses (plus payment states) as QBO-like pills. Colour is never the only signal: the text is always shown. */
const TONE: Record<string, string> = {
  Draft: "bg-secondary text-secondary-foreground",
  Submitted: "bg-[#fff4d6] text-[#7a4f00]",
  Approved: "bg-[#e7f0ff] text-[#1f4fb3]",
  Posted: "bg-[#e3f5ec] text-[#15683f]",
  Paid: "bg-[#e3f5ec] text-[#15683f]",
  Reversed: "bg-[#f1ecff] text-[#4f36a8]",
  Cancelled: "bg-secondary text-muted-foreground line-through",
  Deleted: "bg-secondary text-muted-foreground",
  Overdue: "bg-[#fdeceb] text-[#b42318]",
  Open: "bg-[#fff0e8] text-[#9a3412]",
  "Partially paid": "bg-[#fff0e8] text-[#9a3412]",
  Active: "bg-[#e3f5ec] text-[#15683f]",
  Accepted: "bg-[#e3f5ec] text-[#15683f]",
  Pending: "bg-[#fff4d6] text-[#7a4f00]",
  Expired: "bg-secondary text-muted-foreground",
  "Locked · too many wrong codes": "bg-[#fdeceb] text-[#b42318]",
  Inactive: "bg-secondary text-muted-foreground",
};

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  return (
    <span data-slot="badge" className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap", TONE[status] ?? "bg-secondary text-secondary-foreground", className)}>
      {status}
    </span>
  );
}
