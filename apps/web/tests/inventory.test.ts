import { expect, it } from "vitest";
import { displayStockQuantity, openPurchaseOrders, stockBalances, stockOnHand } from "@/erp/lib/inventory";
import type { Doc, Item } from "@/erp/lib/types";

it("counts approved receipts and posted invoices exactly and excludes reversed sales", () => {
  const items: Item[] = [
    { id: "stock", name: "Stock item", sku: null, type: "stock", sales_price: 0, purchase_cost: 0, income_account: null, expense_account: null, active: true },
  ];
  const document = (type: Doc["type"], status: Doc["status"], quantity: string) => ({
    id: `test-${type}-${status}`, date: "2026-11-27", currency: "PKR", data: {}, type, status, document_lines: [{ item: "stock", quantity, rate: 1000 }],
  } as Doc);
  const quantities = stockOnHand(items, [
    document("Acceptance", "Approved", "3.125"),
    document("Acceptance", "Draft", "9"),
    document("Invoice", "Posted", "1.001"),
    document("Invoice", "Reversed", "9"),
    document("Bill", "Posted", "9"),
  ]);
  expect(displayStockQuantity(quantities.get("stock")!)).toBe("2.124");
});

it("subtracts the fractional part of a negative adjustment", () => {
  const item = { id: "stock", type: "stock" } as Item;
  const quantities = stockOnHand([item], [], [
    { id: "in", item: item.id, date: "2026-11-27", quantity: "3.25", creator: "owner", reason: "Opening count" },
    { id: "out", item: item.id, date: "2026-11-27", quantity: "-1.125", creator: "owner", reason: "Count correction" },
  ]);
  expect(displayStockQuantity(quantities.get(item.id)!)).toBe("2.125");
});

it("values remaining stock from the oldest lots first and surfaces missing costs", () => {
  const item = { id: "stock", type: "stock" } as Item;
  const receipt = (date: string, rate: number, currency = "PKR") => ({
    id: date, date, currency, data: {}, type: "Acceptance", status: "Approved",
    document_lines: [{ item: item.id, position: 1, quantity: "2", rate }],
  } as Doc);
  const invoice = { ...receipt("2026-11-03", 500), type: "Invoice", status: "Posted" } as Doc;
  const purchases = [receipt("2026-11-01", 100), receipt("2026-11-02", 300)];
  expect(stockBalances([item], [...purchases, invoice]).get(item.id)).toEqual({ quantity: 2_000_000n, value: 600n });
  expect(stockBalances([item], [...purchases, invoice, receipt("2026-11-04", 100, "USD")]).get(item.id)?.value).toBeNull();
});

it("reports open order value after approved receipts in the order currency", () => {
  const order = { id: "po", type: "Order", status: "Approved", currency: "USD", amount: 10_000, data: {} } as Doc;
  const receipt = { type: "Acceptance", status: "Approved", currency: "USD", amount: 7_500, data: { related: order.id } } as Doc;
  expect(openPurchaseOrders([order, receipt, { ...receipt, status: "Draft" }, { ...receipt, currency: "PKR" }])).toEqual([{ order, remaining: 2500 }]);
  expect(openPurchaseOrders([order, receipt, { ...receipt, amount: 2500 }])).toEqual([]);
});
