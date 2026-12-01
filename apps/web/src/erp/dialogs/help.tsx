"use client";

import { useApprovals } from "../lib/workflow";

/** The ? in the top bar. */
export function HelpGuide() {
  const approvals = useApprovals();
  return (
    <div className="flex flex-col gap-3 text-sm leading-relaxed">
      <p>
        <strong>+ Create</strong> (left rail, or the orange button on a phone) starts any transaction. Search (⌘K) finds pages, transactions, customers, suppliers and
        accounts.
      </p>
      <p>
        <strong>Purchases:</strong> Supplier quotation → Purchase order → Item receipt → Bill → Bill payment. Each step fetches the approved previous one.
      </p>
      <p>
        <strong>Sales:</strong> Estimate → Sales order → Delivery → Invoice → Receive payment.
      </p>
      <p>
        <strong>Accounting:</strong> journal entries for balanced debit and credit adjustments; Chart of accounts → Account history shows every posting.
      </p>
      <p>
        {approvals
          ? "Approvals are on: save a draft, submit it, approve it as an owner, then post financial transactions."
          : "Saving a transaction approves it, and financial transactions post to the ledger straight away. Correct a posted transaction with Reverse."}{" "}
        Bank imports, categorising and matching are under Accounting → Bank transactions.
      </p>
      <p className="text-muted-foreground">
        Cash-basis conversion, FX revaluation, attachments and further staff roles are not available yet.
      </p>
    </div>
  );
}

/** Settings → Tools → Demo testing guide. */
export function DemoGuide() {
  return (
    <div className="flex flex-col gap-3 text-sm leading-relaxed">
      <p>
        Open records beginning <strong>DEMO-</strong>. Your own test entries are separate.
      </p>
      <ol className="ml-5 flex list-decimal flex-col gap-2">
        <li>
          Purchases: follow DEMO-PUR-QUOTATION → ORDER → GRN → INVOICE → PAYMENT-40000. The bill is 100,000 PKR; 40,000 is paid and 60,000 remains. A draft payment for the
          remaining 60,000 is ready to approve.
        </li>
        <li>Sales: DEMO-SALES-INVOICE is 150,000 PKR; the receipt is 100,000, leaving 50,000. Try Receive payment from the demo customer.</li>
        <li>USD purchase: quotation through payment is complete for USD 100 using the configured demo-date exchange rate.</li>
        <li>Journal entries: review opening funds and a 5,000 expense accrual. Edit the draft 500 adjustment and test debit/credit validation.</li>
        <li>Expenses: review a posted 15,000 expense and an unposted 750 claim awaiting approval.</li>
        <li>Banking: choose the [DEMO] PKR bank. Three statement rows are matched; the 15,000 expense is available to match. Match it and check no new ledger entry appears.</li>
        <li>
          Budgets: view operating and fee budgets for the demo month. Reports: run the trial balance, P&amp;L, balance sheet and ageing for that month. Demo receivables
          start at 50,000 PKR and payables at 60,000 PKR; these change as you test.
        </li>
      </ol>
      <p className="text-muted-foreground">Draft documents never affect reports. Demo data is fictional and must be removed before going live.</p>
    </div>
  );
}
