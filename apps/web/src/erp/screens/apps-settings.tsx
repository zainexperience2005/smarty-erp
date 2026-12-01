"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import type { ErpData } from "../lib/types";
import { useMutate } from "../ui/feedback";
import { NAV } from "../shell/nav-config";

/**
 * Settings › Apps (owners): choose which apps and which of their pages the company uses. Hidden
 * ones disappear from the main UI for everyone; no data is removed and the engine is unchanged.
 * A page listed under two apps (e.g. Sales orders) is one switch: it follows the page, not the app.
 */
export function AppsSettings({ S }: { S: ErpData }) {
  const mutate = useMutate();
  const owner = S.currentUser.isOwner;
  const [apps, setApps] = useState(() => new Set(S.config.hiddenApps ?? []));
  const [pages, setPages] = useState(() => new Set(S.config.hiddenPages ?? []));
  const [busy, setBusy] = useState(false);
  const dirty =
    [...apps].sort().join() !== [...(S.config.hiddenApps ?? [])].sort().join() ||
    [...pages].sort().join() !== [...(S.config.hiddenPages ?? [])].sort().join();

  const flip = (set: Set<string>, key: string, on: boolean) => {
    const next = new Set(set);
    if (on) next.delete(key);
    else next.add(key);
    return next;
  };

  const save = async () => {
    setBusy(true);
    try {
      await mutate({ action: "appVisibility", hiddenApps: [...apps], hiddenPages: [...pages] }, { keepOpen: true, success: "Apps saved" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        Switch off the apps and pages your company does not use. They disappear from the sidebar, Home, the Create menu and search for
        everyone. Nothing is deleted: switch them back on at any time. {!owner && "Only an owner can change this."}
      </p>
      <div className="grid gap-3 md:grid-cols-2">
        {NAV.filter((app) => app.items.some((i) => !i.owner)).map((app) => {
          const appOn = !apps.has(app.id);
          return (
            <section key={app.id} className="rounded-xl border bg-card p-4">
              <div className="flex items-center gap-3">
                <span className={cn("flex size-8 items-center justify-center rounded-lg", app.tone)} aria-hidden>
                  <app.icon className="size-4" />
                </span>
                <label htmlFor={`app-${app.id}`} className="flex-1 font-semibold">
                  {app.label}
                </label>
                <Switch id={`app-${app.id}`} checked={appOn} disabled={!owner} onCheckedChange={(on) => setApps((s) => flip(s, app.id, on))} />
              </div>
              <ul className={cn("mt-3 flex flex-col gap-2 border-t pt-3", !appOn && "opacity-50")}>
                {app.items.filter((item) => !item.owner).map((item) => {
                  const id = `page-${app.id}-${item.path}`;
                  return (
                    <li key={item.path} className="flex items-center gap-2">
                      <Checkbox id={id} checked={!pages.has(item.path)} disabled={!owner || !appOn} onCheckedChange={(on) => setPages((s) => flip(s, item.path, on === true))} />
                      <label htmlFor={id} className="text-sm">
                        {item.label}
                      </label>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
      {owner && (
        <div className="flex justify-end gap-2">
          <Button
            variant="outline"
            disabled={!dirty || busy}
            onClick={() => {
              setApps(new Set(S.config.hiddenApps ?? []));
              setPages(new Set(S.config.hiddenPages ?? []));
            }}
          >
            Cancel
          </Button>
          <Button disabled={!dirty || busy} onClick={save}>
            Save
          </Button>
        </div>
      )}
    </div>
  );
}
