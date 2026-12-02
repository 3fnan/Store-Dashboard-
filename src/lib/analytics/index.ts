/**
 * Public API of the store analytics engine.
 *
 * Every metric function takes `(data, startDate, endDate, options?)`.
 * `startDate` and `endDate` are required and inclusive. This module has no
 * Node-only imports, so it can be used from Server Components, Route
 * Handlers, and client code. To read the CSV from disk on the server, use
 * `@/lib/analytics/node`.
 */
export * from "./types";
export { AnalyticsError, type AnalyticsErrorCode } from "./errors";
export {
  DEFAULT_TIME_ZONE,
  isCalendarDate,
  toCalendarDate,
  requireCalendarDate,
  resolveDateRange,
  resolveCutoffDate,
  filterByDateField,
  getMonthToDateRange,
  getPreviousWeekRange,
  getTrailingDaysRange,
  getDatasetDateBounds,
  type DateRange,
  type ResolvedRange,
  type FilteredRecords,
} from "./date-utils";
export { parseStoreOrdersCsv, parseCsvRows, REQUIRED_COLUMNS, OPTIONAL_COLUMNS, type ParseOptions } from "./csv";
export { centsToAmount, parseMoneyToCents } from "./money";
export * from "./sales";
export * from "./orders";
export * from "./products";
export * from "./customers";
export * from "./returns";
