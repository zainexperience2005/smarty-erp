"use client";

import { useId, useState, type ComponentProps, type ReactNode } from "react";
import { Info } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { useUI } from "../ui/feedback";

/** Label + control + optional hint, stacked (QBO form density: 36 px controls). */
export function FormField({ label, htmlFor, hint, className, children }: { label: ReactNode; htmlFor?: string; hint?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <Label htmlFor={htmlFor} className="text-[13px] font-medium">
        {label}
      </Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

type TextProps = { label: ReactNode; hint?: ReactNode; className?: string } & Omit<ComponentProps<"input">, "className">;
export function TextInput({ label, hint, className, type = "text", ...rest }: TextProps) {
  const id = useId();
  const money = type === "number";
  return (
    <FormField label={label} htmlFor={id} hint={hint} className={className}>
      <Input
        id={id}
        type={money ? "text" : type}
        {...(money ? { inputMode: "decimal" as const, pattern: "\\d+(\\.\\d{1,2})?", title: "Amount with up to two decimals" } : {})}
        className={cn("h-9", money && "text-right tabular-nums", rest.readOnly && "bg-muted/50")}
        {...rest}
      />
    </FormField>
  );
}

export type Option = string | [value: string, label: string];
type SelectProps = { label: ReactNode; hint?: ReactNode; options: Option[]; className?: string } & Omit<ComponentProps<"select">, "className" | "size">;
export function SelectInput({ label, hint, options, className, ...rest }: SelectProps) {
  const id = useId();
  return (
    <FormField label={label} htmlFor={id} hint={hint} className={className}>
      <NativeSelect id={id} className="w-full [&_select]:h-9" {...rest}>
        {options.map((o) => {
          const [value, text] = Array.isArray(o) ? o : [o, o];
          return (
            <NativeSelectOption key={value} value={value}>
              {text}
            </NativeSelectOption>
          );
        })}
      </NativeSelect>
    </FormField>
  );
}

type AreaProps = { label: ReactNode; hint?: ReactNode; className?: string } & Omit<ComponentProps<"textarea">, "className">;
export function TextAreaInput({ label, hint, className, rows = 3, ...rest }: AreaProps) {
  const id = useId();
  return (
    <FormField label={label} htmlFor={id} hint={hint} className={className}>
      <Textarea id={id} rows={rows} {...rest} />
    </FormField>
  );
}

/** Read-only value shown like a field (e.g. a supplier fetched from the source document). */
export function ReadOnlyField({ label, value, placeholder = "—", className }: { label: ReactNode; value?: ReactNode; placeholder?: string; className?: string }) {
  return (
    <FormField label={label} className={className}>
      <div className="flex h-9 items-center rounded-lg border border-dashed bg-muted/40 px-2.5 text-sm">{value || <span className="text-muted-foreground">{placeholder}</span>}</div>
    </FormField>
  );
}

/** Small informational panel (replaces the old .notice). */
export function InfoNote({ children, tone = "info", className }: { children: ReactNode; tone?: "info" | "warn"; className?: string }) {
  return (
    <div
      className={cn(
        "flex gap-2.5 rounded-lg border px-3 py-2.5 text-[13px] leading-relaxed",
        tone === "warn" ? "border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100" : "bg-muted/50 text-foreground",
        className,
      )}
    >
      <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** Cancel + primary button row at the bottom of a dialog. */
export function DialogActions({
  busy,
  submitLabel = "Save",
  busyLabel = "Saving…",
  cancelLabel = "Cancel",
  destructive,
  onSubmit,
  disabled,
}: {
  busy?: boolean;
  submitLabel?: ReactNode;
  busyLabel?: ReactNode;
  cancelLabel?: ReactNode;
  destructive?: boolean;
  /** Without onSubmit the primary button submits the surrounding form. */
  onSubmit?: () => void;
  disabled?: boolean;
}) {
  const { close } = useUI();
  return (
    <div className="-mx-5 -mb-5 mt-5 flex flex-col-reverse gap-2 rounded-b-xl border-t bg-muted/40 px-5 py-3 sm:flex-row sm:justify-end">
      <Button type="button" variant="outline" size="lg" onClick={close}>
        {cancelLabel}
      </Button>
      <Button type={onSubmit ? "button" : "submit"} size="lg" variant={destructive ? "destructive" : "default"} disabled={busy || disabled} onClick={onSubmit}>
        {busy ? busyLabel : submitLabel}
      </Button>
    </div>
  );
}

/** A dialog form read with FormData (like the original form() helper). */
export function DialogForm({
  children,
  onSubmit,
  submitLabel,
  columns = 2,
}: {
  children: ReactNode;
  onSubmit: (values: Record<string, string>) => Promise<unknown> | unknown;
  submitLabel?: ReactNode;
  columns?: 1 | 2;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await onSubmit(Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>);
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className={cn("grid gap-4", columns === 2 && "sm:grid-cols-2")}>{children}</div>
      <DialogActions busy={busy} submitLabel={submitLabel} />
    </form>
  );
}
