/**
 * Sales performance. Filters on `order_date`.
 * Revenue = sum of `line_total` (already net of line discounts, before refunds).
 */
import { filterByDateField, toMonthKey } from "./date-utils";
import { centsToAmount } from "./money";
import { compareStrings, countDistinctOrders, groupBy, sumLineTotals } from "./shared";
import type { AnalyticsOptions, CalendarDate, DateInput, MetricResult, ReportingPeriod, StoreDataset } from "./types";

export interface TotalRevenueResult extends MetricResult {
  /** Sum of `line_total`. */
  totalRevenue: number;
  lineItemCount: number;
  orderCount: number;
  /** Line items in the period with no usable `line_total`; excluded from the sum, not treated as 0. */
  lineItemsMissingLineTotal: number;
}

export interface DailySales {
  date: CalendarDate;
  revenue: number;
  orderCount: number;
  lineItemCount: number;
}

export interface SalesByDayResult extends MetricResult {
  /** One entry per day that has at least one order, ascending. Days with no orders are omitted. */
  days: DailySales[];
}

export interface MonthlySales {
  /** `YYYY-MM` */
  month: string;
  revenue: number;
  orderCount: number;
  lineItemCount: number;
  /** First and last calendar days of this month covered by the reporting period. */
  coveredStartDate: CalendarDate;
  coveredEndDate: CalendarDate;
  /** True when the reporting period covers only part of this calendar month. */
  isPartialMonth: boolean;
}

export interface SalesByMonthResult extends MetricResult {
  /** One entry per calendar month with at least one order, ascending. */
  months: MonthlySales[];
}

export interface TotalDiscountsResult extends MetricResult {
  /** Sum of `discount_amount`. */
  totalDiscounts: number;
  discountedLineItemCount: number;
  lineItemsMissingDiscount: number;
}

export interface SalesPeak {
  /** `YYYY-MM-DD` for days, `YYYY-MM` for months. */
  key: string;
  revenue: number;
}

export interface SalesPeaksResult extends MetricResult {
  /** Among days with sales. Ties go to the earliest date. Null when there are no sales. */
  highestDay: SalesPeak | null;
  lowestDay: SalesPeak | null;
  /** Among months with sales. Ties go to the earliest month. */
  highestMonth: SalesPeak | null;
  lowestMonth: SalesPeak | null;
  /** True when the lowest/highest month is only partly inside the period (compare with care). */
  highestMonthIsPartial: boolean;
  lowestMonthIsPartial: boolean;
}

export interface SalesPerformanceResult extends MetricResult {
  totalRevenue: number;
  totalDiscounts: number;
  lineItemsMissingLineTotal: number;
  salesByDay: DailySales[];
  salesByMonth: MonthlySales[];
  peaks: Omit<SalesPeaksResult, "period">;
}

