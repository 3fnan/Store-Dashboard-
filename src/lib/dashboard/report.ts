/**
 * Dashboard report: resolves a reporting range from user input and runs every
 * analytics module over it. Shared by the dashboard page and the
 * `/api/analytics` route so both always show the same numbers.
 *
 * Pure (no I/O): pass in the dataset and "now".
 */
import {
  AnalyticsError,
  getBestSellingProducts,
  getCustomerInsights,
  getDatasetDateBounds,
  getMonthToDateRange,
  getNewVsReturningCustomers,
  getOrderPerformance,
  getPreviousWeekRange,
  getRevenueByCategory,
  getReturnsSummary,
  getSalesPerformance,
  getTrailingDaysRange,
  getVariantPerformance,
  requireCalendarDate,
  toCalendarDate,
  type AnalyticsOptions,
  type BestSellingProductsResult,
  type CalendarDate,
  type CustomerInsightsResult,
  type NewVsReturningResult,
  type OrderPerformanceResult,
  type ReturnsSummaryResult,
  type RevenueByCategoryResult,
  type SalesPerformanceResult,
  type StoreDataset,
  type VariantPerformanceResult,
} from "@/lib/analytics";

export const RANGE_PRESETS = ["mtd", "last-week", "last7", "last30", "all"] as const;
export type RangePreset = (typeof RANGE_PRESETS)[number];
export type ResolvedPreset = RangePreset | "custom";

export const PRESET_LABELS: Record<ResolvedPreset, string> = {
  mtd: "Month to date",
  "last-week": "Last week",
  last7: "Last 7 days",
  last30: "Last 30 days",
  all: "All time",
  custom: "Custom",
};

export const REPORT_SECTIONS = ["sales", "orders", "products", "customers", "returns"] as const;
export type ReportSection = (typeof REPORT_SECTIONS)[number];

/** Raw, untrusted user input (query string). */
export interface ReportQuery {
  preset?: string | null;
  start?: string | null;
  end?: string | null;
  asOf?: string | null;
  tz?: string | null;
}

export interface ResolvedReportRange {
  preset: ResolvedPreset;
  startDate: CalendarDate;
  endDate: CalendarDate;
  /** "Today" for the report. */
  asOf: CalendarDate;
  /** How `asOf` was chosen. */
  asOfSource: "query" | "env" | "dataset" | "clock";
  timeZone: string;
  /** Latest order or return date in the whole dataset (null if empty). */
  dataThrough: CalendarDate | null;
}

export interface DashboardReport {
  range: ResolvedReportRange;
  sales: SalesPerformanceResult;
  orders: OrderPerformanceResult;
  products: {
    bestSellers: BestSellingProductsResult;
    revenueByCategory: RevenueByCategoryResult;
    topVariants: VariantPerformanceResult;
  };
  customers: CustomerInsightsResult & Pick<NewVsReturningResult, "newCustomerOrders" | "returningCustomerOrders" | "unknownFlagOrders">;
  returns: ReturnsSummaryResult;
}

const isPreset = (v: string): v is RangePreset => (RANGE_PRESETS as readonly string[]).includes(v);

function clean(v: string | null | undefined): string | undefined {
  const t = v?.trim();
  return t ? t : undefined;
}

function latestDate(data: StoreDataset): CalendarDate | null {
  const o = getDatasetDateBounds(data, "order_date")?.endDate ?? null;
  const r = getDatasetDateBounds(data, "return_date")?.endDate ?? null;
  if (o === null) return r;
  if (r === null) return o;
  return o > r ? o : r;
}

/**
 * Picks "today" for the report, in priority order:
 * 1. `asOf` from the query,
 * 2. the `ANALYTICS_AS_OF` env value,
 * 3. the latest date in the dataset, when the real clock is past it (a
 *    historical export would otherwise show empty "month to date" views),
 * 4. the real clock.
 * The result never exceeds the real current date.
 */
