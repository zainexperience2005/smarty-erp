"use client";

import { AnimatePresence, motion } from "framer-motion";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { useErp } from "../lib/api";
import { UIProvider } from "../ui/feedback";
import { AssistantProvider } from "../assistant/assistant-panel";
import { Splash } from "../ui/loading";
import type { Core } from "../lib/types";
import { AppSidebar } from "./app-sidebar";
import { IconRail } from "./icon-rail";
import { TopBar } from "./top-bar";
import { pathForLegacyHash } from "./routes";
import { TasksProvider } from "./tasks-panel";
import "./shell.css";

/** Old bookmarks and notification links use #/Page; send them to the page's real route. */
function useLegacyHashRedirect() {
  const router = useRouter();
  useEffect(() => {
    const follow = () => {
      const target = pathForLegacyHash(window.location.hash);
      if (target) router.replace(target);
    };
    follow();
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, [router]);
}

/**
 * Root of every /app page. The shell and the page always render (also on the server, which Next 16
 * needs to validate instant navigation); the boot splash covers them until the core data arrives.
 * Data errors are shown by the page itself (WithData → retry).
 */
export function AppShell({ children }: { children: ReactNode }) {
  const { S, ready, error } = useErp();
  const [minSplashDone, setMinSplashDone] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setMinSplashDone(true), 650);
    return () => clearTimeout(t);
  }, []);
  useLegacyHashRedirect();
  const booted = ready && minSplashDone;

  return (
    <UIProvider>
      <AssistantProvider><TasksProvider><Frame core={S}>{children}</Frame></TasksProvider></AssistantProvider>
      <AnimatePresence>{!booted && !error && <Splash key="splash" />}</AnimatePresence>
    </UIProvider>
  );
}

/** Current /app path, without the prefix. Reading the URL must happen inside <Suspense> (Next 16). */
function useAppPath() {
  return usePathname().replace(/^\/app\/?/, "");
}

function RoutedRail() {
  return <IconRail path={useAppPath()} />;
}

function RoutedSidebar({ companyName }: { companyName?: string }) {
  const path = useAppPath();
  // Remount on navigation so the open group follows the current page.
  return <AppSidebar key={path.split("/")[0]} path={path} companyName={companyName} />;
}

function PageTransition({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <motion.div key={pathname} className="min-w-0 flex-1" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18, ease: "easeOut" }}>
      {children}
    </motion.div>
  );
}

function Frame({ core, children }: { core?: Core; children: ReactNode }) {
  return (
    <SidebarProvider className="app-shell" style={{ "--rail-width": "4.5rem", "--sidebar-width": "14.5rem" } as CSSProperties}>
      <div aria-hidden data-rail-spacer className="hidden w-(--rail-width) shrink-0 md:block" />
      {/* Fallbacks are the same components with nothing highlighted, so the static shell has no layout shift. */}
      <Suspense fallback={<IconRail />}>
        <RoutedRail />
      </Suspense>
      <Suspense fallback={<AppSidebar companyName={core?.config.name} />}>
        <RoutedSidebar companyName={core?.config.name} />
      </Suspense>
      <SidebarInset className="min-w-0 bg-background">
        <TopBar core={core} />
        <Suspense>
          <PageTransition>{children}</PageTransition>
        </Suspense>
      </SidebarInset>
    </SidebarProvider>
  );
}
