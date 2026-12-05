/**
 * Returns & fulfillment.
 *
 * Return metrics filter on **`return_date`** — the day the return happened —
 * not `order_date`. "Returns last week" therefore means returns processed
 * last week, whatever week the goods were bought.
 *
 * Only lines with `returned = true` are returns. A returned order is a
 * distinct `order_id` with at least one returned line in the period, so two
 * returned lines from one order count as one returned order.
 *
 * Fulfillment status describes orders, so it filters on `order_date`.
 */
import { filterByDateField, isWithinRange } from "./date-utils";
import { centsToAmount, safeRatio } from "./money";
import { compareStrings, firstNonNull, groupBy, groupByOrder, sumQuantities } from "./shared";
import {
  UNKNOWN_LABEL,
  type AnalyticsOptions,
  type DateInput,
  type MetricResult,
  type OrderLineItem,
  type ReportingPeriod,
  type StoreDataset,
} from "./types";

const isReturned = (r: OrderLineItem) => r.returned === true;

export interface ReturnedOrdersResult extends MetricResult {
  /** Distinct orders with at least one line returned in the period. */
  returnedOrders: number;
  returnedLineItems: number;
  returnedUnits: number;
  /** Returned lines that have no usable `return_date` and so cannot be placed in any period (same as `period.recordsMissingDate`). */
  returnedLinesMissingReturnDate: number;
}

export interface TotalRefundsResult extends MetricResult {
  /** Sum of `refund_amount` for lines returned in the period. */
  totalRefunds: number;
  refundedLineItems: number;
  /** Returned lines in the period with no `refund_amount`; excluded from the sum, not treated as 0. */
  returnedLinesMissingRefund: number;
}

export interface ReturnRateResult extends MetricResult {
  /** Period for orders placed (`order_date`). `period` is the return period (`return_date`). */
  orderPeriod: ReportingPeriod;
  /** Distinct orders with a return processed in the period (by `return_date`). */
  returnedOrders: number;
  /** Distinct orders placed in the period (by `order_date`). */
  ordersPlaced: number;
  /**
   * Period return rate = returnedOrders / ordersPlaced (4 dp). Returns in the
   * period may belong to orders placed earlier, so this can exceed 1 on short
   * windows. Null when no orders were placed.
   */
  returnRate: number | null;
  /** Orders placed in the period that had a line returned on or before the period end. */
  ordersPlacedAndReturned: number;
  /** Cohort return rate = ordersPlacedAndReturned / ordersPlaced (0–1, 4 dp). */
  cohortReturnRate: number | null;
}

export interface ReturnReasonStats {
  /** `return_reason`, or `UNKNOWN_LABEL` when missing. */
  reason: string;
  returnedLineItems: number;
  /** Distinct orders with a line returned for this reason. One order returned for two reasons counts under both. */
  returnedOrders: number;
  returnedUnits: number;
  refundTotal: number;
  /** Share of returned line items (0–1, 4 dp). */
  share: number | null;
}

export interface ReturnsByReasonResult extends MetricResult {
  totalReturnedLineItems: number;
  /** Sorted by line count desc, then reason. */
  reasons: ReturnReasonStats[];
}

export interface ReturnedProductStats {
  /** `product_id`, or `UNKNOWN_LABEL` when missing. */
  productId: string;
  /** First non-empty `product_title` seen for this id, or `UNKNOWN_LABEL`. */
  productTitle: string;
  productCategory: string;
  returnedLineItems: number;
  /** Distinct orders with a line of this product returned in the period. */
  returnedOrders: number;
  returnedUnits: number;
  refundTotal: number;
  /** Share of all returned units in the period (0–1, 4 dp). */
  shareOfReturnedUnits: number | null;
}

export interface ReturnsByProductOptions extends AnalyticsOptions {
  /** Return only the first N products (after sorting). */
  limit?: number;
}

export interface ReturnsByProductResult extends MetricResult {
  totalReturnedUnits: number;
  /** Sorted by returned units desc, then returned orders desc, then productId. */
  products: ReturnedProductStats[];
}

export interface ReturnedLine {
  /** `product_title`, or `UNKNOWN_LABEL` when missing. */
  productTitle: string;
  /** The day the return happened (always set: lines without one cannot be placed in a period). */
  returnDate: string;
  /** `return_reason`, or `UNKNOWN_LABEL` when missing. */
  returnReason: string;
  /** Units on the returned line; null when the source quantity is missing. */
  quantity: number | null;
  /** `product_category`, or `UNKNOWN_LABEL` when missing. */
  productCategory: string;
}

export interface ReturnedLinesOptions extends AnalyticsOptions {
  /** Return only the first N lines (after sorting). `totalReturnedLines` still counts all of them. */
  limit?: number;
}

export interface ReturnedLinesResult extends MetricResult {
  /** All returned lines in the period, before `limit`. */
  totalReturnedLines: number;
  /** Newest return first, then product title. */
  lines: ReturnedLine[];
}

