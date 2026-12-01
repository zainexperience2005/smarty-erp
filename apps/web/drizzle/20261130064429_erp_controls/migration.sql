-- Hand-written database rules and default data (Drizzle does not generate these from the schema).
-- 1. ERP controls: posting and audit triggers (allocation limits, bill-to-order limits, balanced
--    postings, immutable ledger, append-only audit).
-- 2. Crossy AI defaults: the agent starts switched off; GPT-5.4 mini is the default model and the
--    rest of the catalog starts switched off. Prices are integer micro-USD per 1M tokens.

-- Accounting controls enforced inside the database (defence in depth; the API checks these too).

-- Allocations can never exceed the target document's amount.
CREATE OR REPLACE FUNCTION erp_allocation_limit() RETURNS trigger AS $$
BEGIN
  IF NEW.amount + COALESCE((SELECT SUM(amount) FROM allocations WHERE target = NEW.target), 0)
     > (SELECT amount FROM documents WHERE id = NEW.target) THEN
    RAISE EXCEPTION 'Allocation exceeds outstanding balance' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER allocation_limit BEFORE INSERT ON allocations FOR EACH ROW EXECUTE FUNCTION erp_allocation_limit();
--> statement-breakpoint

-- Posted purchase invoices can never exceed their approved purchase order.
CREATE OR REPLACE FUNCTION erp_bill_order_limit() RETURNS trigger AS $$
BEGIN
  IF NEW.type = 'Bill' AND NEW.status = 'Posted' AND COALESCE(NEW.data ->> 'related', '') <> '' THEN
    IF NEW.amount + COALESCE((SELECT SUM(amount) FROM documents
         WHERE type = 'Bill' AND status IN ('Posted','Reversed') AND id <> NEW.id
           AND data ->> 'related' = NEW.data ->> 'related'), 0)
       > (SELECT amount FROM documents WHERE id = NEW.data ->> 'related') THEN
      RAISE EXCEPTION 'Bill exceeds approved order' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER bill_order_limit BEFORE UPDATE OF status ON documents FOR EACH ROW
  WHEN (NEW.status = 'Posted' AND OLD.status IS DISTINCT FROM 'Posted') EXECUTE FUNCTION erp_bill_order_limit();
--> statement-breakpoint

-- A document can only become Posted when its ledger lines exist and balance to zero.
CREATE OR REPLACE FUNCTION erp_balanced_posting() RETURNS trigger AS $$
BEGIN
  IF COALESCE((SELECT SUM(debit - credit) FROM ledger WHERE document = NEW.id), 1) <> 0 THEN
    RAISE EXCEPTION 'Ledger does not balance' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER balanced_posting BEFORE UPDATE OF status ON documents FOR EACH ROW
  WHEN (NEW.status = 'Posted' AND OLD.status IS DISTINCT FROM 'Posted') EXECUTE FUNCTION erp_balanced_posting();
--> statement-breakpoint

-- Ledger lines are immutable. Deletion is only allowed inside an owner testing reset
-- (the API sets erp.allow_reset for that single transaction).
CREATE OR REPLACE FUNCTION erp_ledger_immutable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Posted ledger lines cannot be changed; use a reversal' USING ERRCODE = 'check_violation';
  END IF;
  IF COALESCE(current_setting('erp.allow_reset', true), '') <> 'on' THEN
    RAISE EXCEPTION 'Posted ledger lines cannot be deleted; use a reversal' USING ERRCODE = 'check_violation';
  END IF;
  RETURN OLD;
END $$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER ledger_immutable BEFORE UPDATE OR DELETE ON ledger FOR EACH ROW EXECUTE FUNCTION erp_ledger_immutable();
--> statement-breakpoint

-- The audit trail is append-only.
CREATE OR REPLACE FUNCTION erp_audit_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'The audit trail is append-only' USING ERRCODE = 'check_violation';
END $$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER audit_append_only BEFORE UPDATE OR DELETE ON audit FOR EACH ROW EXECUTE FUNCTION erp_audit_append_only();
--> statement-breakpoint
INSERT INTO "agent_models" (
  "id", "provider", "model_id", "label", "input_price", "cached_input_price",
  "output_price", "context_window", "enabled", "is_default"
) VALUES (
  'openai:gpt-5.4-mini-2026-03-17', 'openai', 'gpt-5.4-mini-2026-03-17', 'GPT-5.4 mini',
  750000, 75000, 4500000, 400000, true, true
);
--> statement-breakpoint
INSERT INTO "agent_settings" ("id", "data") VALUES (
  'company',
  '{"enabled":false,"guardrails":{"injectionCheck":true,"strictness":"medium","mode":"block","autoPauseAfter":null}}'
);
--> statement-breakpoint
INSERT INTO "agent_models" (
  "id", "provider", "model_id", "label", "input_price", "cached_input_price",
  "output_price", "context_window", "enabled", "is_default"
) VALUES
  ('openai:gpt-6.2-astra', 'openai', 'gpt-6.2-astra', 'GPT-6.2 Astra', 8000000, 400000, 40000000, 1050000, false, false),
  ('openai:gpt-6.2-sol', 'openai', 'gpt-6.2-sol', 'GPT-6.2 Sol', 2000000, 100000, 10000000, 1050000, false, false),
  ('openai:gpt-6.1-terra', 'openai', 'gpt-6.1-terra', 'GPT-6.1 Terra', 1000000, 50000, 5000000, 1050000, false, false),
  ('openai:gpt-6-luna', 'openai', 'gpt-6-luna', 'GPT-6 Luna', 100000, 10000, 500000, 1050000, false, false),
  ('anthropic:claude-fable-5-2', 'anthropic', 'claude-fable-5-2', 'Claude Fable 5.2', 8000000, 200000, 40000000, 1000000, false, false),
  ('anthropic:claude-opus-5-5', 'anthropic', 'claude-opus-5-5', 'Claude Opus 5.5', 4000000, 200000, 20000000, 1000000, false, false),
  ('anthropic:claude-sonnet-5-5', 'anthropic', 'claude-sonnet-5-5', 'Claude Sonnet 5.5', 2000000, 100000, 10000000, 1000000, false, false),
  ('anthropic:claude-haiku-5-5', 'anthropic', 'claude-haiku-5-5', 'Claude Haiku 5.5', 100000, 10000, 500000, 1000000, false, false)
ON CONFLICT DO NOTHING;
