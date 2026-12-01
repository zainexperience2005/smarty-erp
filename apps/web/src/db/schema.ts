/**
 * Smarty ERP — Postgres schema (Neon).
 * Money is stored as integer minor units (paisa/cents) in bigint columns.
 * Exchange rates are stored as strings with up to 6 decimals (exact, no floats).
 * Business-rule triggers live in drizzle/0001_erp_controls.sql.
 */
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  primaryKey,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

const money = (name: string) => bigint(name, { mode: "number" });

export const settings = pgTable("settings", {
  id: text("id").primaryKey(),
  data: jsonb("data").notNull(),
});

export const accounts = pgTable("accounts", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  type: text("type").notNull(),
  currency: text("currency"),
  creditCard: boolean("credit_card").notNull().default(false),
  active: boolean("active").notNull().default(true),
});

export const items = pgTable(
  "items",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    sku: text("sku"),
    type: text("type").notNull(),
    salesPrice: money("sales_price").notNull().default(0),
    purchaseCost: money("purchase_cost").notNull().default(0),
    incomeAccount: text("income_account").references(() => accounts.id),
    expenseAccount: text("expense_account").references(() => accounts.id),
    active: boolean("active").notNull().default(true),
  },
  (t) => [
    check("items_type_valid", sql`${t.type} IN ('service', 'non-stock', 'stock')`),
    check("items_sales_price_nonnegative", sql`${t.salesPrice} >= 0`),
    check("items_purchase_cost_nonnegative", sql`${t.purchaseCost} >= 0`),
    index("items_income_account_idx").on(t.incomeAccount),
    index("items_expense_account_idx").on(t.expenseAccount),
  ],
);

export const parties = pgTable("parties", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  type: text("type").notNull(),
  email: text("email"),
  /** Postal address printed on documents (Phase 11.5). */
  address: text("address").notNull().default(""),
  active: boolean("active").notNull().default(true),
});

export const leads = pgTable("leads", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().default(""),
  notes: text("notes").notNull().default(""),
  status: text("status").notNull(),
  customer: text("customer").references(() => parties.id),
}, (t) => [check("lead_status", sql`${t.status} IN ('New','Contacted','Qualified','Lost')`)]);

export const opportunities = pgTable("opportunities", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  lead: text("lead").references(() => leads.id),
  customer: text("customer").references(() => parties.id),
  stage: text("stage").notNull(),
  amount: money("amount").notNull().default(0),
  closeDate: text("close_date"),
  notes: text("notes").notNull().default(""),
}, (t) => [
  check("opportunity_contact", sql`(${t.lead} IS NULL) <> (${t.customer} IS NULL)`),
  check("opportunity_stage", sql`${t.stage} IN ('Discovery','Qualified','Proposal','Negotiation','Won','Lost')`),
  check("opportunity_amount", sql`${t.amount} >= 0`),
  index("opportunities_lead_idx").on(t.lead),
  index("opportunities_customer_idx").on(t.customer),
]);

export const customerAgreements = pgTable("customer_agreements", {
  id: text("id").primaryKey(),
  kind: text("kind").notNull(),
  customer: text("customer").notNull().references(() => parties.id),
  proposal: text("proposal").unique().references((): AnyPgColumn => customerAgreements.id),
  title: text("title").notNull(),
  scope: text("scope").notNull(),
  amount: money("amount").notNull(),
  status: text("status").notNull().default("Draft"),
  startDate: text("start_date"),
  endDate: text("end_date"),
  created: timestamp("created", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
}, (t) => [
  check("customer_agreement_status", sql`(${t.kind} = 'Proposal' AND ${t.status} IN ('Draft','Sent','Accepted','Declined')) OR
    (${t.kind} = 'Contract' AND ${t.status} IN ('Draft','Active','Completed','Cancelled'))`),
  check("customer_agreement_proposal_fields", sql`${t.kind} <> 'Proposal' OR (${t.proposal} IS NULL AND ${t.startDate} IS NULL)`),
  check("customer_agreement_amount", sql`${t.amount} >= 0`),
  check("customer_agreement_date_order", sql`${t.startDate} IS NULL OR ${t.endDate} IS NULL OR ${t.startDate} <= ${t.endDate}`),
  index("customer_agreements_customer_idx").on(t.customer),
]);

export const appointments = pgTable("appointments", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  customer: text("customer").references(() => parties.id),
  lead: text("lead").references(() => leads.id),
  date: text("date").notNull(),
  startTime: text("start_time").notNull(),
  endTime: text("end_time").notNull(),
  location: text("location").notNull().default(""),
  notes: text("notes").notNull().default(""),
  status: text("status").notNull().default("Scheduled"),
}, (t) => [
  check("appointment_contact", sql`(${t.customer} IS NULL) <> (${t.lead} IS NULL)`),
  check("appointment_time_order", sql`${t.startTime} < ${t.endTime}`),
  check("appointment_status", sql`${t.status} IN ('Scheduled','Completed','Cancelled')`),
  index("appointments_date_idx").on(t.date, t.startTime),
  index("appointments_lead_idx").on(t.lead),
  index("appointments_customer_idx").on(t.customer),
]);

