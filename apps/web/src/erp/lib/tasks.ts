export const SETUP_TASKS = [
  { id: "company", title: "Review company details", href: "/app/settings/company" },
  { id: "accounts", title: "Review the chart of accounts", href: "/app/chartofaccounts" },
  { id: "customers", title: "Add your customers", href: "/app/customers" },
  { id: "banking", title: "Import bank transactions", href: "/app/banking" },
] as const;

export type PersonalTask = { id: string; title: string; due: string; completed: boolean };
export type TaskPreferences = { completedSetup: string[]; personalTasks: PersonalTask[] };
