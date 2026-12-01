"use client";

import Link from "next/link";
import { ChartColumn, LayoutGrid, Plus, Settings, type LucideProps } from "lucide-react";
import type { ComponentType } from "react";
import { cn } from "@/lib/utils";
import { useSidebar } from "@/components/ui/sidebar";
import { HOME, appForPath } from "./nav-config";
import { CreateMenu } from "./create-menu";
import { DownloadsMenu } from "./downloads-menu";
import { useVisibility } from "./visibility";

function RailItem({
  label,
  icon: Icon,
  href,
  onClick,
  active,
  downloadLabel,
}: {
  label: string;
  icon: ComponentType<LucideProps>;
  href?: string;
  onClick?: () => void;
  active?: boolean;
  downloadLabel?: string;
}) {
  const inner = (
    <>
      <span
        className={cn(
          "flex size-9 items-center justify-center rounded-lg transition-colors",
          active ? "bg-accent text-primary shadow-sm ring-1 ring-primary/15" : "text-muted-foreground group-hover/rail:bg-secondary group-hover/rail:text-foreground",
        )}
      >
        <Icon className="size-[18px]" strokeWidth={1.8} aria-hidden />
      </span>
      <span className={cn("max-w-full truncate px-0.5 text-[10px] leading-tight", active ? "font-semibold text-primary" : "text-muted-foreground")}>
        {label}
      </span>
    </>
  );
  const cls = "group/rail flex w-full flex-col items-center gap-1 rounded-md py-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring";
  if (href && downloadLabel) {
    return <a href={href} download className={cls} title={downloadLabel} aria-label={downloadLabel}>{inner}</a>;
  }
  return href ? (
    <Link href={href} className={cls} aria-current={active ? "page" : undefined} title={label}>
      {inner}
    </Link>
  ) : (
    <button type="button" className={cls} onClick={onClick} aria-pressed={active} title={label}>
      {inner}
    </button>
  );
}

/**
 * QBO-style icon rail (desktop only): logo, Create, Home, Reports, All apps, pinned apps, settings.
 * `path` is the current /app path ("" while the URL is not known yet, e.g. in the static App Shell).
 */
export function IconRail({ path = "" }: { path?: string }) {
  const current = appForPath(path);
  const { open, toggleSidebar } = useSidebar();
  const { nav, off } = useVisibility();

  return (
    <nav
      aria-label="Apps"
      className="fixed inset-y-0 left-0 z-20 hidden w-(--rail-width) flex-col items-center gap-1 overflow-y-auto border-r border-sidebar-border bg-sidebar px-1.5 py-3 md:flex"
    >
      <Link href="/app/homepage" className="mb-2 flex size-10 items-center justify-center rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Smarty ERP home">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/smarty-mark-512.png" alt="" className="size-10 rounded-xl shadow-md shadow-primary/20" />
      </Link>

      <CreateMenu className="mb-1 flex w-full flex-col items-center gap-1 rounded-md py-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span className="flex size-9 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm transition-transform hover:scale-105">
          <Plus className="size-5" strokeWidth={2.2} aria-hidden />
        </span>
        <span className="text-[10px] font-semibold leading-tight">Create</span>
      </CreateMenu>

      <RailItem label={HOME.label} icon={HOME.icon} href="/app/homepage" active={path === HOME.path} />
      {!off("reports") && <RailItem label="Reports" icon={ChartColumn} href="/app/reports" active={current?.id === "reports"} />}
      <RailItem label="All apps" icon={LayoutGrid} onClick={toggleSidebar} active={open} />

      <div className="mt-2 mb-1 w-full border-t border-sidebar-border pt-2 text-center text-[9px] font-semibold tracking-wider text-muted-foreground">PINNED</div>
      {nav.filter((a) => a.pinned).map((a) => (
        <RailItem key={a.id} label={a.label.split(" ")[0]} icon={a.icon} href={`/app/${a.items[0].path}`} active={current?.id === a.id} />
      ))}

      <div className="mt-auto w-full pt-2">
        <DownloadsMenu />
        <RailItem label="Settings" icon={Settings} href="/app/settings" active={path.startsWith("settings")} />
      </div>
    </nav>
  );
}
