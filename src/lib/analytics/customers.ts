/**
 * Customer insights. Filters on `order_date`.
 *
 * Two different ideas of "returning" are kept apart on purpose:
 *
 * 1. **Flagged returning** — `is_repeat_customer = true` on an order. The
 *    store sets this from the customer's full purchase history, which may
 *    include orders that are *not* in this dataset. It answers "was this a
 *    returning customer at the time of the order?".
 * 2. **Repeat purchaser in the period** — the customer placed 2+ distinct
 *    orders inside the reporting period. This is observed directly from the
 *    data and drives the repeat purchase rate.
 *
 * A customer can be flagged returning with only one order in the data (their
 * earlier orders pre-date the export), and a customer can be "new" on their
 * first order and flagged returning on their second. Missing history is never
 * inferred: a missing flag is reported as `unknown`.
 */
import { filterByDateField } from "./date-utils";
import { centsToAmount, safeRatio } from "./money";
import { compareStrings, firstNonNull, groupBy, groupByOrder, sumLineTotals } from "./shared";
import type { AnalyticsOptions, CalendarDate, DateInput, MetricResult, OrderLineItem, StoreDataset } from "./types";

export interface UniqueCustomersResult extends MetricResult {
  /** Distinct non-empty `customer_id` values. */
  uniqueCustomers: number;
  /** Orders with no `customer_id`; they cannot be attributed and are not counted as customers. */
  ordersWithoutCustomer: number;
}

export interface NewVsReturningResult extends MetricResult {
  uniqueCustomers: number;
  /** Customers whose first order in the period has `is_repeat_customer = false`. */
  newCustomers: number;
  /** Customers whose first order in the period has `is_repeat_customer = true` (they bought before the period). */
  returningCustomers: number;
  /** Customers whose first order in the period has no usable flag. */
  unknownCustomers: number;
  /** Customers with `is_repeat_customer = true` on at least one order in the period. Includes new customers who came back within the period. */
  customersWithReturningOrder: number;
  /** Orders by flag value. */
  newCustomerOrders: number;
  returningCustomerOrders: number;
  unknownFlagOrders: number;
}

export interface RepeatPurchaseRateResult extends MetricResult {
  uniqueCustomers: number;
  /** Customers with 2+ distinct orders in the period. */
  repeatPurchasers: number;
  /** repeatPurchasers / uniqueCustomers (0–1, 4 dp). Null when there are no customers. */
  repeatPurchaseRate: number | null;
  /** The customers counted as repeat purchasers, with their order ids. */
  repeatPurchaserDetails: { customerId: string; orderIds: string[] }[];
}

export interface ReturningCustomerRevenueResult extends MetricResult {
  totalRevenue: number;
  /** Revenue from orders flagged `is_repeat_customer = true`. */
  returningCustomerRevenue: number;
  /** Revenue from orders flagged `false`. */
  newCustomerRevenue: number;
  /** Revenue from orders with no usable flag. */
  unknownFlagRevenue: number;
  /** returningCustomerRevenue / totalRevenue (0–1, 4 dp). */
  returningCustomerRevenueShare: number | null;
  /** Revenue from customers with 2+ orders in the period (all their in-period orders). */
  repeatPurchaserRevenue: number;
}

export interface CustomerInsightsResult extends MetricResult {
  uniqueCustomers: number;
  ordersWithoutCustomer: number;
  newCustomers: number;
  returningCustomers: number;
  unknownCustomers: number;
  customersWithReturningOrder: number;
  repeatPurchasers: number;
  repeatPurchaseRate: number | null;
  totalRevenue: number;
  returningCustomerRevenue: number;
  newCustomerRevenue: number;
  unknownFlagRevenue: number;
  returningCustomerRevenueShare: number | null;
  repeatPurchaserRevenue: number;
}

interface OrderSummary {
  orderId: string;
  orderDate: CalendarDate;
  customerId: string | null;
  isRepeatCustomer: boolean | null;
  revenueCents: number;
}