export const documents = pgTable(
  "documents",
  {
    id: text("id").primaryKey(),
    number: text("number").notNull().unique(),
    type: text("type").notNull(),
    date: text("date").notNull(),
    status: text("status").notNull(),
    party: text("party").references(() => parties.id),
    currency: text("currency").notNull(),
    amount: money("amount").notNull(),
    base: money("base").notNull(),
    data: jsonb("data").notNull(),
    creator: text("creator").notNull(),
    invoiceKey: text("invoice_key").unique(),
    version: bigint("version", { mode: "number" }).notNull().default(1),
    created: timestamp("created", { withTimezone: true, mode: "string" }).notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    check("documents_amount_nonnegative", sql`${t.amount} >= 0`),
    check("documents_base_nonnegative", sql`${t.base} >= 0`),
    index("documents_status_idx").on(t.status),
    index("documents_type_idx").on(t.type),
    index("documents_related_idx").using("btree", sql`(${t.data} ->> 'related')`),
    index("documents_fulfilment_idx").using("btree", sql`(${t.data} ->> 'fulfilment')`),
  ],
);

export const documentCounters = pgTable(
  "document_counters",
  {
    type: text("type").primaryKey(),
    lastNumber: bigint("last_number", { mode: "bigint" }).notNull(),
  },
  (t) => [check("document_counters_positive", sql`${t.lastNumber} > 0`)],
);

