"use client";

import { Bot, Download, Laptop, MonitorDown, Puzzle } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

const DOWNLOADS = [
  {
    href: "/downloads/Smarty-ERP-Windows-Setup.exe",
    file: "Smarty-ERP-Windows-Setup.exe",
    title: "Windows app",
    body: "Smarty ERP in its own window on Windows 10 and 11. Sign-in opens your browser once.",
    icon: MonitorDown,
    tone: "bg-accent text-primary",
  },
  {
    href: "/downloads/Smarty-ERP-macOS-AppleSilicon.dmg",
    file: "Smarty-ERP-macOS-AppleSilicon.dmg",
    title: "Mac app (Apple Silicon)",
    body: "For Macs with M1, M2, M3 or M4 chips. First open: right-click the app › Open.",
    icon: Laptop,
    tone: "bg-secondary text-foreground",
  },
  {
    href: "/downloads/Smarty-ERP-Claude-plugin.zip",
    file: "Smarty-ERP-Claude-plugin.zip",
    title: "Claude plugin",
    body: "Adds the Smarty ERP connector to Claude. After installing, type /setup-smarty-erp in Claude.",
    icon: Puzzle,
    tone: "bg-success-soft text-success",
  },
  {
    href: "/downloads/Smarty-ERP-ChatGPT-connector.zip",
    file: "Smarty-ERP-ChatGPT-connector.zip",
    title: "ChatGPT connector",
    body: "Setup steps and project instructions to connect Smarty ERP to ChatGPT (Developer mode).",
    icon: Bot,
    tone: "bg-warning-soft text-warning",
  },
] as const;

/** Icon-rail Downloads button: the Windows and Mac apps, the Claude plugin and the ChatGPT connector kit. */
export function DownloadsMenu() {
  return (
    <Popover>
      <PopoverTrigger
        className="group/rail flex w-full flex-col items-center gap-1 rounded-md py-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-label="Downloads"
        title="Downloads"
      >
        <span className="flex size-9 items-center justify-center rounded-lg text-muted-foreground transition-colors group-hover/rail:bg-secondary group-hover/rail:text-foreground group-aria-expanded/rail:bg-accent group-aria-expanded/rail:text-primary">
          <Download className="size-[18px]" strokeWidth={1.8} aria-hidden />
        </span>
        <span className="text-[10px] leading-tight text-muted-foreground">Downloads</span>
      </PopoverTrigger>
      <PopoverContent side="right" align="end" className="w-80 gap-2 p-2">
        <p className="px-2 pt-1 pb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Downloads</p>
        {DOWNLOADS.map((d) => (
          <a
            key={d.href}
            href={d.href}
            download={d.file}
            className="flex items-start gap-3 rounded-lg p-2.5 outline-none transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-lg", d.tone)} aria-hidden>
              <d.icon className="size-5" />
            </span>
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="font-semibold">{d.title}</span>
              <span className="text-xs leading-snug text-muted-foreground">{d.body}</span>
            </span>
          </a>
        ))}
      </PopoverContent>
    </Popover>
  );
}
