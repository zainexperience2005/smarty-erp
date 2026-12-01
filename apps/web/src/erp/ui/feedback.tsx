"use client";

import { useIsFetching, useIsMutating } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Toaster, toast as toastManager } from "@/components/ui/toast";
import { useAction } from "../lib/api";

export type DialogSize = "sm" | "md" | "lg" | "xl";
type DialogState = { key: number; title: ReactNode; body: ReactNode; description?: ReactNode; size: DialogSize } | null;
export type ToastKind = "success" | "error" | "info";

type UI = {
  /** Opens a shadcn dialog (one at a time; a new one replaces the current). */
  dialog: (title: ReactNode, body: ReactNode, opts?: { description?: ReactNode; size?: DialogSize }) => void;
  /** Closes the dialog. */
  close: () => void;
  toast: (message: string, kind?: ToastKind) => void;
};
const UIContext = createContext<UI | null>(null);

export function useUI() {
  const ui = useContext(UIContext);
  if (!ui) throw new Error("useUI must be used inside <UIProvider>");
  return ui;
}

/** Run an action, close the dialog, refresh data and toast the result. Errors are toasted, never thrown. */
export function useMutate() {
  const run = useAction();
  const { close, toast } = useUI();
  return useCallback(
    async <T = Record<string, unknown>,>(body: Record<string, unknown>, opts: { keepOpen?: boolean; success?: string } = {}): Promise<T | undefined> => {
      try {
        const result = await run<T>(body);
        if (result === undefined) return undefined;
        if (!opts.keepOpen) close();
        toast(opts.success ?? "Saved successfully", "success");
        return result;
      } catch (e) {
        toast((e as Error).message, "error");
        return undefined;
      }
    },
    [run, close, toast],
  );
}

const SIZE: Record<DialogSize, string> = {
  sm: "sm:max-w-md",
  md: "sm:max-w-xl",
  lg: "sm:max-w-3xl",
  xl: "sm:max-w-5xl",
};

export function UIProvider({ children }: { children: ReactNode }) {
  const [dlg, setDlg] = useState<DialogState>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const counter = useRef(0);

  const dialog = useCallback((title: ReactNode, body: ReactNode, opts: { description?: ReactNode; size?: DialogSize } = {}) => {
    counter.current += 1;
    setDlg({ key: counter.current, title, body, description: opts.description, size: opts.size ?? "md" });
    setDialogOpen(true);
  }, []);
  const close = useCallback(() => setDialogOpen(false), []);
  const toast = useCallback((text: string, kind?: ToastKind) => {
    const type = kind ?? (/^(saved|.*(posted|approved|sent|removed|restored|copied|created|deleted|cleared|loaded|downloaded))/i.test(text) ? "success" : undefined);
    toastManager.add({ title: text, type, timeout: type === "error" ? 8000 : 5000 });
  }, []);

  const value = useMemo(() => ({ dialog, close, toast }), [dialog, close, toast]);

  return (
    <UIContext.Provider value={value}>
      <Toaster>
        <BusyBar />
        {children}
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen} onOpenChangeComplete={(o) => !o && setDlg(null)}>
          {dlg && (
            <DialogContent key={dlg.key} className={cn("max-h-[calc(100dvh-2rem)] gap-5 overflow-y-auto p-5", SIZE[dlg.size])}>
              <DialogHeader className="pr-8">
                <DialogTitle className="text-lg font-semibold">{dlg.title}</DialogTitle>
                {dlg.description && <DialogDescription>{dlg.description}</DialogDescription>}
              </DialogHeader>
              <div className="min-w-0">{dlg.body}</div>
            </DialogContent>
          )}
        </Dialog>
      </Toaster>
    </UIContext.Provider>
  );
}

/** Thin brand-coloured progress bar while anything loads or saves. */
function BusyBar() {
  const fetching = useIsFetching({ queryKey: ["erp"] });
  const mutating = useIsMutating();
  const active = fetching + mutating > 0;
  return (
    <div
      aria-hidden
      className={cn("pointer-events-none fixed top-0 left-0 z-[70] h-[3px] rounded-r-full bg-primary transition-all duration-500 ease-out", active ? "w-[70%] opacity-100" : "w-0 opacity-0")}
    />
  );
}
