import { describe, expect, it } from "vitest";
import {
  AnalyticsError,
  filterByDateField,
  getDatasetDateBounds,
  getMonthToDateRange,
  getPreviousWeekRange,
  getTotalRevenue,
  getTrailingDaysRange,
  isCalendarDate,
  resolveDateRange,
  toCalendarDate,
} from "@/lib/analytics";
import { AS_OF, line } from "./helpers";

describe("toCalendarDate", () => {
  it("accepts valid YYYY-MM-DD and rejects impossible dates", () => {
    expect(toCalendarDate("2025-10-27")).toBe("2025-10-27");
    expect(toCalendarDate(" 2024-02-29 ")).toBe("2024-02-29");
    expect(toCalendarDate("2025-02-29")).toBeNull();
    expect(toCalendarDate("2025-13-01")).toBeNull();
    expect(isCalendarDate("2025-04-31")).toBe(false);
  });

  it("returns null for missing or malformed values", () => {
    for (const bad of [null, undefined, "", "   ", "27/10/2025", "Oct 27 2025", "2025-10-27x", "20251027"]) {
      expect(toCalendarDate(bad as string | null | undefined)).toBeNull();
    }
    expect(toCalendarDate(new Date("not a date"))).toBeNull();
  });

  it("converts instants into the store timezone, not the server timezone", () => {
    const instant = "2025-10-27T20:00:00Z"; // 01:30 on Oct 28 in India
    expect(toCalendarDate(instant, "UTC")).toBe("2025-10-27");
    expect(toCalendarDate(instant, "Asia/Kolkata")).toBe("2025-10-28");
    expect(toCalendarDate(new Date(instant), "America/Los_Angeles")).toBe("2025-10-27");
  });
});

describe("resolveDateRange", () => {
  it("treats both dates as required", () => {
    expect(() => resolveDateRange("", "2025-10-01", AS_OF)).toThrow(AnalyticsError);
    expect(() => resolveDateRange("2025-10-01", undefined as unknown as string, AS_OF)).toThrowError(/endDate is required/);
  });

  it("rejects malformed dates with INVALID_DATE", () => {
    try {
      resolveDateRange("2025-10-01", "2025-10-32", AS_OF);
      expect.unreachable();
    } catch (e) {
      expect((e as AnalyticsError).code).toBe("INVALID_DATE");
    }
  });

  it("rejects start after end with INVALID_DATE_RANGE", () => {
    expect(() => resolveDateRange("2025-10-10", "2025-10-01", AS_OF)).toThrowError(
      expect.objectContaining({ code: "INVALID_DATE_RANGE" }),
    );
  });

  it("allows a single-day range", () => {
    const r = resolveDateRange("2025-10-05", "2025-10-05", AS_OF);
    expect(r.startDate).toBe("2025-10-05");
    expect(r.endDate).toBe("2025-10-05");
  });

  it("caps the end date at the cutoff so future dates are never reported", () => {
    const r = resolveDateRange("2025-10-01", "2025-10-31", AS_OF);
    expect(r.endDate).toBe("2025-10-27");
    expect(r.requestedEndDate).toBe("2025-10-31");
    expect(r.isTruncated).toBe(true);
  });

  it("resolves the cutoff in the store timezone", () => {
    const r = resolveDateRange("2025-10-01", "2025-10-31", {
      asOf: new Date("2025-10-27T20:00:00Z"),
      timeZone: "Asia/Kolkata",
    });
    expect(r.cutoffDate).toBe("2025-10-28");
  });
});