export function resolveAsOf(
  data: StoreDataset,
  query: ReportQuery,
  now: Date,
  timeZone: string,
  envAsOf: string | undefined,
): { asOf: CalendarDate; source: ResolvedReportRange["asOfSource"] } {
  const today = toCalendarDate(now, timeZone);
  if (today === null) throw new AnalyticsError("INVALID_DATE", "Invalid current time");
  const cap = (d: CalendarDate) => (d > today ? today : d);

  const fromQuery = clean(query.asOf);
  if (fromQuery !== undefined) return { asOf: cap(requireCalendarDate(fromQuery, "asOf", timeZone)), source: "query" };
  const fromEnv = clean(envAsOf);
  if (fromEnv !== undefined) return { asOf: cap(requireCalendarDate(fromEnv, "ANALYTICS_AS_OF", timeZone)), source: "env" };
  const latest = latestDate(data);
  if (latest !== null && latest < today) return { asOf: latest, source: "dataset" };
  return { asOf: today, source: "clock" };
}

/** Turns query input into explicit start/end dates. Throws `AnalyticsError` on bad input. */
export function resolveReportRange(
  data: StoreDataset,
  query: ReportQuery,
  now: Date = new Date(),
  envAsOf: string | undefined = process.env.ANALYTICS_AS_OF,
  defaultTimeZone: string = process.env.ANALYTICS_TIME_ZONE ?? "UTC",
): ResolvedReportRange {
  const timeZone = clean(query.tz) ?? defaultTimeZone;
  // Validates the zone early (throws INVALID_TIME_ZONE).
  toCalendarDate(now, timeZone);
  const { asOf, source } = resolveAsOf(data, query, now, timeZone, envAsOf);
  const opts: AnalyticsOptions = { asOf, timeZone };
  const start = clean(query.start);
  const end = clean(query.end);
  const presetInput = clean(query.preset);
  const dataThrough = latestDate(data);

  if (start !== undefined || end !== undefined) {
    if (start === undefined || end === undefined) {
      throw new AnalyticsError("MISSING_DATE", "Both start and end are required for a custom range");
    }
    return {
      preset: "custom",
      startDate: requireCalendarDate(start, "start", timeZone),
      endDate: requireCalendarDate(end, "end", timeZone),
      asOf,
      asOfSource: source,
      timeZone,
      dataThrough,
    };
  }

  const preset = presetInput ?? "mtd";
  if (!isPreset(preset)) {
    throw new AnalyticsError("INVALID_ARGUMENT", `Unknown preset "${preset}". Use one of: ${RANGE_PRESETS.join(", ")}`);
  }
  let range: { startDate: CalendarDate; endDate: CalendarDate };
  switch (preset) {
    case "mtd":
      range = getMonthToDateRange(opts);
      break;
    case "last-week":
      range = getPreviousWeekRange(opts);
      break;
    case "last7":
      range = getTrailingDaysRange(7, opts);
      break;
    case "last30":
      range = getTrailingDaysRange(30, opts);
      break;
    case "all": {
      const first = getDatasetDateBounds(data, "order_date")?.startDate ?? asOf;
      range = { startDate: first < asOf ? first : asOf, endDate: asOf };
      break;
    }
  }
  return { preset, ...range, asOf, asOfSource: source, timeZone, dataThrough };
}

/** Runs every analytics module over the resolved range. */
export function buildDashboardReport(data: StoreDataset, range: ResolvedReportRange): DashboardReport {
  const opts: AnalyticsOptions = { asOf: range.asOf, timeZone: range.timeZone };
  const { startDate: s, endDate: e } = range;
  const nvr = getNewVsReturningCustomers(data, s, e, opts);
  return {
    range,
    sales: getSalesPerformance(data, s, e, opts),
    orders: getOrderPerformance(data, s, e, opts),
    products: {
      bestSellers: getBestSellingProducts(data, s, e, { ...opts, limit: 10 }),
      revenueByCategory: getRevenueByCategory(data, s, e, opts),
      topVariants: getVariantPerformance(data, s, e, { ...opts, limit: 10 }),
    },
    customers: {
      ...getCustomerInsights(data, s, e, opts),
      newCustomerOrders: nvr.newCustomerOrders,
      returningCustomerOrders: nvr.returningCustomerOrders,
      unknownFlagOrders: nvr.unknownFlagOrders,
    },
    returns: getReturnsSummary(data, s, e, opts),
  };
}
