"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

type Item = { id: string; kind: string; title: string; body: string; link: string | null; created: string; read: boolean };
type Feed = { items: Item[]; unread: number };

const key = ["notifications"] as const;

/** The Mac app exposes Tauri's notification plugin to this site (apps/desktop capabilities). */
type TauriNotification = {
  isPermissionGranted: () => Promise<boolean>;
  requestPermission: () => Promise<string>;
  sendNotification: (o: { title: string; body?: string }) => void;
};
const tauriNotification = (): TauriNotification | undefined =>
  (globalThis as { __TAURI__?: { notification?: TauriNotification } }).__TAURI__?.notification;

/**
 * Native notifications for new items:
 *  - Mac app: Tauri's notification plugin (macOS Notification Centre);
 *  - browsers: the standard Notification API, only after the person turned alerts on.
 */
async function showOnDesktop(items: Item[]) {
  if (!items.length) return;
  const list = [...items.slice(0, 3).map((n) => ({ title: n.title, body: n.body }))];
  if (items.length > 3) list.push({ title: "Smarty ERP", body: `${items.length - 3} more notifications` });
  try {
    const api = tauriNotification();
    if (api) {
      let granted = await api.isPermissionGranted();
      if (!granted) granted = (await api.requestPermission()) === "granted";
      if (granted) list.forEach((n) => api.sendNotification(n));
      return;
    }
    if (typeof Notification !== "undefined" && Notification.permission === "granted") list.forEach((n) => new Notification(n.title, { body: n.body }));
  } catch {
    // Native notifications are a bonus; the bell still shows everything.
  }
}

/** Browser only: offer to turn on desktop alerts (never asked unprompted). */
function BrowserAlertsToggle() {
  const [state, setState] = useState<NotificationPermission | "unsupported">(() =>
    typeof Notification === "undefined" || tauriNotification() ? "unsupported" : Notification.permission,
  );
  if (state !== "default") return null;
  return (
    <Button variant="secondary" size="sm" className="mx-2 mt-2 w-[calc(100%-1rem)]" onClick={() => Notification.requestPermission().then(setState)}>
      Turn on desktop alerts
    </Button>
  );
}

const ago = (iso: string) => {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
};

/** Top-bar bell: unread count, a popover with the latest notifications, native alerts for new ones. */
export function NotificationBell({ buttonClassName = "" }: { buttonClassName?: string } = {}) {
  const qc = useQueryClient();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const seen = useRef<Set<string> | null>(null);

  const feed = useQuery({
    queryKey: key,
    queryFn: async (): Promise<Feed> => {
      const res = await fetch("/api/notifications", { cache: "no-store" });
      if (!res.ok) throw new Error("Could not load notifications");
      return res.json();
    },
    refetchInterval: 30_000,
    refetchIntervalInBackground: true,
  });

  // Pop a native notification for anything new since the app opened.
  useEffect(() => {
    const items = feed.data?.items;
    if (!items) return;
    if (!seen.current) {
      seen.current = new Set(items.map((i) => i.id));
      return;
    }
    const fresh = items.filter((i) => !i.read && !seen.current!.has(i.id));
    fresh.forEach((i) => seen.current!.add(i.id));
    void showOnDesktop(fresh);
  }, [feed.data]);

  const read = useMutation({
    mutationFn: async (ids?: string[]) => {
      const res = await fetch("/api/notifications", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "read", ids }) });
      if (!res.ok) throw new Error("Could not update notifications");
      return (await res.json()) as Feed;
    },
    onSuccess: (data) => qc.setQueryData(key, data),
  });

  const unread = feed.data?.unread ?? 0;
  const items = feed.data?.items ?? [];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className={cn("relative", buttonClassName)} aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}>
        <Bell className="size-[18px]" aria-hidden />
        {unread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[18px] rounded-full bg-destructive px-1 text-center text-[10px] leading-[18px] font-bold text-white">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(380px,calc(100vw-2rem))] gap-0 p-0">
        <div className="flex items-center justify-between border-b px-3.5 py-2.5">
          <span className="font-semibold">Notifications</span>
          {unread > 0 && (
            <Button variant="link" size="sm" onClick={() => read.mutate(undefined)} disabled={read.isPending}>
              Mark all read
            </Button>
          )}
        </div>
        <BrowserAlertsToggle />
        <div className="max-h-[min(480px,65vh)] overflow-y-auto p-1">
          {feed.isPending ? (
            <p className="px-3 py-6 text-center text-muted-foreground">Loading…</p>
          ) : items.length === 0 ? (
            <p className="px-3 py-6 text-center text-muted-foreground">You&apos;re all caught up.</p>
          ) : (
            <ul>
              {items.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    className="flex w-full gap-2.5 rounded-md p-2.5 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => {
                      if (!n.read) read.mutate([n.id]);
                      if (n.link?.startsWith("/")) router.push(n.link);
                      else if (n.link) window.location.hash = n.link.replace(/^#/, "");
                      setOpen(false);
                    }}
                  >
                    <span
                      aria-hidden
                      className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.read ? "bg-border" : n.kind === "security" ? "bg-destructive" : "bg-blue-500")}
                    />
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className={cn("text-[13px]", !n.read && "font-semibold")}>{n.title}</span>
                      {n.body && <span className="text-xs leading-snug text-muted-foreground">{n.body}</span>}
                      <span className="text-[11px] text-muted-foreground">{ago(n.created)}</span>
                    </span>
                    {!n.read && <span className="sr-only">(unread)</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
