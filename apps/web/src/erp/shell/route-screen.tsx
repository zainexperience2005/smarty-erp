"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { matchRoute } from "./routes";
import { SCREENS } from "./screens";
import { formForPath } from "./form-routes";
import { useVisibility } from "./visibility";

/** Picks the screen for the current /app path. Unknown paths get a not-found page inside the shell. */
export function RouteScreen() {
  const pathname = usePathname();
  const { off } = useVisibility();
  const match = matchRoute(pathname);
  const route = match?.route;
  const form = route ? undefined : formForPath(pathname);
  const title = route?.title ?? (form ? (form.id ? form.form.title : `New ${form.form.title.toLowerCase()}`) : "Page not found");
  useEffect(() => {
    document.title = `${title} · Smarty ERP`;
  }, [title]);
  if (form) {
    const Form = form.form.component;
    // Remount per document so "save and new" / navigating between ids starts clean.
    return <Form key={form.id ?? "new"} id={form.id} listPath={form.form.listPath} />;
  }
  const Screen = route && SCREENS[route.path];
  if (!route || !Screen) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-3 px-4 py-24 text-center">
        <p className="text-xs font-semibold tracking-wider text-muted-foreground">404</p>
        <h1 className="text-2xl font-bold">This page doesn&apos;t exist</h1>
        <p className="text-muted-foreground">The link may be old or mistyped.</p>
        <Link href="/app/homepage" className="mt-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">
          Go to Home
        </Link>
      </div>
    );
  }
  if (off(pathname.replace(/^\/app\/?/, ""))) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-3 px-4 py-24 text-center">
        <h1 className="text-2xl font-bold">This page is turned off</h1>
        <p className="text-muted-foreground">Your company does not use {route.title}. An owner can switch it back on in Settings › Apps.</p>
        <Link href="/app/settings/apps" className="mt-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">
          Open Settings › Apps
        </Link>
      </div>
    );
  }
  return <Screen key={pathname} params={match!.params} />;
}