function summariseOrders(records: OrderLineItem[]): OrderSummary[] {
  return [...groupByOrder(records)]
    .map(([orderId, lines]) => ({
      orderId,
      // All lines are in the period; the earliest date represents the order.
      orderDate: lines.map((l) => l.orderDate as CalendarDate).sort(compareStrings)[0],
      customerId: firstNonNull(lines, (l) => l.customerId),
      isRepeatCustomer: firstNonNull(lines, (l) => l.isRepeatCustomer),
      revenueCents: sumLineTotals(lines).cents,
    }))
    .sort((a, b) => compareStrings(a.orderDate, b.orderDate) || compareStrings(a.orderId, b.orderId));
}

function computeInsights(orders: OrderSummary[]): Omit<CustomerInsightsResult, "period"> & {
  newCustomerOrders: number;
  returningCustomerOrders: number;
  unknownFlagOrders: number;
  repeatPurchaserDetails: { customerId: string; orderIds: string[] }[];
} {
  const attributed = orders.filter((o) => o.customerId !== null);
  const byCustomer = groupBy(attributed, (o) => o.customerId as string); // orders already chronological

  let newCustomers = 0;
  let returningCustomers = 0;
  let unknownCustomers = 0;
  let customersWithReturningOrder = 0;
  let repeatPurchaserCents = 0;
  const repeatPurchaserDetails: { customerId: string; orderIds: string[] }[] = [];

  for (const [customerId, custOrders] of byCustomer) {
    const firstFlag = custOrders[0].isRepeatCustomer;
    if (firstFlag === true) returningCustomers += 1;
    else if (firstFlag === false) newCustomers += 1;
    else unknownCustomers += 1;
    if (custOrders.some((o) => o.isRepeatCustomer === true)) customersWithReturningOrder += 1;
    if (custOrders.length >= 2) {
      repeatPurchaserDetails.push({ customerId, orderIds: custOrders.map((o) => o.orderId) });
      repeatPurchaserCents += custOrders.reduce((s, o) => s + o.revenueCents, 0);
    }
  }
  repeatPurchaserDetails.sort((a, b) => compareStrings(a.customerId, b.customerId));

  let totalCents = 0;
  let returningCents = 0;
  let newCents = 0;
  let unknownCents = 0;
  let newCustomerOrders = 0;
  let returningCustomerOrders = 0;
  let unknownFlagOrders = 0;
  for (const o of orders) {
    totalCents += o.revenueCents;
    if (o.isRepeatCustomer === true) {
      returningCents += o.revenueCents;
      returningCustomerOrders += 1;
    } else if (o.isRepeatCustomer === false) {
      newCents += o.revenueCents;
      newCustomerOrders += 1;
    } else {
      unknownCents += o.revenueCents;
      unknownFlagOrders += 1;
    }
  }

  const uniqueCustomers = byCustomer.size;
  return {
    uniqueCustomers,
    ordersWithoutCustomer: orders.length - attributed.length,
    newCustomers,
    returningCustomers,
    unknownCustomers,
    customersWithReturningOrder,
    repeatPurchasers: repeatPurchaserDetails.length,
    repeatPurchaseRate: safeRatio(repeatPurchaserDetails.length, uniqueCustomers),
    repeatPurchaserDetails,
    totalRevenue: centsToAmount(totalCents),
    returningCustomerRevenue: centsToAmount(returningCents),
    newCustomerRevenue: centsToAmount(newCents),
    unknownFlagRevenue: centsToAmount(unknownCents),
    returningCustomerRevenueShare: safeRatio(returningCents, totalCents),
    repeatPurchaserRevenue: centsToAmount(repeatPurchaserCents),
    newCustomerOrders,
    returningCustomerOrders,
    unknownFlagOrders,
  };
}

