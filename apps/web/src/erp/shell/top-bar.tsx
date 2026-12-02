"use client";

import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { CircleHelp, ListChecks, LogOut, Moon, PanelLeft, Plus, Search, Settings, Sparkles, Sun, Users } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { useSidebar } from "@/components/ui/sidebar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { initials } from "../lib/format";
import type { Core } from "../lib/types";
import { HelpGuide } from "../dialogs/help";
import { NotificationBell } from "../notifications";
import { useUI } from "../ui/feedback";
import { useAssistant } from "../assistant/assistant-panel";
import { CreateMenu } from "./create-menu";
import { GlobalSearch } from "./global-search";
import { SettingsMenu } from "./settings-menu";
import { CompanySwitcher, ROLE_NAME } from "./company-switcher";

import { useTasksPanel } from "./tasks-panel";

const iconBtn =
  "inline-flex size-9 items-center justify-center rounded-full text-foreground outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring";

/** QBO-style top bar: company, wide search, help, notifications, settings gear, account. */
export function TopBar({ core }: { core?: Core }) {
  const { dialog } = useUI();
  const assistant = useAssistant();
  const [searching, setSearching] = useState(false);
  const router = useRouter();
  const qc = useQueryClient();
  const showTasks = useTasksPanel();
  const { toggleSidebar, isMobile, open: sidebarOpen } = useSidebar();
  const me = core?.currentUser;

  const signOut = async () => {
    await authClient.signOut();
    qc.clear();
    router.replace("/login");
  };

  return (
    <div data-topbar className="sticky top-0 z-10 flex h-16 shrink-0 items-center gap-3 border-b bg-card/85 px-3 backdrop-blur supports-[backdrop-filter]:bg-card/70 md:px-6">
      {(isMobile || !sidebarOpen) && (
        <button type="button" className={iconBtn} onClick={toggleSidebar} aria-label="Show menu">
          <PanelLeft className="size-[18px]" aria-hidden />
        </button>
      )}
      <CompanySwitcher fallbackName={core?.config.name} />

      <button
        type="button"
        onClick={() => setSearching(true)}
        className="ml-auto flex h-10 min-w-0 flex-1 items-center gap-2 rounded-lg border border-border bg-secondary/70 px-3 text-left text-sm text-muted-foreground outline-none transition-colors hover:border-primary/30 hover:bg-card focus-visible:ring-2 focus-visible:ring-ring md:max-w-sm"
      >
        <Search className="size-4 shrink-0" aria-hidden />
        <span className="truncate">Navigate. Find transactions, contacts, reports and more.</span>
        <kbd className="ml-auto hidden rounded border bg-muted px-1.5 font-sans text-[11px] lg:inline">⌘K</kbd>
      </button>
      <GlobalSearch open={searching} onOpenChange={setSearching} />
      <CreateMenu side="bottom" className={iconBtn + " bg-primary text-primary-foreground hover:bg-primary/85 md:hidden"}>
        <Plus className="size-5" aria-hidden />
        <span className="sr-only">Create</span>
      </CreateMenu>

      <div className="flex items-center gap-0.5">
        <button type="button" className={iconBtn + " max-sm:hidden"} onClick={() => showTasks()} aria-label="Open Tasks" title="Tasks"><ListChecks className="size-[18px]" aria-hidden /></button>
        <button type="button" className={iconBtn + " max-sm:hidden"} onClick={() => assistant.open()} aria-label="Open Smarty Assistant" title="Smarty Assistant">
          <Sparkles className="size-[18px]" aria-hidden />
        </button>
        <button type="button" className={iconBtn + " max-sm:hidden"} onClick={() => dialog("Using Smarty ERP", <HelpGuide />)} aria-label="Help">
          <CircleHelp className="size-[18px]" aria-hidden />
        </button>
        <NotificationBell buttonClassName={iconBtn} />
        <SettingsMenu className={iconBtn + " max-sm:hidden"} isOwner={me?.isOwner === true} />
        {me ? (
        <DropdownMenu>
            <DropdownMenuTrigger
              className="ml-1 flex size-9 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={`Account: ${me.name || me.email}`}
            >
              {initials(me.name || me.email)}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuGroup>
                <DropdownMenuLabel className="flex flex-col gap-0.5">
                  <span className="truncate font-semibold text-foreground">{me.name}</span>
                  <span className="truncate text-xs font-normal">{me.email}</span>
                  <span className="text-xs font-normal">{me.role ? ROLE_NAME[me.role] : me.isOwner ? "Owner" : "Member"}</span>
                </DropdownMenuLabel>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              {/* On phones the Tasks and Help icons live here, so the top bar fits 390 px. */}
              <DropdownMenuItem className="sm:hidden" onClick={() => showTasks()}>
                <ListChecks aria-hidden /> Tasks
              </DropdownMenuItem>
              <DropdownMenuItem className="sm:hidden" onClick={() => dialog("Using Smarty ERP", <HelpGuide />)}>
                <CircleHelp aria-hidden /> Help
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => router.push("/app/settings/company")}>
                <Settings aria-hidden /> Account and settings
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => {
                const dark = document.documentElement.classList.toggle("dark");
                try { localStorage.setItem("crossy-theme", dark ? "dark" : "light"); } catch {}
              }}>
                <Moon aria-hidden className="dark:hidden" /><Sun aria-hidden className="hidden dark:block" />
                <span className="dark:hidden">Dark mode</span><span className="hidden dark:inline">Light mode</span>
              </DropdownMenuItem>
              {me.isOwner && (
                <DropdownMenuItem onClick={() => router.push("/app/users")}>
                  <Users aria-hidden /> Users
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={signOut}>
                <LogOut aria-hidden /> Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <span className="ml-1 size-9 animate-pulse rounded-full bg-muted" aria-hidden />
        )}
      </div>
    </div>
  );
}
