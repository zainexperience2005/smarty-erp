"use client";

import type { ComponentType } from "react";
import { InventoryScreen } from "../screens/inventory";
import { ProductsScreen } from "../screens/products";
import { RulesScreen } from "../screens/bank-rules";
import { RecurringScreen } from "../screens/recurring";
import { AttachmentsScreen } from "../screens/attachments";
import { ReconcileDetailScreen, ReconcileScreen } from "../screens/reconcile";
import { ReclassifyScreen } from "../screens/reclassify";
import { HomeScreen } from "../screens/home";
import { CompaniesScreen } from "../screens/companies";
import { ConnectorScreen } from "../screens/connector";
import { ContactDetailScreen, ContactsScreen } from "../screens/contacts";
import { CustomerHubOverview, LeadsScreen, OpportunitiesScreen } from "../screens/customer-hub";
import { AppointmentsScreen } from "../screens/appointments";
import { ContractsScreen, NewProposalScreen, ProposalsScreen } from "../screens/customer-agreements";
import { LIST_SCREENS } from "../screens/doc-lists";
import { SalesOverviewScreen } from "../screens/sales-overview";
import { ReportScreen, ReportsCatalogScreen } from "../screens/reports";
import { CustomReportsScreen } from "../screens/custom-reports";
import { ManagementReportsScreen } from "../screens/management-reports";
import { KpisScreen } from "../screens/kpis";
import { DashboardsScreen } from "../screens/dashboards";
import { CashFlowScreen } from "../screens/cash-flow";
import { MileageScreen } from "../screens/mileage";
import { EmployeesScreen, TimeActivitiesScreen } from "../screens/team";
import { ProjectsScreen } from "../screens/projects";
import { AgentScreen } from "../screens/agent";
import { AgentIncidentsScreen, AgentRunsScreen, AgentSettingsScreen } from "../screens/agent-admin";
import { BudgetsScreen } from "../screens/budgets";
import { SettingsScreen } from "../screens/settings";
import { UsersScreen } from "../screens/users";
import { AccountHistoryScreen, BankingScreen, ChartOfAccountsScreen, JournalScreen } from "../screens/accounting";

/** Props every rebuilt screen receives: the :params of its route pattern. */
export type ScreenProps = { params: Record<string, string> };

/**
 * Rebuilt screens by route path (routes.ts). A route without an entry here still renders its old
 * screen through LegacyScreen.
 */
export const SCREENS: Record<string, ComponentType<ScreenProps>> = {
  homepage: HomeScreen,
  banking: BankingScreen,
  rules: RulesScreen,
  recurring: RecurringScreen,
  attachments: AttachmentsScreen,
  reconcile: ReconcileScreen,
  reclassify: ReclassifyScreen,
  "reconcile/:id": ReconcileDetailScreen,
  chartofaccounts: ChartOfAccountsScreen,
  "chartofaccounts/:id": AccountHistoryScreen,
  journal: JournalScreen,
  expenses: LIST_SCREENS.expenses,
  bills: LIST_SCREENS.bills,
  billpayments: LIST_SCREENS.billpayments,
  quotations: LIST_SCREENS.quotations,
  purchases: LIST_SCREENS.purchases,
  productsandservices: ProductsScreen,
  inventory: InventoryScreen,
  salesoverview: SalesOverviewScreen,
  companies: CompaniesScreen,
  reports: ReportsCatalogScreen,
  "reports/:slug": ReportScreen,
  customreports: CustomReportsScreen,
  managementreports: ManagementReportsScreen,
  kpis: KpisScreen,
  dashboards: DashboardsScreen,
  cashflow: CashFlowScreen,
  agent: AgentScreen,
  "agent/runs": AgentRunsScreen,
  "agent/incidents": AgentIncidentsScreen,
  projects: ProjectsScreen,
  employees: EmployeesScreen,
  mileage: MileageScreen,
  time: TimeActivitiesScreen,
  "agent/settings": AgentSettingsScreen,
  budgets: BudgetsScreen,
  settings: () => <SettingsScreen tab="company" />,
  "settings/company": () => <SettingsScreen tab="company" />,
  "settings/accounting": () => <SettingsScreen tab="accounting" />,
  "settings/currencies": () => <SettingsScreen tab="currencies" />,
  "settings/apps": () => <SettingsScreen tab="apps" />,
  users: () => <UsersScreen section="people" />,
  "users/add": () => <UsersScreen section="add" />,
  "users/roles": () => <UsersScreen section="roles" />,
  "users/requests": () => <UsersScreen section="requests" />,
  "users/activity": () => <UsersScreen section="activity" />,
  // Old link: Manage users moved out of Settings into the Users app.
  "settings/users": () => <UsersScreen section="people" />,
  "settings/connector": () => <ConnectorScreen tab="access" />,
  "settings/connector-log": () => <ConnectorScreen tab="log" />,
  "settings/tools": () => <SettingsScreen tab="tools" />,
  "settings/audit-log": () => <SettingsScreen tab="audit-log" />,
  sales: LIST_SCREENS.sales,
  invoices: LIST_SCREENS.invoices,
  salesorders: LIST_SCREENS.salesorders,
  deliveries: LIST_SCREENS.deliveries,
  receipts: LIST_SCREENS.receipts,
  creditnotes: LIST_SCREENS.creditnotes,
  customers: () => <ContactsScreen kind="Customer" />,
  "customer-hub": CustomerHubOverview,
  leads: LeadsScreen,
  opportunities: OpportunitiesScreen,
  proposals: ProposalsScreen,
  "proposals/new": NewProposalScreen,
  contracts: ContractsScreen,
  appointments: AppointmentsScreen,
  "customers/:id": (p) => <ContactDetailScreen kind="Customer" {...p} />,
  estimates: LIST_SCREENS.estimates,
  purchaseorders: LIST_SCREENS.purchaseorders,
  itemreceipts: LIST_SCREENS.itemreceipts,
  suppliers: () => <ContactsScreen kind="Supplier" />,
  "suppliers/:id": (p) => <ContactDetailScreen kind="Supplier" {...p} />,
};