function lastDayOfMonth(month: string): CalendarDate {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

function buildDays(records: ReturnType<typeof filterByDateField>["records"]): DailySales[] {
  return [...groupBy(records, (r) => r.orderDate as CalendarDate)]
    .map(([date, lines]) => ({
      date,
      revenue: centsToAmount(sumLineTotals(lines).cents),
      orderCount: countDistinctOrders(lines),
      lineItemCount: lines.length,
    }))
    .sort((a, b) => compareStrings(a.date, b.date));
}

function buildMonths(records: ReturnType<typeof filterByDateField>["records"], period: ReportingPeriod): MonthlySales[] {
  return [...groupBy(records, (r) => toMonthKey(r.orderDate as CalendarDate))]
    .map(([month, lines]) => {
      const monthStart = `${month}-01`;
      const monthEnd = lastDayOfMonth(month);
      const coveredStartDate = period.startDate > monthStart ? period.startDate : monthStart;
      const coveredEndDate = period.endDate < monthEnd ? period.endDate : monthEnd;
      return {
        month,
        revenue: centsToAmount(sumLineTotals(lines).cents),
        orderCount: countDistinctOrders(lines),
        lineItemCount: lines.length,
        coveredStartDate,
        coveredEndDate,
        isPartialMonth: coveredStartDate !== monthStart || coveredEndDate !== monthEnd,
      };
    })
    .sort((a, b) => compareStrings(a.month, b.month));
}

function pickPeak<T extends { revenue: number }>(items: T[], highest: boolean): T | null {
  // items are sorted ascending by key, so strict comparison keeps the earliest on ties.
  let best: T | null = null;
  for (const item of items) {
    if (best === null || (highest ? item.revenue > best.revenue : item.revenue < best.revenue)) best = item;
  }
  return best;
}

/** Total sales revenue (sum of `line_total`) for orders placed in the period. */
export function getTotalRevenue(
  data: StoreDataset,
  startDate: DateInput,
  endDate: DateInput,
  options?: AnalyticsOptions,
): TotalRevenueResult {
  const { records, period } = filterByDateField(data, "order_date", startDate, endDate, options);
  const { cents, missing } = sumLineTotals(records);
  return {
    period,
    totalRevenue: centsToAmount(cents),
    lineItemCount: records.length,
    orderCount: countDistinctOrders(records),
    lineItemsMissingLineTotal: missing,
  };
}

/** Revenue grouped by `order_date`. */
export function getSalesByDay(
  data: StoreDataset,
  startDate: DateInput,
  endDate: DateInput,
  options?: AnalyticsOptions,
): SalesByDayResult {
  const { records, period } = filterByDateField(data, "order_date", startDate, endDate, options);
  return { period, days: buildDays(records) };
}

/** Revenue grouped by calendar month of `order_date`. */
export function getSalesByMonth(
  data: StoreDataset,
  startDate: DateInput,
  endDate: DateInput,
  options?: AnalyticsOptions,
): SalesByMonthResult {
  const { records, period } = filterByDateField(data, "order_date", startDate, endDate, options);
  return { period, months: buildMonths(records, period) };
}

/** Total of `discount_amount` for orders placed in the period. */
export function getTotalDiscounts(
  data: StoreDataset,
  startDate: DateInput,
  endDate: DateInput,
  options?: AnalyticsOptions,
): TotalDiscountsResult {
  const { records, period } = filterByDateField(data, "order_date", startDate, endDate, options);
  let cents = 0;
  let discounted = 0;
  let missing = 0;
  for (const r of records) {
    if (r.discountCents === null) missing += 1;
    else {
      cents += r.discountCents;
      if (r.discountCents > 0) discounted += 1;
    }
  }
  return { period, totalDiscounts: centsToAmount(cents), discountedLineItemCount: discounted, lineItemsMissingDiscount: missing };
}

/** Highest- and lowest-performing day and month by revenue. */
export function getSalesPeaks(
  data: StoreDataset,
  startDate: DateInput,
  endDate: DateInput,
  options?: AnalyticsOptions,
): SalesPeaksResult {
  const { records, period } = filterByDateField(data, "order_date", startDate, endDate, options);
  return { period, ...computePeaks(buildDays(records), buildMonths(records, period)) };
}

function computePeaks(days: DailySales[], months: MonthlySales[]): Omit<SalesPeaksResult, "period"> {
  const hd = pickPeak(days, true);
  const ld = pickPeak(days, false);
  const hm = pickPeak(months, true);
  const lm = pickPeak(months, false);
  return {
    highestDay: hd && { key: hd.date, revenue: hd.revenue },
    lowestDay: ld && { key: ld.date, revenue: ld.revenue },
    highestMonth: hm && { key: hm.month, revenue: hm.revenue },
    lowestMonth: lm && { key: lm.month, revenue: lm.revenue },
    highestMonthIsPartial: hm?.isPartialMonth ?? false,
    lowestMonthIsPartial: lm?.isPartialMonth ?? false,
  };
}

/** All sales metrics in one pass. */
export function getSalesPerformance(
  data: StoreDataset,
  startDate: DateInput,
  endDate: DateInput,
  options?: AnalyticsOptions,
): SalesPerformanceResult {
  const { records, period } = filterByDateField(data, "order_date", startDate, endDate, options);
  const { cents, missing } = sumLineTotals(records);
  let discountCents = 0;
  for (const r of records) discountCents += r.discountCents ?? 0;
  const salesByDay = buildDays(records);
  const salesByMonth = buildMonths(records, period);
  return {
    period,
    totalRevenue: centsToAmount(cents),
    totalDiscounts: centsToAmount(discountCents),
    lineItemsMissingLineTotal: missing,
    salesByDay,
    salesByMonth,
    peaks: computePeaks(salesByDay, salesByMonth),
  };
}
