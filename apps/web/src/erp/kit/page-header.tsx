"use client";

import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { PrintHeader } from "./print-header";

export type Crumb = { label: string; href?: string };
export type MenuAction = { label: string; onSelect: () => void; disabled?: boolean };

/** Primary action with a ▾ menu of related actions, e.g. "New invoice ▾" (QBO list pages, form footers). */
export function SplitButton({
  label,
  onClick,
  items,
  variant = "default",
  disabled,
  type = "button",
}: {
  label: ReactNode;
  onClick?: () => void;
  items: MenuAction[];
  variant?: "default" | "outline";
  disabled?: boolean;
  type?: "button" | "submit";
}) {
  return (
    <ButtonGroup>
      <Button variant={variant} onClick={onClick} disabled={disabled} type={type}>
        {label}
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant={variant} size="icon" aria-label="More options" disabled={disabled} />}>
          <ChevronDown aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-44">
          {items.map((it) => (
            <DropdownMenuItem key={it.label} onClick={it.onSelect} disabled={it.disabled}>
              {it.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </ButtonGroup>
  );
}

/** QBO list page header: breadcrumb, large title, secondary actions and a primary (split) button. */
export function PageHeader({
  crumbs = [],
  title,
  description,
  actions,
  primary,
  print = true,
}: {
  crumbs?: Crumb[];
  title: ReactNode;
  description?: ReactNode;
  /** Secondary actions (outline buttons) shown before the primary button. */
  actions?: ReactNode;
  /** The main action, usually a SplitButton "New … ▾". */
  primary?: ReactNode;
  /** Print the PrintHeader. Off for pages whose content carries its own heading (reports). */
  print?: boolean;
}) {
  return (
    <>
      {print && <PrintHeader title={title} />}
      <div className="flex flex-col gap-3" data-print="hide">
        {crumbs.length > 0 && (
          <Breadcrumb>
            <BreadcrumbList>
              {crumbs.map((c, i) => (
                <Fragment key={c.label}>
                  {i > 0 && <BreadcrumbSeparator />}
                  <BreadcrumbItem>
                    {c.href && i < crumbs.length - 1 ? <BreadcrumbLink render={<Link href={c.href} />}>{c.label}</BreadcrumbLink> : <BreadcrumbPage>{c.label}</BreadcrumbPage>}
                  </BreadcrumbItem>
                </Fragment>
              ))}
            </BreadcrumbList>
          </Breadcrumb>
        )}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl leading-tight font-semibold tracking-tight text-foreground sm:text-[28px]">{title}</h1>
            {description && <p className="mt-1 text-muted-foreground">{description}</p>}
          </div>
          {(actions || primary) && (
            <div className="flex flex-wrap items-center gap-2">
              {actions}
              {primary}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
