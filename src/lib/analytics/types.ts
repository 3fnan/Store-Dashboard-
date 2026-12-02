/**
 * Shared types for the store analytics engine.
 *
 * Money is stored internally as integer cents (`*Cents` fields) so that sums
 * are exact. Metric results expose money as currency units rounded to 2
 * decimal places (e.g. `3098.35`).
 */

/** A calendar date in `YYYY-MM-DD` form (no time, no timezone). */
export type CalendarDate = string;

/** Accepted date input for metric functions: a `YYYY-MM-DD` string, an ISO datetime string, or a `Date`. */
export type DateInput = string | Date;

/** Which dataset column a metric filters on. */
export type DateField = "order_date" | "return_date";

/** One parsed and normalised CSV line item. `null` means the value was missing or invalid in the source. */
export interface OrderLineItem {
  orderId: string;
  lineItemId: string;
  orderDate: CalendarDate | null;
  customerId: string | null;
  isRepeatCustomer: boolean | null;
  productId: string | null;
  productTitle: string | null;
  productCategory: string | null;
  variant: string | null;
  quantity: number | null;
  unitPriceCents: number | null;
  discountCents: number | null;
  lineTotalCents: number | null;
  salesChannel: string | null;
  fulfillmentStatus: string | null;
  returned: boolean | null;
  returnDate: CalendarDate | null;
  returnReason: string | null;
  refundCents: number | null;
}

/** The dataset every metric function receives. */
export type StoreDataset = readonly OrderLineItem[];

/** Optional, non-date settings shared by every metric function. */
export interface AnalyticsOptions {
  /**
   * The moment treated as "now" for the reporting cutoff. Dates after this
   * day (in `timeZone`) are never included. Defaults to the current time.
   */
  asOf?: DateInput;
  /**
   * IANA timezone of the store, used to turn `Date` objects and ISO
   * datetimes into calendar dates. Defaults to `"UTC"`.
   */
  timeZone?: string;
}

/** The period a metric was actually computed over. Returned with every result. */
export interface ReportingPeriod {
  /** Column the records were filtered on. */
  dateField: DateField;
  requestedStartDate: CalendarDate;
  requestedEndDate: CalendarDate;
  /** Effective inclusive start (same as requested). */
  startDate: CalendarDate;
  /** Effective inclusive end: the requested end, capped at the reporting cutoff (`asOf`). */
  endDate: CalendarDate;
  /** The reporting cutoff date ("today" in the store timezone, or `asOf`). */
  cutoffDate: CalendarDate;
  /** True when the requested end date was after the cutoff and was pulled back. */
  isTruncated: boolean;
  /** Latest `dateField` value present in the filtered records, or null when there are none. Data is available through this date. */
  latestRecordDate: CalendarDate | null;
  /** Records that could not be placed in any period because `dateField` is missing or invalid. They are excluded, never guessed. */
  recordsMissingDate: number;
}

/** A metric result always carries the period it covers. */
export interface MetricResult {
  period: ReportingPeriod;
}

export interface ParseIssue {
  /** 1-based CSV line number (header is line 1). */
  line: number;
  lineItemId: string | null;
  field: string;
  message: string;
  /** `dropped` means the row was not loaded at all. */
  severity: "warning" | "dropped";
}

export interface ParseResult {
  records: OrderLineItem[];
  issues: ParseIssue[];
}

/** Placeholder label used whenever a grouping value (product name, category, variant, reason, status) is missing. */
export const UNKNOWN_LABEL = "Unknown";
