/**
 * Date normalisation and reporting-period resolution.
 *
 * All comparisons are done on `YYYY-MM-DD` calendar-date strings, which sort
 * lexicographically in chronological order and carry no timezone, so a CSV
 * date of `2025-10-27` is always October 27 regardless of the server's zone.
 * `Date` objects and ISO datetimes are converted to a calendar date in the
 * store timezone (`options.timeZone`, default `UTC`).
 */
import { AnalyticsError } from "./errors";
import type {
  AnalyticsOptions,
  CalendarDate,
  DateField,
  DateInput,
  OrderLineItem,
  ReportingPeriod,
  StoreDataset,
} from "./types";

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_DATETIME = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/;

export const DEFAULT_TIME_ZONE = "UTC";

function isValidCalendarParts(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1) return false;
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return d <= daysInMonth;
}

/** Returns true for a real calendar date in `YYYY-MM-DD` form (rejects e.g. `2025-02-30`). */
export function isCalendarDate(value: string): boolean {
  const m = DATE_ONLY.exec(value);
  return m !== null && isValidCalendarParts(Number(m[1]), Number(m[2]), Number(m[3]));
}

/** Calendar date of an instant in the given IANA timezone. */
export function dateToCalendarDate(date: Date, timeZone: string = DEFAULT_TIME_ZONE): CalendarDate {
  if (Number.isNaN(date.getTime())) {
    throw new AnalyticsError("INVALID_DATE", "Invalid Date object");
  }
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);
  } catch {
    throw new AnalyticsError("INVALID_TIME_ZONE", `Unknown time zone: ${timeZone}`);
  }
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/**
 * Normalises a value to a calendar date, or returns `null` when it is
 * missing or malformed. Accepts `YYYY-MM-DD`, ISO datetimes with an explicit
 * offset (converted into `timeZone`), and `Date` objects.
 */
export function toCalendarDate(
  value: DateInput | null | undefined,
  timeZone: string = DEFAULT_TIME_ZONE,
): CalendarDate | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : dateToCalendarDate(value, timeZone);
  }
  const trimmed = value.trim();
  if (trimmed === "") return null;
  if (DATE_ONLY.test(trimmed)) return isCalendarDate(trimmed) ? trimmed : null;
  if (ISO_DATETIME.test(trimmed)) {
    if (!isCalendarDate(trimmed.slice(0, 10))) return null;
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : dateToCalendarDate(parsed, timeZone);
  }
  return null;
}

/** Like `toCalendarDate` but throws an `AnalyticsError` for missing or malformed input. */
export function requireCalendarDate(
  value: DateInput | null | undefined,
  label: string,
  timeZone: string = DEFAULT_TIME_ZONE,
): CalendarDate {
  if (value === null || value === undefined || (typeof value === "string" && value.trim() === "")) {
    throw new AnalyticsError("MISSING_DATE", `${label} is required`);
  }
  const result = toCalendarDate(value, timeZone);
  if (result === null) {
    throw new AnalyticsError(
      "INVALID_DATE",
      `${label} is not a valid date: ${String(value)} (expected YYYY-MM-DD)`,
    );
  }
  return result;
}

/** `YYYY-MM` for a calendar date. */
export function toMonthKey(date: CalendarDate): string {
  return date.slice(0, 7);
}

/** Inclusive range check on calendar dates. */
export function isWithinRange(date: CalendarDate, start: CalendarDate, end: CalendarDate): boolean {
  return date >= start && date <= end;
}

function addDays(date: CalendarDate, days: number): CalendarDate {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Today's calendar date (or `asOf`'s) in the store timezone. */
export function resolveCutoffDate(options: AnalyticsOptions = {}): CalendarDate {
  const timeZone = options.timeZone ?? DEFAULT_TIME_ZONE;
  return requireCalendarDate(options.asOf ?? new Date(), "asOf", timeZone);
}

export interface ResolvedRange {
  requestedStartDate: CalendarDate;
  requestedEndDate: CalendarDate;
  startDate: CalendarDate;
  endDate: CalendarDate;
  cutoffDate: CalendarDate;
  isTruncated: boolean;
}

/**
 * Validates a requested range and caps its end at the reporting cutoff so
 * future dates are never reported. Throws when either date is missing or
 * malformed, or when start is after end.
 *
 * If the whole range lies after the cutoff, `endDate` ends up before
 * `startDate` and the range simply matches no records.
 */
