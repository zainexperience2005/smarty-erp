import type { Doc, Item, StockAdjustment } from "./types";

const quantityScale = 1_000_000n;

function scaledQuantity(quantity: string) {
  const negative = quantity.startsWith("-");
  const [whole, fraction = ""] = (negative ? quantity.slice(1) : quantity).split(".");
  const amount = BigInt(whole) * quantityScale + BigInt(fraction.padEnd(6, "0"));
  return negative ? -amount : amount;
}

export function displayStockQuantity(quantity: bigint) {
  const absolute = quantity < 0n ? -quantity : quantity;
  const fraction = (absolute % quantityScale).toString().padStart(6, "0").replace(/0+$/, "");
  return `${quantity < 0n ? "-" : ""}${absolute / quantityScale}${fraction ? `.${fraction}` : ""}`;
}

type Movement = { item: string; date: string; created: string; id: string; quantity: bigint; unitCost: bigint | null };
type Lot = { quantity: bigint; unitCost: bigint | null };
export type StockBalance = { quantity: bigint; value: bigint | null };

function movements(documents: Doc[], adjustments: StockAdjustment[]): Movement[] {
  const entries: Movement[] = [];
  for (const doc of documents) {
    const received = doc.type === "Acceptance" && (doc.status === "Approved" || doc.status === "Posted");
    const sold = doc.type === "Invoice" && doc.status === "Posted";
    if (!received && !sold) continue;
    for (const line of doc.document_lines ?? []) {
      if (!line.item) continue;
      const quantity = scaledQuantity(line.quantity);
      let unitCost: bigint | null = null;
      if (received && doc.currency === "PKR") unitCost = BigInt(line.rate) * quantityScale;
      if (received && doc.currency !== "PKR" && /^\d+(\.\d{1,6})?$/.test(doc.data.rate ?? "")) {
        const rate = scaledQuantity(doc.data.rate!);
        if (rate > 0n) unitCost = BigInt(line.rate) * rate;
      }
      entries.push({ item: line.item, date: doc.date, created: doc.created, id: `${doc.id}:${line.position}`, quantity: received ? quantity : -quantity, unitCost });
    }
  }
  for (const adjustment of adjustments) {
    entries.push({ ...adjustment, created: "", quantity: scaledQuantity(adjustment.quantity), unitCost: adjustment.unit_cost == null ? null : BigInt(adjustment.unit_cost) * quantityScale });
  }
  // When dates match, count incoming units before outgoing units, then use a stable tie-break.
  return entries.sort((a, b) => a.date.localeCompare(b.date) || Number(b.quantity > 0n) - Number(a.quantity > 0n)
    || (a.created ?? "").localeCompare(b.created ?? "") || a.id.localeCompare(b.id));
}

/** Value remaining layers at recorded acquisition cost. Value is null when a remaining layer has no cost or stock is short. */
export function stockBalances(items: Item[], documents: Doc[], adjustments: StockAdjustment[] = []) {
  const layers = new Map(items.filter(({ type }) => type === "stock").map(({ id }) => [id, { lots: [] as Lot[], head: 0, short: 0n, quantity: 0n }]));
  for (const movement of movements(documents, adjustments)) {
    const stock = layers.get(movement.item);
    if (!stock) continue;
    stock.quantity += movement.quantity;
    if (movement.quantity > 0n) {
      const covered = movement.quantity < stock.short ? movement.quantity : stock.short;
      stock.short -= covered;
      const remaining = movement.quantity - covered;
      if (remaining) stock.lots.push({ quantity: remaining, unitCost: movement.unitCost });
      continue;
    }
    let needed = -movement.quantity;
    while (needed > 0n && stock.head < stock.lots.length) {
      const lot = stock.lots[stock.head];
      const taken = needed < lot.quantity ? needed : lot.quantity;
      lot.quantity -= taken;
      needed -= taken;
      if (!lot.quantity) stock.head++;
    }
    stock.short += needed;
  }

  const balances = new Map<string, StockBalance>();
  const scaleSquared = quantityScale * quantityScale;
  for (const [id, { lots, head, short, quantity }] of layers) {
    const remaining = lots.slice(head);
    const value = short || remaining.some((lot) => lot.unitCost === null)
      ? null
      : (remaining.reduce((sum, lot) => sum + lot.quantity * lot.unitCost!, 0n) + scaleSquared / 2n) / scaleSquared;
    balances.set(id, { quantity, value });
  }
  return balances;
}

export function stockOnHand(items: Item[], documents: Doc[], adjustments: StockAdjustment[] = []) {
  return new Map([...stockBalances(items, documents, adjustments)].map(([id, { quantity }]) => [id, quantity]));
}

/** Outstanding order value in the order currency, using accepted receipts only. */
export function openPurchaseOrders(documents: Doc[]) {
  const receipts = new Map<string, Map<string, bigint>>();
  for (const doc of documents) {
    if (doc.type !== "Acceptance" || !["Approved", "Posted"].includes(doc.status) || !doc.data.related) continue;
    const currencies = receipts.get(doc.data.related) ?? new Map<string, bigint>();
    currencies.set(doc.currency, (currencies.get(doc.currency) ?? 0n) + BigInt(doc.amount));
    receipts.set(doc.data.related, currencies);
  }
  return documents.flatMap((order) => {
    if (order.type !== "Order" || !["Approved", "Posted"].includes(order.status)) return [];
    const remaining = BigInt(order.amount) - (receipts.get(order.id)?.get(order.currency) ?? 0n);
    return remaining > 0n ? [{ order, remaining: Number(remaining) }] : [];
  });
}
