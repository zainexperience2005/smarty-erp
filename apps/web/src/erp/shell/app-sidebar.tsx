"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ChevronRight, PanelLeft } from "lucide-react";
import { cn } from "@/lib/utils";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { prefetch } from "../lib/api";
import { HOME, appForPath, navPathFor, type NavApp } from "./nav-config";
import { routeForPath } from "./routes";
import { useVisibility } from "./visibility";

/** Warm a route's datasets when the pointer reaches its link. */
function usePrefetchRoute() {
  const qc = useQueryClient();
  return (path: string) => {
    const r = routeForPath("/app/" + path);
    if (r) prefetch(qc, r.resources);
  };
}

/**
 * QBO-style "All apps" sidebar: one collapsible group per app, built from NAV.
 * `path` is the current /app path ("" while the URL is not known yet, e.g. in the static App Shell).
 */
export function AppSidebar({ path = "", companyName }: { path?: string; companyName?: string }) {
  const router = useRouter();
  const warm = usePrefetchRoute();
  const { isMobile, setOpenMobile, toggleSidebar } = useSidebar();
  const { nav } = useVisibility();
  const current = appForPath(path);
  const activePath = navPathFor(path);
  // The group of the current page starts open; opening another group closes the rest.
  const [openId, setOpenId] = useState<string | null>(current?.id ?? null);
  const shownOpen = openId ?? current?.id ?? null;

  const navigated = () => isMobile && setOpenMobile(false);
  const openApp = (app: NavApp, open: boolean) => {
    if (!open) return setOpenId(""); // "" = every group closed
    setOpenId(app.id);
    if (!app.items.some((i) => i.path === activePath)) {
      router.push(`/app/${app.items[0].path}`);
      navigated();
    }
  };

  return (
    <Sidebar collapsible="offcanvas">
      <SidebarHeader className="flex-row items-center justify-between gap-2 px-4 pt-4 pb-2">
        <span className="flex min-w-0 flex-col leading-tight">
          <span className="truncate text-[15px] font-semibold text-foreground">Smarty ERP</span>
          <span className="truncate text-xs text-muted-foreground">{companyName ?? "Workspace"}</span>
        </span>
        <button
          type="button"
          onClick={toggleSidebar}
          aria-label="Collapse menu"
          className="hidden size-8 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring md:inline-flex"
        >
          <PanelLeft className="size-4" aria-hidden />
        </button>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup className="py-1">
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                isActive={path === HOME.path}
                className="h-10 rounded-lg data-active:font-semibold"
                render={<Link href="/app/homepage" onClick={navigated} onMouseEnter={() => warm(HOME.path)} />}
              >
                <AppTile icon={HOME.icon} tone="" />
                <span>{HOME.label}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>
        <SidebarGroup className="py-0">
          <SidebarGroupLabel className="sr-only">Apps</SidebarGroupLabel>
          <SidebarMenu>
            {nav.map((app) => {
              const isOpen = shownOpen === app.id;
              return (
                <Collapsible key={app.id} open={isOpen} onOpenChange={(o) => openApp(app, o)} render={<SidebarMenuItem />}>
                  <CollapsibleTrigger
                    render={
                      <SidebarMenuButton className={cn("h-10 rounded-lg font-medium", current?.id === app.id && "bg-sidebar-accent font-semibold text-sidebar-accent-foreground")}>
                        <AppTile icon={app.icon} tone={app.tone} />
                        <span>{app.label}</span>
                        <ChevronRight className={cn("ml-auto transition-transform duration-200", isOpen && "rotate-90")} aria-hidden />
                      </SidebarMenuButton>
                    }
                  />
                  <CollapsibleContent>
                    <SidebarMenuSub className="mr-0 pr-0">
                      {app.items.map((item) => {
                        const active = item.path === activePath && current?.id === app.id;
                        return (
                          <SidebarMenuSubItem key={item.path}>
                            <SidebarMenuSubButton
                              isActive={active}
                              className="h-8 rounded-md data-active:font-semibold data-active:text-primary"
                              render={
                                <Link
                                  href={`/app/${item.path}`}
                                  aria-current={active ? "page" : undefined}
                                  onClick={navigated}
                                  onMouseEnter={() => warm(item.path)}
                                  onFocus={() => warm(item.path)}
                                />
                              }
                            >
                              <span>{item.label}</span>
                            </SidebarMenuSubButton>
                          </SidebarMenuSubItem>
                        );
                      })}
                    </SidebarMenuSub>
                  </CollapsibleContent>
                </Collapsible>
              );
            })}
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>
    </Sidebar>
  );
}

/** App icon (Stitch: plain line icon, indigo when the app is active). `tone` is kept for the nav config. */
function AppTile({ icon: Icon }: { icon: React.ComponentType<{ className?: string }>; tone: string }) {
  return (
    <span className="flex size-6 shrink-0 items-center justify-center text-muted-foreground group-data-active/menu-button:text-primary [[data-active]_&]:text-primary" aria-hidden>
      <Icon className="size-[18px]" />
    </span>
  );
}
