/** Internal aggregation helpers shared by the metric modules (not part of the public API). */
import type { OrderLineItem } from "./types";

/** Groups line items by `order_id`, preserving first-seen order. */
export function groupByOrder(records: readonly OrderLineItem[]): Map<string, OrderLineItem[]> {
  const orders = new Map<string, OrderLineItem[]>();
  for (const r of records) {
    const lines = orders.get(r.orderId);
    if (lines) lines.push(r);
    else orders.set(r.orderId, [r]);
  }
  return orders;
}

/** Groups records by an arbitrary key, preserving first-seen order. */
export function groupBy<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const g = groups.get(k);
    if (g) g.push(item);
    else groups.set(k, [item]);
  }
  return groups;
}

/** Number of distinct order ids among the records. */
export function countDistinctOrders(records: readonly OrderLineItem[]): number {
  return new Set(records.map((r) => r.orderId)).size;
}

/** Sum of `lineTotalCents`, plus how many records had no line total. */
export function sumLineTotals(records: readonly OrderLineItem[]): { cents: number; missing: number } {
  let cents = 0;
  let missing = 0;
  for (const r of records) {
    if (r.lineTotalCents === null) missing += 1;
    else cents += r.lineTotalCents;
  }
  return { cents, missing };
}

/** Sum of `quantity`, plus how many records had no quantity. */
export function sumQuantities(records: readonly OrderLineItem[]): { units: number; missing: number } {
  let units = 0;
  let missing = 0;
  for (const r of records) {
    if (r.quantity === null) missing += 1;
    else units += r.quantity;
  }
  return { units, missing };
}

/** Deterministic comparison of strings for tie-breaks. */
export function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** First non-null value of a field across records (records are in dataset order). */
export function firstNonNull<T>(records: readonly OrderLineItem[], pick: (r: OrderLineItem) => T | null): T | null {
  for (const r of records) {
    const v = pick(r);
    if (v !== null) return v;
  }
  return null;
}
