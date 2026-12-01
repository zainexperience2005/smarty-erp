import type { InvoiceStyle } from "./invoice-style";
import type { CompanyProfile } from "./company-profile";
import type { BankRule } from "./bank-rules";
import type { Reconciliation } from "./reconcile";
import type { RecurringTemplate } from "./recurring";
import type { Attachment } from "./attachments";
import type { Lead, Opportunity } from "./customer-hub";
import type { Appointment } from "./appointments";
import type { CustomReport } from "./custom-reports";
import type { PlanItem } from "./cash-forecast";
import type { Agreement } from "./customer-agreements";
import type { PaymentTerm } from "./document-details";
import type { DocumentLine } from "./document-lines";

export type Currency = "PKR" | "USD" | "AED";
export type Status = "Draft" | "Submitted" | "Approved" | "Posted" | "Reversed" | "Cancelled" | "Deleted";

export type JournalLine = { account: string; debit?: string; credit?: string; memo?: string };
export type DocData = {
  bankStatement?: string | null;
  demoKey?: string | null;
  preinvoice?: boolean;
  purchaseMinimal?: boolean;
  workflow?: boolean;
  fulfilment?: string;
  description?: string;
  account?: string | null;
  bank?: string;
  rate?: string;
  due?: string;
  terms?: PaymentTerm;
  memo?: string;
  customerMessage?: string;
  game?: string;
  department?: string;
  related?: string;
  delayedSource?: string;
  reference?: string;
  reason?: string;
  evidence?: string;
  quantity?: string;
  lines?: JournalLine[];
};
export type Doc = {
  id: string;
  number: string;
  type: string;
  date: string;
  status: Status;
  party: string | null;
  currency: Currency;
  amount: number;
  base: number;
  data: DocData;
  document_lines?: DocumentLine[];
  creator: string;
  invoice_key: string | null;
  version: number;
  created: string;
};
export type Account = { credit_card?: boolean; id: string; name: string; type: string; currency: Currency | null; active: boolean };
export type ItemType = "service" | "non-stock" | "stock";
export type Item = {
  id: string;
  name: string;
  sku: string | null;
  type: ItemType;
  sales_price: number;
  purchase_cost: number;
  income_account: string | null;
  expense_account: string | null;
  active: boolean;
};
export type Party = { id: string; name: string; type: "Customer" | "Supplier"; email: string | null; address: string; active: boolean };
export type LedgerLine = { id: string; document: string; date: string; account: string; debit: number; credit: number; game: string | null; department: string | null };
export type Allocation = { id: string; source: string; target: string; amount: number };
export type Budget = { id: string; month: string; account: string; game: string | null; amount: number };
export type Statement = { id: string; bank: string; date: string; value_date?: string | null; reference: string; amount: number; balance?: number | null; description: string };
export type Match = { statement: string; ledger: string };
export type BankCategory = { statement: string; document: string };
export type Period = { month: string; closed: boolean };
export type AuditEntry = { id: string; actor: string; action: string; record: string | null; detail: string | null; created: string };
export type Company = {
  invoiceStyle?: InvoiceStyle;
  /** Address, phone, email and tax numbers printed on documents. */
  profile?: CompanyProfile;
  owner: string;
  basis: "Accrual" | "Cash";
  name: string;
  currency: string;
  override: boolean;
  testMode: boolean;
  /** Approval workflow on; off (default) = transactions are approved/posted when saved. */
  approvals?: boolean;
  owners?: string[];
  rates?: { currency: string; date: string; rate: string }[];
  demoActive?: boolean;
  demoArchive?: string;
  purchaseJVArchive?: string;
  /** Settings › Apps: app ids and sidebar page paths the company does not use. */
  hiddenApps?: string[];
  hiddenPages?: string[];
};
export type Core = {
  currentUser: { id: string; name: string; email: string; isOwner: boolean; role?: "ceo" | "accountant" | "admin" | "member" };
  config: Company;
  accounts: Account[];
  parties: Party[];
};

export type Project = { name: string };

export type Employee = { id: string; name: string; email: string | null };
export type TimeActivity = { id: string; employee: string; date: string; minutes: number; description: string };

export type MileageTrip = { id: string; date: string; origin: string; destination: string; metres: number; purpose: string; category: "business" | "personal"; creator: string };
export type StockAdjustment = { id: string; item: string; date: string; quantity: string; reason: string; creator: string; unit_cost?: number | null };

export type ResourceMap = {
  stockAdjustments: StockAdjustment[];
  mileage: MileageTrip[];
  employees: Employee[];
  timeActivities: TimeActivity[];
  projects: Project[];
  core: Core;
  items: Item[];
  documents: Doc[];
  deletedDocuments: Doc[];
  ledger: LedgerLine[];
  allocations: Allocation[];
  budgets: Budget[];
  statements: Statement[];
  matches: Match[];
  bankCategories: BankCategory[];
  bankRules: BankRule[];
  reconciliations: Reconciliation[];
  recurring: RecurringTemplate[];
  attachments: Attachment[];
  leads: Lead[];
  opportunities: Opportunity[];
  customerAgreements: Agreement[];
  appointments: Appointment[];
  customReports: CustomReport[];
  cashPlan: PlanItem[];
  periods: Period[];
  audit: AuditEntry[];
};
export type Resource = keyof ResourceMap;

/** The merged dataset a screen works with (mirrors the original global `S`). */
export type ErpData = Core & Omit<ResourceMap, "core">;