export interface StatusCount {
  /** Fulfillment status, `UNKNOWN_LABEL` when missing, or `"mixed"` (orders whose lines differ). */
  status: string;
  count: number;
  share: number | null;
}

export interface FulfillmentDistributionResult extends MetricResult {
  totalLineItems: number;
  totalOrders: number;
  /** Count of line items per status. */
  byLineItem: StatusCount[];
  /** Count of orders per status. An order whose lines have different statuses is `"mixed"`. */
  byOrder: StatusCount[];
}

export interface ReturnsSummaryResult extends MetricResult {
  orderPeriod: ReportingPeriod;
  returnedOrders: number;
  returnedLineItems: number;
  returnedUnits: number;
  totalRefunds: number;
  returnedLinesMissingRefund: number;
  ordersPlaced: number;
  returnRate: number | null;
  cohortReturnRate: number | null;
  reasons: ReturnReasonStats[];
  fulfillment: Omit<FulfillmentDistributionResult, "period">;
}

export const MIXED_STATUS = "mixed";

function filterReturns(data: StoreDataset, startDate: DateInput, endDate: DateInput, options?: AnalyticsOptions) {
  return filterByDateField(data, "return_date", startDate, endDate, options, isReturned);
}

function refundStats(records: OrderLineItem[]) {
  let cents = 0;
  let refunded = 0;
  let missing = 0;
  for (const r of records) {
    if (r.refundCents === null) missing += 1;
    else {
      cents += r.refundCents;
      refunded += 1;
    }
  }
  return { cents, refunded, missing };
}

function reasonStats(records: OrderLineItem[]): ReturnReasonStats[] {
  return [...groupBy(records, (r) => r.returnReason ?? UNKNOWN_LABEL)]
    .map(([reason, lines]) => ({
      reason,
      returnedLineItems: lines.length,
      returnedOrders: groupByOrder(lines).size,
      returnedUnits: sumQuantities(lines).units,
      refundTotal: centsToAmount(refundStats(lines).cents),
      share: safeRatio(lines.length, records.length),
    }))
    .sort((a, b) => b.returnedLineItems - a.returnedLineItems || compareStrings(a.reason, b.reason));
}

function rateStats(data: StoreDataset, startDate: DateInput, endDate: DateInput, options: AnalyticsOptions | undefined, returnedOrders: number) {
  const { records: placed, period: orderPeriod } = filterByDateField(data, "order_date", startDate, endDate, options);
  const placedOrders = groupByOrder(placed);
  let ordersPlacedAndReturned = 0;
  for (const lines of placedOrders.values()) {
    const returnedByEnd = lines.some(
      (l) => isReturned(l) && l.returnDate !== null && isWithinRange(l.returnDate, orderPeriod.startDate, orderPeriod.endDate),
    );
    if (returnedByEnd) ordersPlacedAndReturned += 1;
  }
  return {
    orderPeriod,
    ordersPlaced: placedOrders.size,
    returnRate: safeRatio(returnedOrders, placedOrders.size),
    ordersPlacedAndReturned,
    cohortReturnRate: safeRatio(ordersPlacedAndReturned, placedOrders.size),
  };
}

function fulfillmentStats(records: OrderLineItem[]): Omit<FulfillmentDistributionResult, "period"> {
  const status = (r: OrderLineItem) => r.fulfillmentStatus ?? UNKNOWN_LABEL;
  const toCounts = (map: Map<string, unknown[]>, total: number): StatusCount[] =>
    [...map]
      .map(([s, items]) => ({ status: s, count: items.length, share: safeRatio(items.length, total) }))
      .sort((a, b) => b.count - a.count || compareStrings(a.status, b.status));

  const orders = [...groupByOrder(records).values()];
  const orderStatuses = orders.map((lines) => {
    const statuses = new Set(lines.map(status));
    return statuses.size === 1 ? [...statuses][0] : MIXED_STATUS;
  });
  return {
    totalLineItems: records.length,
    totalOrders: orders.length,
    byLineItem: toCounts(groupBy(records, status), records.length),
    byOrder: toCounts(groupBy(orderStatuses, (s) => s), orders.length),
  };
}

/** Distinct orders with a return in the period (by `return_date`). */
export function getTotalReturnedOrders(
  data: StoreDataset,
  startDate: DateInput,
  endDate: DateInput,
  options?: AnalyticsOptions,
): ReturnedOrdersResult {
  const { records, period } = filterReturns(data, startDate, endDate, options);
  return {
    period,
    returnedOrders: groupByOrder(records).size,
    returnedLineItems: records.length,
    returnedUnits: sumQuantities(records).units,
    returnedLinesMissingReturnDate: period.recordsMissingDate,
  };
}

/** Sum of `refund_amount` for returns in the period (by `return_date`). */
export function getTotalRefunds(
  data: StoreDataset,
  startDate: DateInput,
  endDate: DateInput,
  options?: AnalyticsOptions,
): TotalRefundsResult {
  const { records, period } = filterReturns(data, startDate, endDate, options);
  const { cents, refunded, missing } = refundStats(records);
  return { period, totalRefunds: centsToAmount(cents), refundedLineItems: refunded, returnedLinesMissingRefund: missing };
}

