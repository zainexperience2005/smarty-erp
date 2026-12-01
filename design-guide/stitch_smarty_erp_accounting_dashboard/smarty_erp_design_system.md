---
name: "Smarty ERP — Design System"
description: "Clean, high-trust light-mode SaaS design system for Smarty ERP, a multi-company accounting platform for Pakistani businesses."
---

## Overview

Smarty ERP is a modern multi-company accounting and financial operations platform built for Pakistani businesses, finance teams, and CEOs managing multiple entities in PKR. The interface balances executive clarity with dense financial precision: generous whitespace, crisp 12px rounded cards, subtle indigo-to-teal brand accents, and tabular numeric alignment.

The visual style is **Corporate / Modern SaaS** in a crisp light theme—designed to feel trustworthy, calm, and effortless to scan during long accounting workflows.

## Colors

The palette pairs **Indigo (`#4F46E5`)** as the primary action and brand anchor with **Teal (`#0D9488`)** as the secondary growth and reconciliation accent. Neutral surfaces lean cool-slate so financial figures, status pills, and charts stand out without visual noise.

- **Brand Indigo (`#4F46E5`):** Primary actions, active navigation states, and the "S" brand mark gradient start.
- **Brand Teal (`#0D9488`):** Positive cashflow highlights, secondary accents, and the "S" brand mark gradient end.
- **Status Tokens:** Semantic green (paid/reconciled), amber (open/pending), and red (overdue/attention) are reserved strictly for financial status and alerts—never used decoratively.

```yaml
colors:
  brand-indigo: "#4F46E5"
  brand-teal: "#0D9488"
  success: "#0F766E"
  on-success: "#FFFFFF"
  success-container: "#CCFBF1"
  on-success-container: "#115E59"
  warning: "#B45309"
  on-warning: "#FFFFFF"
  warning-container: "#FEF3C7"
  on-warning-container: "#92400E"
  light:
    primary: "#4F46E5"
    on-primary: "#FFFFFF"
    primary-container: "#EEF2FF"
    on-primary-container: "#312E81"
    secondary: "#0D9488"
    on-secondary: "#1D1D1D"
    secondary-container: "#CCFBF1"
    on-secondary-container: "#115E59"
    tertiary: "#7E3000"
    on-tertiary: "#FFFFFF"
    tertiary-container: "#FFDBCC"
    on-tertiary-container: "#571F00"
    error: "#BA1A1A"
    on-error: "#FFFFFF"
    error-container: "#FFDAD6"
    on-error-container: "#93000A"
    background: "#F8FAFC"
    on-background: "#0F172A"
    surface: "#F8FAFC"
    surface-dim: "#E2E8F0"
    surface-bright: "#FFFFFF"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#F1F5F9"
    surface-container: "#E2E8F0"
    surface-container-high: "#CBD5E1"
    surface-container-highest: "#94A3B8"
    on-surface: "#0F172A"
    surface-variant: "#E2E8F0"
    on-surface-variant: "#475569"
    outline: "#64748B"
    outline-variant: "#CBD5E1"
    inverse-surface: "#1E293B"
    inverse-on-surface: "#F8FAFC"
    inverse-primary: "#C7D2FE"
    shadow: "#0F172A"
    scrim: "#0F172A"
  dark:
    primary: "#C7D2FE"
    on-primary: "#1E1B4B"
    primary-container: "#4F46E5"
    on-primary-container: "#EEF2FF"
    secondary: "#5EEAD4"
    on-secondary: "#042F2E"
    secondary-container: "#0F766E"
    on-secondary-container: "#CCFBF1"
    tertiary: "#FFB695"
    on-tertiary: "#571F00"
    tertiary-container: "#A44100"
    on-tertiary-container: "#FFD2BE"
    error: "#FFB4AB"
    on-error: "#690005"
    error-container: "#93000A"
    on-error-container: "#FFDAD6"
    background: "#0F172A"
    on-background: "#F8FAFC"
    surface: "#0F172A"
    surface-dim: "#0F172A"
    surface-bright: "#1E293B"
    surface-container-lowest: "#020617"
    surface-container-low: "#1E293B"
    surface-container: "#334155"
    surface-container-high: "#475569"
    surface-container-highest: "#64748B"
    on-surface: "#F8FAFC"
    surface-variant: "#334155"
    on-surface-variant: "#CBD5E1"
    outline: "#94A3B8"
    outline-variant: "#334155"
    inverse-surface: "#F8FAFC"
    inverse-on-surface: "#0F172A"
    inverse-primary: "#4F46E5"
    shadow: "#020617"
    scrim: "#020617"
```

