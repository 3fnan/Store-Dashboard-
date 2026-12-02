export type AnalyticsErrorCode =
  | "MISSING_DATE"
  | "INVALID_DATE"
  | "INVALID_DATE_RANGE"
  | "INVALID_TIME_ZONE"
  | "INVALID_DATASET"
  | "INVALID_ARGUMENT"
  | "INVALID_CSV";

/** Thrown for invalid input to the analytics engine (bad dates, bad ranges, unusable CSV). */
export class AnalyticsError extends Error {
  readonly code: AnalyticsErrorCode;

  constructor(code: AnalyticsErrorCode, message: string) {
    super(message);
    this.name = "AnalyticsError";
    this.code = code;
  }
}