export const documentLines = pgTable(
  "document_lines",
  {
    document: text("document").notNull().references(() => documents.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    item: text("item").references(() => items.id),
    description: text("description").notNull(),
    quantity: text("quantity").notNull(),
    rate: money("rate").notNull(),
    amount: money("amount").notNull(),
    account: text("account").notNull().references(() => accounts.id),
    game: text("game").notNull().default(""),
  },
  (t) => [
    primaryKey({ columns: [t.document, t.position] }),
    check("document_lines_values_valid", sql`${t.position} > 0 AND ${t.rate} >= 0 AND ${t.amount} >= 0`),
    index("document_lines_account_idx").on(t.account),
  ],
);

export const ledger = pgTable(
  "ledger",
  {
    id: text("id").primaryKey(),
    document: text("document").notNull().references(() => documents.id),
    date: text("date").notNull(),
    account: text("account").notNull().references(() => accounts.id),
    debit: money("debit").notNull().default(0),
    credit: money("credit").notNull().default(0),
    game: text("game"),
    department: text("department"),
  },
  (t) => [
    check("ledger_debit_nonnegative", sql`${t.debit} >= 0`),
    check("ledger_credit_nonnegative", sql`${t.credit} >= 0`),
    index("ledger_document_idx").on(t.document),
    index("ledger_account_date_idx").on(t.account, t.date),
  ],
);

export const allocations = pgTable(
  "allocations",
  {
    id: text("id").primaryKey(),
    source: text("source").notNull().references(() => documents.id),
    target: text("target").notNull().references(() => documents.id),
    amount: money("amount").notNull(),
  },
  (t) => [check("allocations_amount_positive", sql`${t.amount} > 0`), index("allocations_target_idx").on(t.target)],
);

export const budgets = pgTable("budgets", {
  id: text("id").primaryKey(),
  month: text("month").notNull(),
  account: text("account").notNull(),
  game: text("game"),
  amount: money("amount").notNull(),
}, (t) => [check("budgets_amount_nonnegative", sql`${t.amount} >= 0`)]);

export const statements = pgTable(
  "statements",
  {
    id: text("id").primaryKey(),
    bank: text("bank").notNull(),
    date: text("date").notNull(),
    value_date: text("value_date"),
    reference: text("reference").notNull(),
    amount: money("amount").notNull(),
    balance: money("balance"),
    description: text("description").notNull().default(""),
  },
  (t) => [unique("statements_unique_row").on(t.bank, t.date, t.reference, t.amount)],
);

export const matches = pgTable("matches", {
  statement: text("statement").primaryKey().references(() => statements.id),
  ledger: text("ledger").notNull().unique().references(() => ledger.id),
});

export const periods = pgTable("periods", {
  month: text("month").primaryKey(),
  closed: boolean("closed").notNull().default(false),
});

export const audit = pgTable(
  "audit",
  {
    id: text("id").primaryKey(),
    actor: text("actor").notNull(),
    action: text("action").notNull(),
    record: text("record"),
    detail: text("detail"),
    created: timestamp("created", { withTimezone: true, mode: "string" }).notNull().default(sql`clock_timestamp()`),
  },
  (t) => [index("audit_record_idx").on(t.record), index("audit_created_idx").on(t.created)],
);

export const bankCategories = pgTable("bank_categories", {
  statement: text("statement").primaryKey().references(() => statements.id),
  document: text("document").notNull().unique().references(() => documents.id),
});

/**
 * Bank rules (Accounting › Rules): the first active rule (by priority) whose conditions match an
 * imported bank row suggests its category; with `auto` on, the row is categorised on import.
 */
export const bankRules = pgTable(
  "bank_rules",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    priority: integer("priority").notNull().default(100),
    /** null = every PKR bank account. */
    bank: text("bank").references(() => accounts.id),
    direction: text("direction").notNull().default("any"),
    field: text("field").notNull().default("description"),
    operator: text("operator").notNull().default("contains"),
    value: text("value").notNull(),
    /** Absolute amount bounds in minor units (optional). */
    minAmount: money("min_amount"),
    maxAmount: money("max_amount"),
    account: text("account").notNull().references(() => accounts.id),
    memo: text("memo").notNull().default(""),
    auto: boolean("auto").notNull().default(false),
    active: boolean("active").notNull().default(true),
    created: timestamp("created", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (t) => [
    check("bank_rules_direction_valid", sql`${t.direction} IN ('any', 'in', 'out')`),
    check("bank_rules_field_valid", sql`${t.field} IN ('description', 'reference', 'either')`),
    check("bank_rules_operator_valid", sql`${t.operator} IN ('contains', 'equals', 'starts')`),
    check("bank_rules_amounts_valid", sql`(${t.minAmount} IS NULL OR ${t.minAmount} >= 0) AND (${t.maxAmount} IS NULL OR ${t.maxAmount} >= 0) AND (${t.minAmount} IS NULL OR ${t.maxAmount} IS NULL OR ${t.minAmount} <= ${t.maxAmount})`),
    index("bank_rules_account_idx").on(t.account),
  ],
);

/**
 * Email invitations to join the ERP. The link token and the 6-digit code are stored only as
 * hashes; an invite becomes a user account once the code is verified.
 */
export const invitations = pgTable(
  "invitations",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull(),
    role: text("role").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    codeHash: text("code_hash").notNull(),
    attempts: bigint("attempts", { mode: "number" }).notNull().default(0),
    status: text("status").notNull().default("pending"),
    invitedBy: text("invited_by").notNull(),
    created: timestamp("created", { withTimezone: true, mode: "string" }).notNull().default(sql`now()`),
    expires: timestamp("expires", { withTimezone: true, mode: "string" }).notNull(),
    accepted: timestamp("accepted", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    index("invitations_email_idx").on(t.email),
    check("invitations_role_check", sql`${t.role} IN ('owner','member')`),
    check("invitations_status_check", sql`${t.status} IN ('pending','accepted','cancelled','locked')`),
  ],
);

/** One row per sign-in: how (Google on the web / desktop app), from which device and where. */
export const loginEvents = pgTable(
  "login_events",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    method: text("method").notNull(),
    device: text("device").notNull(),
    userAgent: text("user_agent"),
    ip: text("ip"),
    city: text("city"),
    region: text("region"),
    country: text("country"),
    created: timestamp("created", { withTimezone: true, mode: "string" }).notNull().default(sql`now()`),
  },
  (t) => [index("login_events_user_idx").on(t.userId, t.created)],
);

/** In-app notifications (bell icon on the web, native notifications in the Mac app). */
export const notifications = pgTable(
  "notifications",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    link: text("link"),
    created: timestamp("created", { withTimezone: true, mode: "string" }).notNull().default(sql`now()`),
    readAt: timestamp("read_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [index("notifications_user_idx").on(t.userId, t.created)],
);

/**
 * Bank / credit card reconciliations (Accounting › Reconcile). Balances are in the account's natural
 * sign (bank: debit − credit; credit card: credit − debit), PKR minor units. Only one reconciliation per
 * account can be In progress; ledger lines ticked as cleared are in reconciliation_lines.
 */
export const reconciliations = pgTable(
  "reconciliations",
  {
    id: text("id").primaryKey(),
    account: text("account").notNull().references(() => accounts.id),
    statementDate: text("statement_date").notNull(),
    beginning: money("beginning").notNull(),
    ending: money("ending").notNull(),
    status: text("status").notNull().default("In progress"),
    creator: text("creator").notNull(),
    created: timestamp("created", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    finisher: text("finisher"),
    finished: timestamp("finished", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    check("reconciliations_status_valid", sql`${t.status} IN ('In progress', 'Reconciled')`),
    index("reconciliations_account_idx").on(t.account, t.statementDate),
    uniqueIndex("reconciliations_one_open_per_account").on(t.account).where(sql`${t.status} = 'In progress'`),
  ],
);

export const reconciliationLines = pgTable(
  "reconciliation_lines",
  {
    reconciliation: text("reconciliation").notNull().references(() => reconciliations.id, { onDelete: "cascade" }),
    ledger: text("ledger").notNull().references(() => ledger.id),
  },
  (t) => [primaryKey({ columns: [t.reconciliation, t.ledger] }), index("reconciliation_lines_ledger_idx").on(t.ledger)],
);

/**
 * Recurring transaction templates (Accounting › Recurring transactions). `template` holds the
 * create-body of the transaction; `next_date` is the next due date (null when unscheduled).
 */
export const recurringTemplates = pgTable(
  "recurring_templates",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    type: text("type").notNull(),
    mode: text("mode").notNull(),
    interval: text("interval").notNull().default("monthly"),
    every: integer("every").notNull().default(1),
    startDate: text("start_date"),
    nextDate: text("next_date"),
    endDate: text("end_date"),
    active: boolean("active").notNull().default(true),
    template: jsonb("template").notNull(),
    creator: text("creator").notNull(),
    created: timestamp("created", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    lastDate: text("last_date"),
    lastDocument: text("last_document"),
    lastError: text("last_error"),
    runs: integer("runs").notNull().default(0),
  },
  (t) => [
    unique("recurring_templates_name").on(t.name),
    check("recurring_templates_mode_valid", sql`${t.mode} IN ('scheduled', 'reminder', 'unscheduled')`),
    check("recurring_templates_interval_valid", sql`${t.interval} IN ('daily', 'weekly', 'monthly', 'yearly')`),
    check("recurring_templates_every_valid", sql`${t.every} BETWEEN 1 AND 365`),
    check("recurring_templates_dates_valid", sql`(${t.mode} = 'unscheduled') = (${t.nextDate} IS NULL) AND (${t.mode} = 'unscheduled') = (${t.startDate} IS NULL)`),
    index("recurring_templates_due_idx").on(t.nextDate),
  ],
);

/**
 * Receipts and attachments. The file is in Neon Object Storage under `key`; `document` is null for
 * receipts not yet linked to a transaction (Accounting › Receipts & attachments).
 */
export const attachments = pgTable(
  "attachments",
  {
    id: text("id").primaryKey(),
    key: text("key").notNull().unique(),
    name: text("name").notNull(),
    contentType: text("content_type").notNull(),
    size: integer("size").notNull(),
    document: text("document").references(() => documents.id, { onDelete: "set null" }),
    uploader: text("uploader").notNull(),
    created: timestamp("created", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (t) => [
    check("attachments_size_valid", sql`${t.size} > 0 AND ${t.size} <= 4194304`),
    check("attachments_type_valid", sql`${t.contentType} IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic')`),
    index("attachments_document_idx").on(t.document),
  ],
);

/** Workspace-wide agent settings. The server validates the JSON before use. */
export const agentSettings = pgTable(
  "agent_settings",
  {
    id: text("id").primaryKey().default("company"),
    data: jsonb("data").notNull(),
  },
  (t) => [check("agent_settings_singleton", sql`${t.id} = 'company'`)],
);

export const agentApiKeys = pgTable(
  "agent_api_keys",
  {
    provider: text("provider").primaryKey(),
    ciphertext: text("ciphertext").notNull(),
    lastFour: text("last_four").notNull(),
    addedBy: text("added_by").notNull(),
    addedAt: timestamp("added_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    lastTestedAt: timestamp("last_tested_at", { withTimezone: true, mode: "string" }),
    lastTestPassed: boolean("last_test_passed"),
    active: boolean("active").notNull().default(true),
  },
  (t) => [
    check("agent_api_keys_provider_valid", sql`${t.provider} IN ('openai', 'anthropic', 'ai_gateway', 'confident', 'groq', 'openrouter')`),
    check("agent_api_keys_last_four_valid", sql`char_length(${t.lastFour}) = 4`),
  ],
);

export const agentModels = pgTable(
  "agent_models",
  {
    id: text("id").primaryKey(),
    provider: text("provider").notNull(),
    modelId: text("model_id").notNull(),
    label: text("label").notNull(),
    inputPrice: money("input_price").notNull(),
    cachedInputPrice: money("cached_input_price").notNull(),
    outputPrice: money("output_price").notNull(),
    reasoningPrice: money("reasoning_price"),
    contextWindow: integer("context_window").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    isDefault: boolean("is_default").notNull().default(false),
  },
  (t) => [
    unique("agent_models_provider_model_unique").on(t.provider, t.modelId),
    uniqueIndex("agent_models_one_default").on(t.isDefault).where(sql`${t.isDefault}`),
    check("agent_models_provider_valid", sql`${t.provider} IN ('openai', 'anthropic', 'ai_gateway', 'groq', 'openrouter')`),
    check("agent_models_prices_nonnegative", sql`
      ${t.inputPrice} >= 0 AND ${t.cachedInputPrice} >= 0 AND ${t.outputPrice} >= 0
      AND (${t.reasoningPrice} IS NULL OR ${t.reasoningPrice} >= 0)`),
    check("agent_models_context_positive", sql`${t.contextWindow} > 0`),
    check("agent_models_default_enabled", sql`NOT ${t.isDefault} OR ${t.enabled}`),
  ],
);

/** A user's own folders for agent conversations; names are unique per user (any case). */
export const agentChatFolders = pgTable(
  "agent_chat_folders",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    name: text("name").notNull(),
    created: timestamp("created", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("agent_chat_folders_user_name_idx").on(t.userId, sql`lower(${t.name})`),
    check("agent_chat_folders_name_length", sql`char_length(${t.name}) BETWEEN 1 AND 60`),
  ],
);

export const agentThreads = pgTable(
  "agent_threads",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    title: text("title").notNull(),
    model: text("model").notNull().references(() => agentModels.id),
    created: timestamp("created", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    updated: timestamp("updated", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    archived: boolean("archived").notNull().default(false),
    /** The user's folder, if any; deleting the folder moves its chats back to the main list. */
    folder: text("folder").references(() => agentChatFolders.id, { onDelete: "set null" }),
  },
  (t) => [index("agent_threads_user_updated_idx").on(t.userId, t.updated)],
);

export const agentMessages = pgTable(
  "agent_messages",
  {
    id: text("id").primaryKey(),
    thread: text("thread").notNull().references(() => agentThreads.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    parts: jsonb("parts").notNull(),
    /** Per-answer footer: model, tokens, cost, time (AI SDK message metadata). */
    metadata: jsonb("metadata"),
    created: timestamp("created", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (t) => [
    check("agent_messages_role_valid", sql`${t.role} IN ('system', 'user', 'assistant')`),
    check("agent_messages_parts_array", sql`jsonb_typeof(${t.parts}) = 'array'`),
    index("agent_messages_thread_created_idx").on(t.thread, t.created),
  ],
);

export const agentRuns = pgTable(
  "agent_runs",
  {
    id: text("id").primaryKey(),
    thread: text("thread").references(() => agentThreads.id, { onDelete: "set null" }),
    userId: text("user_id").notNull(),
    model: text("model").notNull().references(() => agentModels.id),
    provider: text("provider").notNull(),
    status: text("status").notNull(),
    inputTokens: money("input_tokens").notNull().default(0),
    outputTokens: money("output_tokens").notNull().default(0),
    cachedInputTokens: money("cached_input_tokens").notNull().default(0),
    reasoningTokens: money("reasoning_tokens").notNull().default(0),
    costMicroUsd: money("cost_micro_usd").notNull().default(0),
    steps: integer("steps").notNull().default(0),
    approvalsAsked: integer("approvals_asked").notNull().default(0),
    approvalsGranted: integer("approvals_granted").notNull().default(0),
    latencyMs: integer("latency_ms").notNull().default(0),
    tools: jsonb("tools").notNull().default(sql`'[]'::jsonb`),
    guardrailFlags: jsonb("guardrail_flags").notNull().default(sql`'[]'::jsonb`),
    created: timestamp("created", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (t) => [
    check("agent_runs_status_valid", sql`${t.status} IN ('ok', 'blocked', 'error', 'over-budget')`),
    check("agent_runs_usage_valid", sql`
      ${t.cachedInputTokens} BETWEEN 0 AND ${t.inputTokens}
      AND ${t.reasoningTokens} BETWEEN 0 AND ${t.outputTokens}
      AND ${t.costMicroUsd} >= 0 AND ${t.steps} >= 0
      AND ${t.approvalsGranted} BETWEEN 0 AND ${t.approvalsAsked} AND ${t.latencyMs} >= 0`),
    index("agent_runs_created_idx").on(t.created),
    index("agent_runs_user_created_idx").on(t.userId, t.created),
  ],
);

export const agentIncidents = pgTable(
  "agent_incidents",
  {
    id: text("id").primaryKey(),
    run: text("run").references(() => agentRuns.id, { onDelete: "set null" }),
    userId: text("user_id").notNull(),
    category: text("category").notNull(),
    severity: text("severity").notNull(),
    excerpt: text("excerpt").notNull(),
    actionTaken: text("action_taken").notNull(),
    notifiedOwners: jsonb("notified_owners").notNull().default(sql`'[]'::jsonb`),
    reviewedBy: text("reviewed_by"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true, mode: "string" }),
    created: timestamp("created", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (t) => [
    check("agent_incidents_category_valid", sql`${t.category} IN ('harmful', 'self-harm', 'prompt-injection', 'data-exfiltration', 'abuse', 'other')`),
    check("agent_incidents_severity_valid", sql`${t.severity} IN ('low', 'medium', 'high', 'critical')`),
    check("agent_incidents_excerpt_length", sql`char_length(${t.excerpt}) <= 500`),
    check("agent_incidents_review_complete", sql`(${t.reviewedAt} IS NULL) = (${t.reviewedBy} IS NULL)`),
    index("agent_incidents_created_idx").on(t.created),
  ],
);

export const agentBudgetAlerts = pgTable(
  "agent_budget_alerts",
  {
    period: text("period").notNull(),
    threshold: integer("threshold").notNull(),
    scope: text("scope").notNull(),
    subject: text("subject").notNull().default(""),
    sentAt: timestamp("sent_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.period, t.threshold, t.scope, t.subject] }),
    check("agent_budget_alerts_period_valid", sql`${t.period} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
    check("agent_budget_alerts_threshold_valid", sql`${t.threshold} BETWEEN 1 AND 100`),
    check("agent_budget_alerts_scope_valid", sql`
      (${t.scope} = 'company' AND ${t.subject} = '') OR (${t.scope} = 'user' AND ${t.subject} <> '')`),
  ],
);

/** Cash flow planner items (Reports › Cash flow): expected money in or out the books don't show yet. */
export const cashPlanItems = pgTable(
  "cash_plan_items",
  {
    id: text("id").primaryKey(),
    date: text("date").notNull(),
    description: text("description").notNull(),
    amount: money("amount").notNull(),
    direction: text("direction").notNull(),
    repeat: text("repeat").notNull().default("none"),
    until: text("until"),
    creator: text("creator").notNull(),
    created: timestamp("created", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (t) => [
    check("cash_plan_items_amount_positive", sql`${t.amount} > 0`),
    check("cash_plan_items_direction_valid", sql`${t.direction} IN ('in', 'out')`),
    check("cash_plan_items_repeat_valid", sql`${t.repeat} IN ('none', 'weekly', 'monthly')`),
    check("cash_plan_items_until_valid", sql`${t.until} IS NULL OR ${t.until} >= ${t.date}`),
  ],
);

/**
 * Custom reports (Reports › Custom reports): a saved standard report with its settings
 * (dates, customer/supplier, hidden columns, row filter). Private to its owner unless shared.
 */
export const customReports = pgTable(
  "custom_reports",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    base: text("base").notNull(),
    settings: jsonb("settings").notNull(),
    owner: text("owner").notNull(),
    shared: boolean("shared").notNull().default(false),
    created: timestamp("created", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
    updated: timestamp("updated", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
  },
  (t) => [unique("custom_reports_owner_name").on(t.owner, t.name), index("custom_reports_owner_idx").on(t.owner)],
);

/** Existing game tags are stable project keys, including tags on historical ledger entries. */
export const projects = pgTable("projects", {
  name: text("name").primaryKey(),
});

export const employees = pgTable("employees", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email"),
});

export const timeActivities = pgTable("time_activities", {
  id: text("id").primaryKey(),
  employee: text("employee").notNull().references(() => employees.id),
  date: text("date").notNull(),
  minutes: integer("minutes").notNull(),
  description: text("description").notNull().default(""),
}, (t) => [
  check("time_activities_minutes_valid", sql`${t.minutes} BETWEEN 1 AND 1440`),
  index("time_activities_employee_date_idx").on(t.employee, t.date),
]);

export const mileageTrips = pgTable("mileage_trips", {
  id: text("id").primaryKey(),
  date: text("date").notNull(),
  origin: text("origin").notNull(),
  destination: text("destination").notNull(),
  metres: integer("metres").notNull(),
  purpose: text("purpose").notNull(),
  category: text("category").notNull(),
  creator: text("creator").notNull(),
}, (t) => [
  check("mileage_trips_metres_valid", sql`${t.metres} BETWEEN 1 AND 9999999`),
  check("mileage_trips_category_valid", sql`${t.category} IN ('business', 'personal')`),
  index("mileage_trips_date_idx").on(t.date),
]);

export const stockAdjustments = pgTable("stock_adjustments", {
  id: text("id").primaryKey(),
  item: text("item").notNull().references(() => items.id),
  date: text("date").notNull(),
  quantity: text("quantity").notNull(),
  unitCost: money("unit_cost"),
  reason: text("reason").notNull(),
  creator: text("creator").notNull(),
}, (t) => [
  check("stock_adjustments_quantity_valid", sql`${t.quantity} ~ '^-?[0-9]{1,12}([.][0-9]{1,6})?$' AND ${t.quantity}::numeric <> 0`),
  index("stock_adjustments_item_date_idx").on(t.item, t.date),
]);

/** Google Workspace credentials are scoped to one ERP user and separate from sign-in. */
export const agentWorkspaceConnections = pgTable("agent_workspace_connections", {
  userId: text("user_id").primaryKey(),
  email: text("email").notNull(),
  refreshCiphertext: text("refresh_ciphertext").notNull(),
  scopes: jsonb("scopes").notNull(),
  connectedAt: timestamp("connected_at", { withTimezone: true, mode: "string" }).notNull().defaultNow(),
});