## Typography

**Inter** is used across all UI headings, navigation, labels, and body copy for crisp legibility at dense financial table sizes and executive KPIs. **JetBrains Mono** is used for invoice numbers, NTN/STRN tax identifiers, and reference codes. All PKR currency amounts and percentages use `tabular-nums` so columns align vertically.

```yaml
typography:
  display-lg:
    fontFamily: "Inter"
    fontSize: 36px
    fontWeight: 700
    lineHeight: 44px
    letterSpacing: -0.75px
  display-lg-mobile:
    fontFamily: "Inter"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 34px
    letterSpacing: -0.5px
  headline-lg:
    fontFamily: "Inter"
    fontSize: 24px
    fontWeight: 600
    lineHeight: 32px
    letterSpacing: -0.4px
  headline-md:
    fontFamily: "Inter"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: -0.25px
  title-lg:
    fontFamily: "Inter"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 26px
    letterSpacing: -0.15px
  title-md:
    fontFamily: "Inter"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Inter"
    fontSize: 15px
    fontWeight: 400
    lineHeight: 22px
    letterSpacing: 0px
  body-md:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Inter"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0px
  label-md:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.1px
  label-sm:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: 0.25px
  mono-md:
    fontFamily: "JetBrains Mono"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0px
```

## Layout & Spacing

The desktop application uses a persistent three-zone shell:
1. **Slim Left Icon Rail (`64px`)** for quick module switching and the Smarty ERP logo mark.
2. **Collapsible App Sidebar (`232px`)** listing the core accounting modules: Home, Accounting, Expenses & Bills, Sales, Customer Hub, Inventory, Reports, Team, Projects, and AI Agent.
3. **Sticky Top Bar (`64px`)** with the multi-company switcher (company avatar, name, role badge), global search (`Cmd+K`), notifications, settings, and user avatar.

Main content sits on a fluid 12-column grid with `24px` page padding and `20px–24px` card gutters. Standalone views (like the Sign-in page) omit the app shell and use a balanced split layout.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 32px
  page-margin: 24px
```

## Elevation & Depth

Hierarchy relies on **tonal surface layering** paired with **soft ambient shadows** and **subtle 1px hairline borders (`outline-variant`)**. Primary cards sit on `surface-container-lowest` (`#FFFFFF`) over the `surface` (`#F8FAFC`) canvas, using soft diffused shadows (`0 1px 3px rgba(15,23,42,0.06), 0 4px 12px rgba(15,23,42,0.04)`) and crisp `1px` borders. Sticky headers and footers use a subtle bottom or top border rather than heavy drop shadows.

## Shapes

Cards, containers, and modals use a **12px (`md`)** corner radius for a friendly yet structured SaaS feel. Buttons, inputs, and table rows use **8px (`DEFAULT`)** corners, while status pills, badges, and avatars use **full (`9999px`)** pill radii.

```yaml
rounded:
  sm: 4px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  xl: 24px
  full: 9999px
```

## Motion & Micro-interaction

Interactions feel crisp and immediate. Button hovers, sidebar item highlights, and table row selections transition in `120ms`. Dropdowns, company switcher menus, and drawers enter with a smooth `200ms` decelerating curve. Nothing loops or animates purely for decoration.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 200ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Tone of voice:** Clear, reassuring, and financially precise. Direct labels over cleverness ("Record payment" instead of "Done!").
- **Capitalisation:** Sentence case for all headings, navigation items, table headers, and buttons ("New invoice", "All companies").
- **Currency & Numbers:** All monetary amounts use **PKR** (e.g., `PKR 4,820,500` or `Rs 4.82M` in compact charts) with comma separators in international thousands/millions or Pakistani formatting consistently, always paired with `tabular-nums`. Dates use `DD MMM YYYY` (e.g., `01 Dec 2026`).
- **Domain Realism:** Use authentic Pakistani business names, cities (Karachi, Lahore, Islamabad), banks (Meezan Bank, HBL, Bank Alfalah), and tax terms (NTN, STRN, FBR GST 18%).

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Table** → `@components/table.html` — `table-standard`, `table-interactive`, `table-selectable`