/** Period and cohort return rates. */
export function getReturnRate(
  data: StoreDataset,
  startDate: DateInput,
  endDate: DateInput,
  options?: AnalyticsOptions,
): ReturnRateResult {
  const { records, period } = filterReturns(data, startDate, endDate, options);
  const returnedOrders = groupByOrder(records).size;
  return { period, returnedOrders, ...rateStats(data, startDate, endDate, options, returnedOrders) };
}

/** Returns grouped by `return_reason` (by `return_date`). */
export function getReturnsByReason(
  data: StoreDataset,
  startDate: DateInput,
  endDate: DateInput,
  options?: AnalyticsOptions,
): ReturnsByReasonResult {
  const { records, period } = filterReturns(data, startDate, endDate, options);
  return { period, totalReturnedLineItems: records.length, reasons: reasonStats(records) };
}

/** Returns grouped by product, most returned first (by `return_date`). */
export function getReturnsByProduct(
  data: StoreDataset,
  startDate: DateInput,
  endDate: DateInput,
  options?: ReturnsByProductOptions,
): ReturnsByProductResult {
  const { records, period } = filterReturns(data, startDate, endDate, options);
  const totalReturnedUnits = sumQuantities(records).units;
  const products = [...groupBy(records, (r) => r.productId ?? UNKNOWN_LABEL)]
    .map(([productId, lines]) => {
      const units = sumQuantities(lines).units;
      return {
        productId,
        productTitle: firstNonNull(lines, (l) => l.productTitle) ?? UNKNOWN_LABEL,
        productCategory: firstNonNull(lines, (l) => l.productCategory) ?? UNKNOWN_LABEL,
        returnedLineItems: lines.length,
        returnedOrders: groupByOrder(lines).size,
        returnedUnits: units,
        refundTotal: centsToAmount(refundStats(lines).cents),
        shareOfReturnedUnits: safeRatio(units, totalReturnedUnits),
      };
    })
    .sort(
      (a, b) =>
        b.returnedUnits - a.returnedUnits || b.returnedOrders - a.returnedOrders || compareStrings(a.productId, b.productId),
    );
  const limit = options?.limit;
  return { period, totalReturnedUnits, products: limit !== undefined && limit >= 0 ? products.slice(0, limit) : products };
}

/** Each returned line item in the period, newest return first (by `return_date`). */
export function getReturnedLines(
  data: StoreDataset,
  startDate: DateInput,
  endDate: DateInput,
  options?: ReturnedLinesOptions,
): ReturnedLinesResult {
  const { records, period } = filterReturns(data, startDate, endDate, options);
  const lines = records
    .map((r) => ({
      productTitle: r.productTitle ?? UNKNOWN_LABEL,
      // filterReturns only keeps lines with a usable return date.
      returnDate: r.returnDate as string,
      returnReason: r.returnReason ?? UNKNOWN_LABEL,
      quantity: r.quantity,
      productCategory: r.productCategory ?? UNKNOWN_LABEL,
    }))
    .sort((a, b) => compareStrings(b.returnDate, a.returnDate) || compareStrings(a.productTitle, b.productTitle));
  const limit = options?.limit;
  return { period, totalReturnedLines: lines.length, lines: limit !== undefined && limit >= 0 ? lines.slice(0, limit) : lines };
}

/** Fulfillment status distribution for orders placed in the period (by `order_date`). */
export function getFulfillmentStatusDistribution(
  data: StoreDataset,
  startDate: DateInput,
  endDate: DateInput,
  options?: AnalyticsOptions,
): FulfillmentDistributionResult {
  const { records, period } = filterByDateField(data, "order_date", startDate, endDate, options);
  return { period, ...fulfillmentStats(records) };
}

/** All return and fulfillment metrics. `period` is the return period; `orderPeriod` covers orders and fulfillment. */
export function getReturnsSummary(
  data: StoreDataset,
  startDate: DateInput,
  endDate: DateInput,
  options?: AnalyticsOptions,
): ReturnsSummaryResult {
  const { records, period } = filterReturns(data, startDate, endDate, options);
  const returnedOrders = groupByOrder(records).size;
  const rates = rateStats(data, startDate, endDate, options, returnedOrders);
  const { records: placed } = filterByDateField(data, "order_date", startDate, endDate, options);
  const refunds = refundStats(records);
  return {
    period,
    orderPeriod: rates.orderPeriod,
    returnedOrders,
    returnedLineItems: records.length,
    returnedUnits: sumQuantities(records).units,
    totalRefunds: centsToAmount(refunds.cents),
    returnedLinesMissingRefund: refunds.missing,
    ordersPlaced: rates.ordersPlaced,
    returnRate: rates.returnRate,
    cohortReturnRate: rates.cohortReturnRate,
    reasons: reasonStats(records),
    fulfillment: fulfillmentStats(placed),
  };
}