export function resolveDateRange(
  startDate: DateInput,
  endDate: DateInput,
  options: AnalyticsOptions = {},
): ResolvedRange {
  const timeZone = options.timeZone ?? DEFAULT_TIME_ZONE;
  const start = requireCalendarDate(startDate, "startDate", timeZone);
  const end = requireCalendarDate(endDate, "endDate", timeZone);
  if (start > end) {
    throw new AnalyticsError(
      "INVALID_DATE_RANGE",
      `startDate (${start}) must not be later than endDate (${end})`,
    );
  }
  const cutoffDate = resolveCutoffDate(options);
  const effectiveEnd = end > cutoffDate ? cutoffDate : end;
  return {
    requestedStartDate: start,
    requestedEndDate: end,
    startDate: start,
    endDate: effectiveEnd,
    cutoffDate,
    isTruncated: effectiveEnd !== end,
  };
}

/** The date column a record is filtered on for a given metric family. */
export function getRecordDate(record: OrderLineItem, field: DateField): CalendarDate | null {
  return field === "order_date" ? record.orderDate : record.returnDate;
}

export interface FilteredRecords {
  records: OrderLineItem[];
  period: ReportingPeriod;
}

/**
 * Filters records on one date column (inclusive on both ends) and returns
 * the reporting period actually applied.
 *
 * `eligible` limits which records are considered at all (e.g. only
 * `returned === true` lines for return metrics), so `recordsMissingDate`
 * only counts relevant records with no usable date.
 */
export function filterByDateField(
  data: StoreDataset,
  field: DateField,
  startDate: DateInput,
  endDate: DateInput,
  options: AnalyticsOptions = {},
  eligible: (record: OrderLineItem) => boolean = () => true,
): FilteredRecords {
  if (!Array.isArray(data)) {
    throw new AnalyticsError("INVALID_DATASET", "data must be an array of OrderLineItem records");
  }
  const range = resolveDateRange(startDate, endDate, options);
  const records: OrderLineItem[] = [];
  let recordsMissingDate = 0;
  let latestRecordDate: CalendarDate | null = null;

  for (const record of data) {
    if (!eligible(record)) continue;
    const date = getRecordDate(record, field);
    if (date === null) {
      recordsMissingDate += 1;
      continue;
    }
    if (!isWithinRange(date, range.startDate, range.endDate)) continue;
    records.push(record);
    if (latestRecordDate === null || date > latestRecordDate) latestRecordDate = date;
  }

  return {
    records,
    period: {
      dateField: field,
      requestedStartDate: range.requestedStartDate,
      requestedEndDate: range.requestedEndDate,
      startDate: range.startDate,
      endDate: range.endDate,
      cutoffDate: range.cutoffDate,
      isTruncated: range.isTruncated,
      latestRecordDate,
      recordsMissingDate,
    },
  };
}

export interface DateRange {
  startDate: CalendarDate;
  endDate: CalendarDate;
}

/**
 * Month-to-date range: the first day of the cutoff's month through the
 * cutoff itself. Never extends to the last calendar day of an incomplete
 * month (e.g. asOf 2025-10-27 → 2025-10-01..2025-10-27).
 */
export function getMonthToDateRange(options: AnalyticsOptions = {}): DateRange {
  const cutoff = resolveCutoffDate(options);
  return { startDate: `${toMonthKey(cutoff)}-01`, endDate: cutoff };
}

/**
 * The previous full Monday–Sunday week before the cutoff's week
 * (e.g. asOf Monday 2025-10-27 → 2025-10-20..2025-10-26).
 */
export function getPreviousWeekRange(options: AnalyticsOptions = {}): DateRange {
  const cutoff = resolveCutoffDate(options);
  const [y, m, d] = cutoff.split("-").map(Number);
  const isoDay = new Date(Date.UTC(y, m - 1, d)).getUTCDay() || 7; // Mon=1..Sun=7
  const thisMonday = addDays(cutoff, 1 - isoDay);
  return { startDate: addDays(thisMonday, -7), endDate: addDays(thisMonday, -1) };
}

/** The last `days` days ending on the cutoff, inclusive (days=7 → cutoff-6..cutoff). */
export function getTrailingDaysRange(days: number, options: AnalyticsOptions = {}): DateRange {
  if (!Number.isInteger(days) || days < 1) {
    throw new AnalyticsError("INVALID_ARGUMENT", "days must be a positive integer");
  }
  const cutoff = resolveCutoffDate(options);
  return { startDate: addDays(cutoff, -(days - 1)), endDate: cutoff };
}

/** Earliest and latest valid value of a date column in the dataset, or null when there are none. */
export function getDatasetDateBounds(
  data: StoreDataset,
  field: DateField = "order_date",
): DateRange | null {
  let min: CalendarDate | null = null;
  let max: CalendarDate | null = null;
  for (const record of data) {
    const date = getRecordDate(record, field);
    if (date === null) continue;
    if (min === null || date < min) min = date;
    if (max === null || date > max) max = date;
  }
  return min === null || max === null ? null : { startDate: min, endDate: max };
}
