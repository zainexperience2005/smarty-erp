/** Dashboard widgets (Reports › Dashboards, Phase 6.4). Order here is the default order. */
export const WIDGETS = [
  { id: "headline", label: "Headline figures", description: "Cash, net profit, runway and overdue receivables." },
  { id: "income-expenses", label: "Income and expenses", description: "Last 12 months, month by month." },
  { id: "cash-trend", label: "Cash balance", description: "Bank balance at each month end." },
  { id: "top-customers", label: "Top customers", description: "Income per customer in the period." },
  { id: "top-expenses", label: "Top expenses", description: "Largest expense accounts in the period." },
  { id: "ageing", label: "Receivables and payables", description: "What is owed to you and by you, by age." },
] as const;
export type WidgetId = (typeof WIDGETS)[number]["id"];
export const DEFAULT_WIDGETS: WidgetId[] = WIDGETS.map((w) => w.id);
/** Saved choice → known widgets in the saved order; the default when nothing is saved. */
export function chosenWidgets(saved: string[] | undefined): WidgetId[] {
  const known = (saved ?? []).filter((id): id is WidgetId => WIDGETS.some((w) => w.id === id));
  return saved ? known : DEFAULT_WIDGETS;
}
