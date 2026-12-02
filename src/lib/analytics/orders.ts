/**
 * Order performance. Filters on `order_date`.
 * Orders are counted by distinct `order_id`, never by line item.
 */
import { filterByDateField, toMonthKey } from "./date-utils";
import { centsToAmount, safeRatio } from "./money";
import { compareStrings, groupBy, groupByOrder, sumLineTotals, sumQuantities } from "./shared";
import type { AnalyticsOptions, CalendarDate, DateInput, MetricResult, OrderLineItem, StoreDataset } from "./types";

export interface TotalOrdersResult extends MetricResult {
  /** Distinct `order_id` values. */
  totalOrders: number;
  lineItemCount: number;
}

export interface AverageOrderValueResult extends MetricResult {
  totalRevenue: number;
  totalOrders: number;
  /** totalRevenue / totalOrders, rounded to 2 dp. Null when there are no orders. */
  averageOrderValue: number | null;
  /** Orders with at least one line missing `line_total` (their revenue is understated). */
  ordersWithIncompleteRevenue: number;
}

export interface OrdersByPeriodEntry {
  /** `YYYY-MM-DD` (by day) or `YYYY-MM` (by month). */
  key: string;
  orderCount: number;
  revenue: number;
  averageOrderValue: number;
}

export interface OrdersByDayResult extends MetricResult {
  days: OrdersByPeriodEntry[];
}

export interface OrdersByMonthResult extends MetricResult {
  months: OrdersByPeriodEntry[];
}

export interface AverageItemsPerOrderResult extends MetricResult {
  /** Sum of `quantity`. */
  totalUnits: number;
  totalOrders: number;
  /** totalUnits / totalOrders, rounded to 4 dp. Null when there are no orders. */
  averageItemsPerOrder: number | null;
  /** Orders with at least one line missing `quantity` (their unit count is understated). */
  ordersWithMissingQuantity: number;
}

export interface OrderPerformanceResult extends MetricResult {
  totalOrders: number;
  totalRevenue: number;
  averageOrderValue: number | null;
  totalUnits: number;
  averageItemsPerOrder: number | null;
  ordersByDay: OrdersByPeriodEntry[];
  ordersByMonth: OrdersByPeriodEntry[];
}

/** Rounds in cents (half away from zero for positive values) to avoid float drift such as 135.875 → 135.87. */
function aov(revenueCents: number, orders: number): number | null {
  return orders === 0 ? null : Math.round(revenueCents / orders) / 100;
}

function ordersByKey(records: OrderLineItem[], key: (r: OrderLineItem) => string): OrdersByPeriodEntry[] {
  return [...groupBy(records, key)]
    .map(([k, lines]) => {
      const orderCount = groupByOrder(lines).size;
      const cents = sumLineTotals(lines).cents;
      return { key: k, orderCount, revenue: centsToAmount(cents), averageOrderValue: aov(cents, orderCount) as number };
    })
    .sort((a, b) => compareStrings(a.key, b.key));
}

const byDay = (r: OrderLineItem) => r.orderDate as CalendarDate;
const byMonth = (r: OrderLineItem) => toMonthKey(r.orderDate as CalendarDate);

/** Number of distinct orders placed in the period. */
export function getTotalOrders(
  data: StoreDataset,
  startDate: DateInput,
  endDate: DateInput,
  options?: AnalyticsOptions,
): TotalOrdersResult {
  const { records, period } = filterByDateField(data, "order_date", startDate, endDate, options);
  return { period, totalOrders: groupByOrder(records).size, lineItemCount: records.length };
}

/** AOV = total revenue / number of distinct orders. */
export function getAverageOrderValue(
  data: StoreDataset,
  startDate: DateInput,
  endDate: DateInput,
  options?: AnalyticsOptions,
): AverageOrderValueResult {
  const { records, period } = filterByDateField(data, "order_date", startDate, endDate, options);
  const orders = groupByOrder(records);
  const { cents } = sumLineTotals(records);
  let incomplete = 0;
  for (const lines of orders.values()) if (lines.some((l) => l.lineTotalCents === null)) incomplete += 1;
  return {
    period,
    totalRevenue: centsToAmount(cents),
    totalOrders: orders.size,
    averageOrderValue: aov(cents, orders.size),
    ordersWithIncompleteRevenue: incomplete,
  };
}

/** Distinct orders and revenue per `order_date`. */
export function getOrdersByDay(
  data: StoreDataset,
  startDate: DateInput,
  endDate: DateInput,
  options?: AnalyticsOptions,
): OrdersByDayResult {
  const { records, period } = filterByDateField(data, "order_date", startDate, endDate, options);
  return { period, days: ordersByKey(records, byDay) };
}

/** Distinct orders and revenue per calendar month. */
export function getOrdersByMonth(
  data: StoreDataset,
  startDate: DateInput,
  endDate: DateInput,
  options?: AnalyticsOptions,
): OrdersByMonthResult {
  const { records, period } = filterByDateField(data, "order_date", startDate, endDate, options);
  return { period, months: ordersByKey(records, byMonth) };
}

/** Average units per order: sum of `quantity` across lines / distinct orders. */
export function getAverageItemsPerOrder(
  data: StoreDataset,
  startDate: DateInput,
  endDate: DateInput,
  options?: AnalyticsOptions,
): AverageItemsPerOrderResult {
  const { records, period } = filterByDateField(data, "order_date", startDate, endDate, options);
  const orders = groupByOrder(records);
  const { units } = sumQuantities(records);
  let missing = 0;
  for (const lines of orders.values()) if (lines.some((l) => l.quantity === null)) missing += 1;
  return {
    period,
    totalUnits: units,
    totalOrders: orders.size,
    averageItemsPerOrder: safeRatio(units, orders.size),
    ordersWithMissingQuantity: missing,
  };
}

/** All order metrics in one pass. */
export function getOrderPerformance(
  data: StoreDataset,
  startDate: DateInput,
  endDate: DateInput,
  options?: AnalyticsOptions,
): OrderPerformanceResult {
  const { records, period } = filterByDateField(data, "order_date", startDate, endDate, options);
  const totalOrders = groupByOrder(records).size;
  const { cents } = sumLineTotals(records);
  const { units } = sumQuantities(records);
  return {
    period,
    totalOrders,
    totalRevenue: centsToAmount(cents),
    averageOrderValue: aov(cents, totalOrders),
    totalUnits: units,
    averageItemsPerOrder: safeRatio(units, totalOrders),
    ordersByDay: ordersByKey(records, byDay),
    ordersByMonth: ordersByKey(records, byMonth),
  };
}
