"use client";

import Link from "next/link";
import { ChartColumn, LayoutGrid, Plus, Settings, type LucideProps } from "lucide-react";
import type { ComponentType } from "react";
import { cn } from "@/lib/utils";
import { useSidebar } from "@/components/ui/sidebar";
import { HOME, appForPath } from "./nav-config";
import { CreateMenu } from "./create-menu";
import { useVisibility } from "./visibility";

function AppleLogo(props: LucideProps) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" {...props}>
      <path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" />
    </svg>
  );
}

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
        <RailItem label="Mac app" icon={AppleLogo} href="/downloads/Crossy-ERP-macOS-arm64.dmg" downloadLabel="Download Smarty ERP for Mac with Apple Silicon" />
        <RailItem label="Settings" icon={Settings} href="/app/settings" active={path.startsWith("settings")} />
      </div>
    </nav>
  );
}
