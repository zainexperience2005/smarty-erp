CREATE TABLE "accounts" (
	"id" text PRIMARY KEY,
	"name" text NOT NULL,
	"type" text NOT NULL,
	"currency" text,
	"credit_card" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agent_api_keys" (
	"provider" text PRIMARY KEY,
	"ciphertext" text NOT NULL,
	"last_four" text NOT NULL,
	"added_by" text NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_tested_at" timestamp with time zone,
	"last_test_passed" boolean,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "agent_api_keys_provider_valid" CHECK ("provider" IN ('openai', 'anthropic', 'ai_gateway', 'confident')),
	CONSTRAINT "agent_api_keys_last_four_valid" CHECK (char_length("last_four") = 4)
);
--> statement-breakpoint
CREATE TABLE "agent_budget_alerts" (
	"period" text,
	"threshold" integer,
	"scope" text,
	"subject" text DEFAULT '',
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_budget_alerts_pkey" PRIMARY KEY("period","threshold","scope","subject"),
	CONSTRAINT "agent_budget_alerts_period_valid" CHECK ("period" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
	CONSTRAINT "agent_budget_alerts_threshold_valid" CHECK ("threshold" BETWEEN 1 AND 100),
	CONSTRAINT "agent_budget_alerts_scope_valid" CHECK (
      ("scope" = 'company' AND "subject" = '') OR ("scope" = 'user' AND "subject" <> ''))
);
--> statement-breakpoint
CREATE TABLE "agent_chat_folders" (
	"id" text PRIMARY KEY,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"created" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_chat_folders_name_length" CHECK (char_length("name") BETWEEN 1 AND 60)
);
--> statement-breakpoint
CREATE TABLE "agent_incidents" (
	"id" text PRIMARY KEY,
	"run" text,
	"user_id" text NOT NULL,
	"category" text NOT NULL,
	"severity" text NOT NULL,
	"excerpt" text NOT NULL,
	"action_taken" text NOT NULL,
	"notified_owners" jsonb DEFAULT '[]' NOT NULL,
	"reviewed_by" text,
	"reviewed_at" timestamp with time zone,
	"created" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_incidents_category_valid" CHECK ("category" IN ('harmful', 'self-harm', 'prompt-injection', 'data-exfiltration', 'abuse', 'other')),
	CONSTRAINT "agent_incidents_severity_valid" CHECK ("severity" IN ('low', 'medium', 'high', 'critical')),
	CONSTRAINT "agent_incidents_excerpt_length" CHECK (char_length("excerpt") <= 500),
	CONSTRAINT "agent_incidents_review_complete" CHECK (("reviewed_at" IS NULL) = ("reviewed_by" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "agent_messages" (
	"id" text PRIMARY KEY,
	"thread" text NOT NULL,
	"role" text NOT NULL,
	"parts" jsonb NOT NULL,
	"metadata" jsonb,
	"created" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_messages_role_valid" CHECK ("role" IN ('system', 'user', 'assistant')),
	CONSTRAINT "agent_messages_parts_array" CHECK (jsonb_typeof("parts") = 'array')
);
--> statement-breakpoint
CREATE TABLE "agent_models" (
	"id" text PRIMARY KEY,
	"provider" text NOT NULL,
	"model_id" text NOT NULL,
	"label" text NOT NULL,
	"input_price" bigint NOT NULL,
	"cached_input_price" bigint NOT NULL,
	"output_price" bigint NOT NULL,
	"reasoning_price" bigint,
	"context_window" integer NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	CONSTRAINT "agent_models_provider_model_unique" UNIQUE("provider","model_id"),
	CONSTRAINT "agent_models_provider_valid" CHECK ("provider" IN ('openai', 'anthropic', 'ai_gateway')),
	CONSTRAINT "agent_models_prices_nonnegative" CHECK (
      "input_price" >= 0 AND "cached_input_price" >= 0 AND "output_price" >= 0
      AND ("reasoning_price" IS NULL OR "reasoning_price" >= 0)),
	CONSTRAINT "agent_models_context_positive" CHECK ("context_window" > 0),
	CONSTRAINT "agent_models_default_enabled" CHECK (NOT "is_default" OR "enabled")
);
--> statement-breakpoint
CREATE TABLE "agent_runs" (
	"id" text PRIMARY KEY,
	"thread" text,
	"user_id" text NOT NULL,
	"model" text NOT NULL,
	"provider" text NOT NULL,
	"status" text NOT NULL,
	"input_tokens" bigint DEFAULT 0 NOT NULL,
	"output_tokens" bigint DEFAULT 0 NOT NULL,
	"cached_input_tokens" bigint DEFAULT 0 NOT NULL,
	"reasoning_tokens" bigint DEFAULT 0 NOT NULL,
	"cost_micro_usd" bigint DEFAULT 0 NOT NULL,
	"steps" integer DEFAULT 0 NOT NULL,
	"approvals_asked" integer DEFAULT 0 NOT NULL,
	"approvals_granted" integer DEFAULT 0 NOT NULL,
	"latency_ms" integer DEFAULT 0 NOT NULL,
	"tools" jsonb DEFAULT '[]' NOT NULL,
	"guardrail_flags" jsonb DEFAULT '[]' NOT NULL,
	"created" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_runs_status_valid" CHECK ("status" IN ('ok', 'blocked', 'error', 'over-budget')),
	CONSTRAINT "agent_runs_usage_valid" CHECK (
      "cached_input_tokens" BETWEEN 0 AND "input_tokens"
      AND "reasoning_tokens" BETWEEN 0 AND "output_tokens"
      AND "cost_micro_usd" >= 0 AND "steps" >= 0
      AND "approvals_granted" BETWEEN 0 AND "approvals_asked" AND "latency_ms" >= 0)
);
--> statement-breakpoint
CREATE TABLE "agent_settings" (
	"id" text PRIMARY KEY DEFAULT 'company',
	"data" jsonb NOT NULL,
	CONSTRAINT "agent_settings_singleton" CHECK ("id" = 'company')
);
--> statement-breakpoint
CREATE TABLE "agent_threads" (
	"id" text PRIMARY KEY,
	"user_id" text NOT NULL,
	"title" text NOT NULL,
	"model" text NOT NULL,
	"created" timestamp with time zone DEFAULT now() NOT NULL,
	"updated" timestamp with time zone DEFAULT now() NOT NULL,
	"archived" boolean DEFAULT false NOT NULL,
	"folder" text
);
--> statement-breakpoint
CREATE TABLE "agent_workspace_connections" (
	"user_id" text PRIMARY KEY,
	"email" text NOT NULL,
	"refresh_ciphertext" text NOT NULL,
	"scopes" jsonb NOT NULL,
	"connected_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "allocations" (
	"id" text PRIMARY KEY,
	"source" text NOT NULL,
	"target" text NOT NULL,
	"amount" bigint NOT NULL,
	CONSTRAINT "allocations_amount_positive" CHECK ("amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "appointments" (
	"id" text PRIMARY KEY,
	"title" text NOT NULL,
	"customer" text,
	"lead" text,
	"date" text NOT NULL,
	"start_time" text NOT NULL,
	"end_time" text NOT NULL,
	"location" text DEFAULT '' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'Scheduled' NOT NULL,
	CONSTRAINT "appointment_contact" CHECK (("customer" IS NULL) <> ("lead" IS NULL)),
	CONSTRAINT "appointment_time_order" CHECK ("start_time" < "end_time"),
	CONSTRAINT "appointment_status" CHECK ("status" IN ('Scheduled','Completed','Cancelled'))
);
--> statement-breakpoint
CREATE TABLE "attachments" (
	"id" text PRIMARY KEY,
	"key" text NOT NULL UNIQUE,
	"name" text NOT NULL,
	"content_type" text NOT NULL,
	"size" integer NOT NULL,
	"document" text,
	"uploader" text NOT NULL,
	"created" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "attachments_size_valid" CHECK ("size" > 0 AND "size" <= 4194304),
	CONSTRAINT "attachments_type_valid" CHECK ("content_type" IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic'))
);
--> statement-breakpoint
CREATE TABLE "audit" (
	"id" text PRIMARY KEY,
	"actor" text NOT NULL,
	"action" text NOT NULL,
	"record" text,
	"detail" text,
	"created" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bank_categories" (
	"statement" text PRIMARY KEY,
	"document" text NOT NULL UNIQUE
);
--> statement-breakpoint
CREATE TABLE "bank_rules" (
	"id" text PRIMARY KEY,
	"name" text NOT NULL,
	"priority" integer DEFAULT 100 NOT NULL,
	"bank" text,
	"direction" text DEFAULT 'any' NOT NULL,
	"field" text DEFAULT 'description' NOT NULL,
	"operator" text DEFAULT 'contains' NOT NULL,
	"value" text NOT NULL,
	"min_amount" bigint,
	"max_amount" bigint,
	"account" text NOT NULL,
	"memo" text DEFAULT '' NOT NULL,
	"auto" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bank_rules_direction_valid" CHECK ("direction" IN ('any', 'in', 'out')),
	CONSTRAINT "bank_rules_field_valid" CHECK ("field" IN ('description', 'reference', 'either')),
	CONSTRAINT "bank_rules_operator_valid" CHECK ("operator" IN ('contains', 'equals', 'starts')),
	CONSTRAINT "bank_rules_amounts_valid" CHECK (("min_amount" IS NULL OR "min_amount" >= 0) AND ("max_amount" IS NULL OR "max_amount" >= 0) AND ("min_amount" IS NULL OR "max_amount" IS NULL OR "min_amount" <= "max_amount"))
);
--> statement-breakpoint
CREATE TABLE "budgets" (
	"id" text PRIMARY KEY,
	"month" text NOT NULL,
	"account" text NOT NULL,
	"game" text,
	"amount" bigint NOT NULL,
	CONSTRAINT "budgets_amount_nonnegative" CHECK ("amount" >= 0)
);
--> statement-breakpoint
CREATE TABLE "cash_plan_items" (
	"id" text PRIMARY KEY,
	"date" text NOT NULL,
	"description" text NOT NULL,
	"amount" bigint NOT NULL,
	"direction" text NOT NULL,
	"repeat" text DEFAULT 'none' NOT NULL,
	"until" text,
	"creator" text NOT NULL,
	"created" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cash_plan_items_amount_positive" CHECK ("amount" > 0),
	CONSTRAINT "cash_plan_items_direction_valid" CHECK ("direction" IN ('in', 'out')),
	CONSTRAINT "cash_plan_items_repeat_valid" CHECK ("repeat" IN ('none', 'weekly', 'monthly')),
	CONSTRAINT "cash_plan_items_until_valid" CHECK ("until" IS NULL OR "until" >= "date")
);
--> statement-breakpoint
CREATE TABLE "custom_reports" (
	"id" text PRIMARY KEY,
	"name" text NOT NULL,
	"base" text NOT NULL,
	"settings" jsonb NOT NULL,
	"owner" text NOT NULL,
	"shared" boolean DEFAULT false NOT NULL,
	"created" timestamp with time zone DEFAULT now() NOT NULL,
	"updated" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "custom_reports_owner_name" UNIQUE("owner","name")
);
--> statement-breakpoint
CREATE TABLE "customer_agreements" (
	"id" text PRIMARY KEY,
	"kind" text NOT NULL,
	"customer" text NOT NULL,
	"proposal" text UNIQUE,
	"title" text NOT NULL,
	"scope" text NOT NULL,
	"amount" bigint NOT NULL,
	"status" text DEFAULT 'Draft' NOT NULL,
	"start_date" text,
	"end_date" text,
	"created" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customer_agreement_status" CHECK (("kind" = 'Proposal' AND "status" IN ('Draft','Sent','Accepted','Declined')) OR
    ("kind" = 'Contract' AND "status" IN ('Draft','Active','Completed','Cancelled'))),
	CONSTRAINT "customer_agreement_proposal_fields" CHECK ("kind" <> 'Proposal' OR ("proposal" IS NULL AND "start_date" IS NULL)),
	CONSTRAINT "customer_agreement_amount" CHECK ("amount" >= 0),
	CONSTRAINT "customer_agreement_date_order" CHECK ("start_date" IS NULL OR "end_date" IS NULL OR "start_date" <= "end_date")
);
--> statement-breakpoint
CREATE TABLE "document_counters" (
	"type" text PRIMARY KEY,
	"last_number" bigint NOT NULL,
	CONSTRAINT "document_counters_positive" CHECK ("last_number" > 0)
);
--> statement-breakpoint
CREATE TABLE "document_lines" (
	"document" text,
	"position" integer,
	"item" text,
	"description" text NOT NULL,
	"quantity" text NOT NULL,
	"rate" bigint NOT NULL,
	"amount" bigint NOT NULL,
	"account" text NOT NULL,
	"game" text DEFAULT '' NOT NULL,
	CONSTRAINT "document_lines_pkey" PRIMARY KEY("document","position"),
	CONSTRAINT "document_lines_values_valid" CHECK ("position" > 0 AND "rate" >= 0 AND "amount" >= 0)
);
--> statement-breakpoint
CREATE TABLE "documents" (
	"id" text PRIMARY KEY,
	"number" text NOT NULL UNIQUE,
	"type" text NOT NULL,
	"date" text NOT NULL,
	"status" text NOT NULL,
	"party" text,
	"currency" text NOT NULL,
	"amount" bigint NOT NULL,
	"base" bigint NOT NULL,
	"data" jsonb NOT NULL,
	"creator" text NOT NULL,
	"invoice_key" text UNIQUE,
	"version" bigint DEFAULT 1 NOT NULL,
	"created" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "documents_amount_nonnegative" CHECK ("amount" >= 0),
	CONSTRAINT "documents_base_nonnegative" CHECK ("base" >= 0)
);
--> statement-breakpoint
CREATE TABLE "employees" (
	"id" text PRIMARY KEY,
	"name" text NOT NULL,
	"email" text
);
--> statement-breakpoint
CREATE TABLE "invitations" (
	"id" text PRIMARY KEY,
	"email" text NOT NULL,
	"role" text NOT NULL,
	"token_hash" text NOT NULL UNIQUE,
	"code_hash" text NOT NULL,
	"attempts" bigint DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"invited_by" text NOT NULL,
	"created" timestamp with time zone DEFAULT now() NOT NULL,
	"expires" timestamp with time zone NOT NULL,
	"accepted" timestamp with time zone,
	CONSTRAINT "invitations_role_check" CHECK ("role" IN ('owner','member')),
	CONSTRAINT "invitations_status_check" CHECK ("status" IN ('pending','accepted','cancelled','locked'))
);
--> statement-breakpoint
CREATE TABLE "items" (
	"id" text PRIMARY KEY,
	"name" text NOT NULL,
	"sku" text,
	"type" text NOT NULL,
	"sales_price" bigint DEFAULT 0 NOT NULL,
	"purchase_cost" bigint DEFAULT 0 NOT NULL,
	"income_account" text,
	"expense_account" text,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "items_type_valid" CHECK ("type" IN ('service', 'non-stock', 'stock')),
	CONSTRAINT "items_sales_price_nonnegative" CHECK ("sales_price" >= 0),
	CONSTRAINT "items_purchase_cost_nonnegative" CHECK ("purchase_cost" >= 0)
);
--> statement-breakpoint
CREATE TABLE "leads" (
	"id" text PRIMARY KEY,
	"name" text NOT NULL,
	"email" text DEFAULT '' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"status" text NOT NULL,
	"customer" text,
	CONSTRAINT "lead_status" CHECK ("status" IN ('New','Contacted','Qualified','Lost'))
);
--> statement-breakpoint
CREATE TABLE "ledger" (
	"id" text PRIMARY KEY,
	"document" text NOT NULL,
	"date" text NOT NULL,
	"account" text NOT NULL,
	"debit" bigint DEFAULT 0 NOT NULL,
	"credit" bigint DEFAULT 0 NOT NULL,
	"game" text,
	"department" text,
	CONSTRAINT "ledger_debit_nonnegative" CHECK ("debit" >= 0),
	CONSTRAINT "ledger_credit_nonnegative" CHECK ("credit" >= 0)
);
--> statement-breakpoint
CREATE TABLE "login_events" (
	"id" text PRIMARY KEY,
	"user_id" text NOT NULL,
	"method" text NOT NULL,
	"device" text NOT NULL,
	"user_agent" text,
	"ip" text,
	"city" text,
	"region" text,
	"country" text,
	"created" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "matches" (
	"statement" text PRIMARY KEY,
	"ledger" text NOT NULL UNIQUE
);
--> statement-breakpoint
CREATE TABLE "mileage_trips" (
	"id" text PRIMARY KEY,
	"date" text NOT NULL,
	"origin" text NOT NULL,
	"destination" text NOT NULL,
	"metres" integer NOT NULL,
	"purpose" text NOT NULL,
	"category" text NOT NULL,
	"creator" text NOT NULL,
	CONSTRAINT "mileage_trips_metres_valid" CHECK ("metres" BETWEEN 1 AND 9999999),
	CONSTRAINT "mileage_trips_category_valid" CHECK ("category" IN ('business', 'personal'))
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" text PRIMARY KEY,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"link" text,
	"created" timestamp with time zone DEFAULT now() NOT NULL,
	"read_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "opportunities" (
	"id" text PRIMARY KEY,
	"title" text NOT NULL,
	"lead" text,
	"customer" text,
	"stage" text NOT NULL,
	"amount" bigint DEFAULT 0 NOT NULL,
	"close_date" text,
	"notes" text DEFAULT '' NOT NULL,
	CONSTRAINT "opportunity_contact" CHECK (("lead" IS NULL) <> ("customer" IS NULL)),
	CONSTRAINT "opportunity_stage" CHECK ("stage" IN ('Discovery','Qualified','Proposal','Negotiation','Won','Lost')),
	CONSTRAINT "opportunity_amount" CHECK ("amount" >= 0)
);
--> statement-breakpoint
CREATE TABLE "parties" (
	"id" text PRIMARY KEY,
	"name" text NOT NULL,
	"type" text NOT NULL,
	"email" text,
	"address" text DEFAULT '' NOT NULL,
	"active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "periods" (
	"month" text PRIMARY KEY,
	"closed" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "projects" (
	"name" text PRIMARY KEY
);
--> statement-breakpoint
CREATE TABLE "reconciliation_lines" (
	"reconciliation" text,
	"ledger" text,
	CONSTRAINT "reconciliation_lines_pkey" PRIMARY KEY("reconciliation","ledger")
);
--> statement-breakpoint
CREATE TABLE "reconciliations" (
	"id" text PRIMARY KEY,
	"account" text NOT NULL,
	"statement_date" text NOT NULL,
	"beginning" bigint NOT NULL,
	"ending" bigint NOT NULL,
	"status" text DEFAULT 'In progress' NOT NULL,
	"creator" text NOT NULL,
	"created" timestamp with time zone DEFAULT now() NOT NULL,
	"finisher" text,
	"finished" timestamp with time zone,
	CONSTRAINT "reconciliations_status_valid" CHECK ("status" IN ('In progress', 'Reconciled'))
);
--> statement-breakpoint
CREATE TABLE "recurring_templates" (
	"id" text PRIMARY KEY,
	"name" text NOT NULL CONSTRAINT "recurring_templates_name" UNIQUE,
	"type" text NOT NULL,
	"mode" text NOT NULL,
	"interval" text DEFAULT 'monthly' NOT NULL,
	"every" integer DEFAULT 1 NOT NULL,
	"start_date" text,
	"next_date" text,
	"end_date" text,
	"active" boolean DEFAULT true NOT NULL,
	"template" jsonb NOT NULL,
	"creator" text NOT NULL,
	"created" timestamp with time zone DEFAULT now() NOT NULL,
	"last_date" text,
	"last_document" text,
	"last_error" text,
	"runs" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "recurring_templates_mode_valid" CHECK ("mode" IN ('scheduled', 'reminder', 'unscheduled')),
	CONSTRAINT "recurring_templates_interval_valid" CHECK ("interval" IN ('daily', 'weekly', 'monthly', 'yearly')),
	CONSTRAINT "recurring_templates_every_valid" CHECK ("every" BETWEEN 1 AND 365),
	CONSTRAINT "recurring_templates_dates_valid" CHECK (("mode" = 'unscheduled') = ("next_date" IS NULL) AND ("mode" = 'unscheduled') = ("start_date" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"id" text PRIMARY KEY,
	"data" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "statements" (
	"id" text PRIMARY KEY,
	"bank" text NOT NULL,
	"date" text NOT NULL,
	"reference" text NOT NULL,
	"amount" bigint NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	CONSTRAINT "statements_unique_row" UNIQUE("bank","date","reference","amount")
);
--> statement-breakpoint
CREATE TABLE "stock_adjustments" (
	"id" text PRIMARY KEY,
	"item" text NOT NULL,
	"date" text NOT NULL,
	"quantity" text NOT NULL,
	"unit_cost" bigint,
	"reason" text NOT NULL,
	"creator" text NOT NULL,
	CONSTRAINT "stock_adjustments_quantity_valid" CHECK ("quantity" ~ '^-?[0-9]{1,12}([.][0-9]{1,6})?$' AND "quantity"::numeric <> 0)
);
--> statement-breakpoint
CREATE TABLE "time_activities" (
	"id" text PRIMARY KEY,
	"employee" text NOT NULL,
	"date" text NOT NULL,
	"minutes" integer NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	CONSTRAINT "time_activities_minutes_valid" CHECK ("minutes" BETWEEN 1 AND 1440)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "agent_chat_folders_user_name_idx" ON "agent_chat_folders" ("user_id",lower("name"));--> statement-breakpoint
CREATE INDEX "agent_incidents_created_idx" ON "agent_incidents" ("created");--> statement-breakpoint
CREATE INDEX "agent_messages_thread_created_idx" ON "agent_messages" ("thread","created");--> statement-breakpoint
CREATE UNIQUE INDEX "agent_models_one_default" ON "agent_models" ("is_default") WHERE "is_default";--> statement-breakpoint
CREATE INDEX "agent_runs_created_idx" ON "agent_runs" ("created");--> statement-breakpoint
CREATE INDEX "agent_runs_user_created_idx" ON "agent_runs" ("user_id","created");--> statement-breakpoint
CREATE INDEX "agent_threads_user_updated_idx" ON "agent_threads" ("user_id","updated");--> statement-breakpoint
CREATE INDEX "allocations_target_idx" ON "allocations" ("target");--> statement-breakpoint
CREATE INDEX "appointments_date_idx" ON "appointments" ("date","start_time");--> statement-breakpoint
CREATE INDEX "appointments_lead_idx" ON "appointments" ("lead");--> statement-breakpoint
CREATE INDEX "appointments_customer_idx" ON "appointments" ("customer");--> statement-breakpoint
CREATE INDEX "attachments_document_idx" ON "attachments" ("document");--> statement-breakpoint
CREATE INDEX "audit_record_idx" ON "audit" ("record");--> statement-breakpoint
CREATE INDEX "audit_created_idx" ON "audit" ("created");--> statement-breakpoint
CREATE INDEX "bank_rules_account_idx" ON "bank_rules" ("account");--> statement-breakpoint
CREATE INDEX "custom_reports_owner_idx" ON "custom_reports" ("owner");--> statement-breakpoint
CREATE INDEX "customer_agreements_customer_idx" ON "customer_agreements" ("customer");--> statement-breakpoint
CREATE INDEX "document_lines_account_idx" ON "document_lines" ("account");--> statement-breakpoint
CREATE INDEX "documents_status_idx" ON "documents" ("status");--> statement-breakpoint
CREATE INDEX "documents_type_idx" ON "documents" ("type");--> statement-breakpoint
CREATE INDEX "documents_related_idx" ON "documents" (("data" ->> 'related'));--> statement-breakpoint
CREATE INDEX "documents_fulfilment_idx" ON "documents" (("data" ->> 'fulfilment'));--> statement-breakpoint
CREATE INDEX "invitations_email_idx" ON "invitations" ("email");--> statement-breakpoint
CREATE INDEX "items_income_account_idx" ON "items" ("income_account");--> statement-breakpoint
CREATE INDEX "items_expense_account_idx" ON "items" ("expense_account");--> statement-breakpoint
CREATE INDEX "ledger_document_idx" ON "ledger" ("document");--> statement-breakpoint
CREATE INDEX "ledger_account_date_idx" ON "ledger" ("account","date");--> statement-breakpoint
CREATE INDEX "login_events_user_idx" ON "login_events" ("user_id","created");--> statement-breakpoint
CREATE INDEX "mileage_trips_date_idx" ON "mileage_trips" ("date");--> statement-breakpoint
CREATE INDEX "notifications_user_idx" ON "notifications" ("user_id","created");--> statement-breakpoint
CREATE INDEX "opportunities_lead_idx" ON "opportunities" ("lead");--> statement-breakpoint
CREATE INDEX "opportunities_customer_idx" ON "opportunities" ("customer");--> statement-breakpoint
CREATE INDEX "reconciliation_lines_ledger_idx" ON "reconciliation_lines" ("ledger");--> statement-breakpoint
CREATE INDEX "reconciliations_account_idx" ON "reconciliations" ("account","statement_date");--> statement-breakpoint
CREATE UNIQUE INDEX "reconciliations_one_open_per_account" ON "reconciliations" ("account") WHERE "status" = 'In progress';--> statement-breakpoint
CREATE INDEX "recurring_templates_due_idx" ON "recurring_templates" ("next_date");--> statement-breakpoint
CREATE INDEX "stock_adjustments_item_date_idx" ON "stock_adjustments" ("item","date");--> statement-breakpoint
CREATE INDEX "time_activities_employee_date_idx" ON "time_activities" ("employee","date");--> statement-breakpoint
ALTER TABLE "agent_incidents" ADD CONSTRAINT "agent_incidents_run_agent_runs_id_fkey" FOREIGN KEY ("run") REFERENCES "agent_runs"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "agent_messages" ADD CONSTRAINT "agent_messages_thread_agent_threads_id_fkey" FOREIGN KEY ("thread") REFERENCES "agent_threads"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_thread_agent_threads_id_fkey" FOREIGN KEY ("thread") REFERENCES "agent_threads"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_model_agent_models_id_fkey" FOREIGN KEY ("model") REFERENCES "agent_models"("id");--> statement-breakpoint
ALTER TABLE "agent_threads" ADD CONSTRAINT "agent_threads_model_agent_models_id_fkey" FOREIGN KEY ("model") REFERENCES "agent_models"("id");--> statement-breakpoint
ALTER TABLE "agent_threads" ADD CONSTRAINT "agent_threads_folder_agent_chat_folders_id_fkey" FOREIGN KEY ("folder") REFERENCES "agent_chat_folders"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "allocations" ADD CONSTRAINT "allocations_source_documents_id_fkey" FOREIGN KEY ("source") REFERENCES "documents"("id");--> statement-breakpoint
ALTER TABLE "allocations" ADD CONSTRAINT "allocations_target_documents_id_fkey" FOREIGN KEY ("target") REFERENCES "documents"("id");--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_customer_parties_id_fkey" FOREIGN KEY ("customer") REFERENCES "parties"("id");--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_lead_leads_id_fkey" FOREIGN KEY ("lead") REFERENCES "leads"("id");--> statement-breakpoint
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_document_documents_id_fkey" FOREIGN KEY ("document") REFERENCES "documents"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "bank_categories" ADD CONSTRAINT "bank_categories_statement_statements_id_fkey" FOREIGN KEY ("statement") REFERENCES "statements"("id");--> statement-breakpoint
ALTER TABLE "bank_categories" ADD CONSTRAINT "bank_categories_document_documents_id_fkey" FOREIGN KEY ("document") REFERENCES "documents"("id");--> statement-breakpoint
ALTER TABLE "bank_rules" ADD CONSTRAINT "bank_rules_bank_accounts_id_fkey" FOREIGN KEY ("bank") REFERENCES "accounts"("id");--> statement-breakpoint
ALTER TABLE "bank_rules" ADD CONSTRAINT "bank_rules_account_accounts_id_fkey" FOREIGN KEY ("account") REFERENCES "accounts"("id");--> statement-breakpoint
ALTER TABLE "customer_agreements" ADD CONSTRAINT "customer_agreements_customer_parties_id_fkey" FOREIGN KEY ("customer") REFERENCES "parties"("id");--> statement-breakpoint
ALTER TABLE "customer_agreements" ADD CONSTRAINT "customer_agreements_proposal_customer_agreements_id_fkey" FOREIGN KEY ("proposal") REFERENCES "customer_agreements"("id");--> statement-breakpoint
ALTER TABLE "document_lines" ADD CONSTRAINT "document_lines_document_documents_id_fkey" FOREIGN KEY ("document") REFERENCES "documents"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "document_lines" ADD CONSTRAINT "document_lines_item_items_id_fkey" FOREIGN KEY ("item") REFERENCES "items"("id");--> statement-breakpoint
ALTER TABLE "document_lines" ADD CONSTRAINT "document_lines_account_accounts_id_fkey" FOREIGN KEY ("account") REFERENCES "accounts"("id");--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_party_parties_id_fkey" FOREIGN KEY ("party") REFERENCES "parties"("id");--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_income_account_accounts_id_fkey" FOREIGN KEY ("income_account") REFERENCES "accounts"("id");--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_expense_account_accounts_id_fkey" FOREIGN KEY ("expense_account") REFERENCES "accounts"("id");--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_customer_parties_id_fkey" FOREIGN KEY ("customer") REFERENCES "parties"("id");--> statement-breakpoint
ALTER TABLE "ledger" ADD CONSTRAINT "ledger_document_documents_id_fkey" FOREIGN KEY ("document") REFERENCES "documents"("id");--> statement-breakpoint
ALTER TABLE "ledger" ADD CONSTRAINT "ledger_account_accounts_id_fkey" FOREIGN KEY ("account") REFERENCES "accounts"("id");--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_statement_statements_id_fkey" FOREIGN KEY ("statement") REFERENCES "statements"("id");--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_ledger_ledger_id_fkey" FOREIGN KEY ("ledger") REFERENCES "ledger"("id");--> statement-breakpoint
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_lead_leads_id_fkey" FOREIGN KEY ("lead") REFERENCES "leads"("id");--> statement-breakpoint
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_customer_parties_id_fkey" FOREIGN KEY ("customer") REFERENCES "parties"("id");--> statement-breakpoint
ALTER TABLE "reconciliation_lines" ADD CONSTRAINT "reconciliation_lines_reconciliation_reconciliations_id_fkey" FOREIGN KEY ("reconciliation") REFERENCES "reconciliations"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "reconciliation_lines" ADD CONSTRAINT "reconciliation_lines_ledger_ledger_id_fkey" FOREIGN KEY ("ledger") REFERENCES "ledger"("id");--> statement-breakpoint
ALTER TABLE "reconciliations" ADD CONSTRAINT "reconciliations_account_accounts_id_fkey" FOREIGN KEY ("account") REFERENCES "accounts"("id");--> statement-breakpoint
ALTER TABLE "stock_adjustments" ADD CONSTRAINT "stock_adjustments_item_items_id_fkey" FOREIGN KEY ("item") REFERENCES "items"("id");--> statement-breakpoint
ALTER TABLE "time_activities" ADD CONSTRAINT "time_activities_employee_employees_id_fkey" FOREIGN KEY ("employee") REFERENCES "employees"("id");