describe("filterByDateField", () => {
  const data = [
    line({ orderDate: "2025-09-30" }),
    line({ orderDate: "2025-10-01" }),
    line({ orderDate: "2025-10-15" }),
    line({ orderDate: "2025-10-27" }),
    line({ orderDate: "2025-10-28" }),
    line({ orderDate: null }),
  ];

  it("includes both boundaries and excludes everything outside", () => {
    const { records } = filterByDateField(data, "order_date", "2025-10-01", "2025-10-27", AS_OF);
    expect(records.map((r) => r.orderDate)).toEqual(["2025-10-01", "2025-10-15", "2025-10-27"]);
  });

  it("excludes records after the cutoff even if requested (no future dates)", () => {
    const { records, period } = filterByDateField(data, "order_date", "2025-10-01", "2025-10-31", AS_OF);
    expect(records.map((r) => r.orderDate)).not.toContain("2025-10-28");
    expect(period.endDate).toBe("2025-10-27");
  });

  it("counts records with missing dates instead of guessing a date", () => {
    const { period } = filterByDateField(data, "order_date", "2025-01-01", "2025-12-31", AS_OF);
    expect(period.recordsMissingDate).toBe(1);
  });

  it("returns an empty result when the whole range is after the cutoff", () => {
    const { records, period } = filterByDateField(data, "order_date", "2025-11-01", "2025-11-30", AS_OF);
    expect(records).toEqual([]);
    expect(period.latestRecordDate).toBeNull();
  });

  it("reports the latest record date so callers know data runs through it", () => {
    const { period } = filterByDateField(data, "order_date", "2025-10-01", "2025-10-20", AS_OF);
    expect(period.latestRecordDate).toBe("2025-10-15");
  });

  it("handles an empty dataset", () => {
    const { records, period } = filterByDateField([], "order_date", "2025-10-01", "2025-10-27", AS_OF);
    expect(records).toEqual([]);
    expect(period.recordsMissingDate).toBe(0);
    expect(getTotalRevenue([], "2025-10-01", "2025-10-27", AS_OF).totalRevenue).toBe(0);
  });

  it("rejects a non-array dataset", () => {
    expect(() => filterByDateField(null as never, "order_date", "2025-10-01", "2025-10-02", AS_OF)).toThrowError(
      expect.objectContaining({ code: "INVALID_DATASET" }),
    );
  });

  it("uses the requested column (return_date is independent of order_date)", () => {
    const rows = [line({ orderDate: "2025-09-01", returned: true, returnDate: "2025-10-05" })];
    expect(filterByDateField(rows, "return_date", "2025-10-01", "2025-10-27", AS_OF).records).toHaveLength(1);
    expect(filterByDateField(rows, "order_date", "2025-10-01", "2025-10-27", AS_OF).records).toHaveLength(0);
  });
});

describe("range helpers", () => {
  it("month-to-date ends on today, not on the last day of the month", () => {
    expect(getMonthToDateRange(AS_OF)).toEqual({ startDate: "2025-10-01", endDate: "2025-10-27" });
  });

  it("previous week is the last full Monday–Sunday week", () => {
    expect(getPreviousWeekRange(AS_OF)).toEqual({ startDate: "2025-10-20", endDate: "2025-10-26" });
    expect(getPreviousWeekRange({ asOf: "2025-10-26" })).toEqual({ startDate: "2025-10-13", endDate: "2025-10-19" });
  });

  it("trailing N days is inclusive of today", () => {
    expect(getTrailingDaysRange(7, AS_OF)).toEqual({ startDate: "2025-10-21", endDate: "2025-10-27" });
    expect(() => getTrailingDaysRange(0, AS_OF)).toThrow(AnalyticsError);
  });

  it("finds dataset bounds per column", () => {
    const rows = [line({ orderDate: "2025-05-06" }), line({ orderDate: "2025-10-27", returned: true, returnDate: "2025-11-02" })];
    expect(getDatasetDateBounds(rows)).toEqual({ startDate: "2025-05-06", endDate: "2025-10-27" });
    expect(getDatasetDateBounds(rows, "return_date")).toEqual({ startDate: "2025-11-02", endDate: "2025-11-02" });
    expect(getDatasetDateBounds([])).toBeNull();
  });
});