function load(data: StoreDataset, startDate: DateInput, endDate: DateInput, options?: AnalyticsOptions) {
  const { records, period } = filterByDateField(data, "order_date", startDate, endDate, options);
  return { period, insights: computeInsights(summariseOrders(records)) };
}

/** Distinct customers who ordered in the period. */
export function getUniqueCustomers(
  data: StoreDataset,
  startDate: DateInput,
  endDate: DateInput,
  options?: AnalyticsOptions,
): UniqueCustomersResult {
  const { period, insights } = load(data, startDate, endDate, options);
  return { period, uniqueCustomers: insights.uniqueCustomers, ordersWithoutCustomer: insights.ordersWithoutCustomer };
}

/** New vs returning customers, classified by the flag on each customer's first order in the period. */
export function getNewVsReturningCustomers(
  data: StoreDataset,
  startDate: DateInput,
  endDate: DateInput,
  options?: AnalyticsOptions,
): NewVsReturningResult {
  const { period, insights: i } = load(data, startDate, endDate, options);
  return {
    period,
    uniqueCustomers: i.uniqueCustomers,
    newCustomers: i.newCustomers,
    returningCustomers: i.returningCustomers,
    unknownCustomers: i.unknownCustomers,
    customersWithReturningOrder: i.customersWithReturningOrder,
    newCustomerOrders: i.newCustomerOrders,
    returningCustomerOrders: i.returningCustomerOrders,
    unknownFlagOrders: i.unknownFlagOrders,
  };
}

/** Share of customers with 2+ distinct orders in the period. */
export function getRepeatPurchaseRate(
  data: StoreDataset,
  startDate: DateInput,
  endDate: DateInput,
  options?: AnalyticsOptions,
): RepeatPurchaseRateResult {
  const { period, insights: i } = load(data, startDate, endDate, options);
  return {
    period,
    uniqueCustomers: i.uniqueCustomers,
    repeatPurchasers: i.repeatPurchasers,
    repeatPurchaseRate: i.repeatPurchaseRate,
    repeatPurchaserDetails: i.repeatPurchaserDetails,
  };
}

/** Revenue split by the order's `is_repeat_customer` flag. Each order's revenue is counted exactly once. */
export function getRevenueFromReturningCustomers(
  data: StoreDataset,
  startDate: DateInput,
  endDate: DateInput,
  options?: AnalyticsOptions,
): ReturningCustomerRevenueResult {
  const { period, insights: i } = load(data, startDate, endDate, options);
  return {
    period,
    totalRevenue: i.totalRevenue,
    returningCustomerRevenue: i.returningCustomerRevenue,
    newCustomerRevenue: i.newCustomerRevenue,
    unknownFlagRevenue: i.unknownFlagRevenue,
    returningCustomerRevenueShare: i.returningCustomerRevenueShare,
    repeatPurchaserRevenue: i.repeatPurchaserRevenue,
  };
}

/** All customer metrics in one pass. */
export function getCustomerInsights(
  data: StoreDataset,
  startDate: DateInput,
  endDate: DateInput,
  options?: AnalyticsOptions,
): CustomerInsightsResult {
  const { period, insights: i } = load(data, startDate, endDate, options);
  return {
    period,
    uniqueCustomers: i.uniqueCustomers,
    ordersWithoutCustomer: i.ordersWithoutCustomer,
    newCustomers: i.newCustomers,
    returningCustomers: i.returningCustomers,
    unknownCustomers: i.unknownCustomers,
    customersWithReturningOrder: i.customersWithReturningOrder,
    repeatPurchasers: i.repeatPurchasers,
    repeatPurchaseRate: i.repeatPurchaseRate,
    totalRevenue: i.totalRevenue,
    returningCustomerRevenue: i.returningCustomerRevenue,
    newCustomerRevenue: i.newCustomerRevenue,
    unknownFlagRevenue: i.unknownFlagRevenue,
    returningCustomerRevenueShare: i.returningCustomerRevenueShare,
    repeatPurchaserRevenue: i.repeatPurchaserRevenue,
  };
}
