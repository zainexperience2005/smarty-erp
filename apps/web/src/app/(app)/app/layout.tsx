import type { Metadata } from "next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { AppShell } from "@/erp/shell/app-shell";

export const metadata: Metadata = { title: "Smarty ERP" };

/** Every signed-in screen lives under /app inside one client shell (rail, sidebar, top bar). */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <AppShell>
      <SpeedInsights />
      {children}
    </AppShell>
  );
}
