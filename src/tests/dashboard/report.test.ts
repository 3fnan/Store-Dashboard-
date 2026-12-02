import { describe, expect, it } from "vitest";
import { AnalyticsError } from "@/lib/analytics";
import { loadStoreOrdersFromFile } from "@/lib/analytics/node";
import { buildDashboardReport, resolveReportRange } from "@/lib/dashboard/report";

const { records } = loadStoreOrdersFromFile();
const NOW = new Date("2026-12-02T12:00:00Z"); // real clock is well past the data
const resolve = (q: Parameters<typeof resolveReportRange>[1], env?: string, now = NOW) =>
  resolveReportRange(records, q, now, env, "UTC");

describe("resolveReportRange — choosing today", () => {
  it("uses the latest date in the data when the clock is past it", () => {
    const r = resolve({});
    expect(r).toMatchObject({ asOf: "2025-10-27", asOfSource: "dataset", dataThrough: "2025-10-27" });
  });

  it("prefers an explicit asOf, then the env value", () => {
    expect(resolve({ asOf: "2025-09-15" }, "2025-08-01")).toMatchObject({ asOf: "2025-09-15", asOfSource: "query" });
    expect(resolve({}, "2025-08-01")).toMatchObject({ asOf: "2025-08-01", asOfSource: "env" });
  });

  it("never lets asOf run past the real current date", () => {
    expect(resolve({ asOf: "2030-01-01" }).asOf).toBe("2026-12-02");
  });

  it("uses the real clock when the data runs up to today", () => {
    expect(resolve({}, undefined, new Date("2025-10-20T08:00:00Z"))).toMatchObject({ asOf: "2025-10-20", asOfSource: "clock" });
  });

  it("evaluates today in the requested timezone", () => {
    const lateEvening = new Date("2025-10-20T20:00:00Z"); // already Oct 21 in India
    expect(resolve({ tz: "Asia/Kolkata" }, undefined, lateEvening).asOf).toBe("2025-10-21");
  });
});

describe("resolveReportRange — presets", () => {
  it.each([
    ["mtd", "2025-10-01", "2025-10-27"],
    ["last-week", "2025-10-20", "2025-10-26"],
    ["last7", "2025-10-21", "2025-10-27"],
    ["last30", "2025-09-28", "2025-10-27"],
    ["all", "2025-05-06", "2025-10-27"],
  ])("%s → %s .. %s", (preset, start, end) => {
    expect(resolve({ preset })).toMatchObject({ preset, startDate: start, endDate: end });
  });

  it("defaults to month to date", () => {
    expect(resolve({}).preset).toBe("mtd");
  });

  it("accepts a custom range, which overrides the preset", () => {
    expect(resolve({ preset: "all", start: "2025-09-01", end: "2025-09-30" })).toMatchObject({
      preset: "custom",
      startDate: "2025-09-01",
      endDate: "2025-09-30",
    });
  });

  it.each([
    [{ start: "2025-09-01" }, "MISSING_DATE"],
    [{ end: "2025-09-01" }, "MISSING_DATE"],
    [{ start: "2025-09-31", end: "2025-10-01" }, "INVALID_DATE"],
    [{ preset: "yesterday" }, "INVALID_ARGUMENT"],
    [{ tz: "Mars/Base" }, "INVALID_TIME_ZONE"],
    [{ asOf: "soon" }, "INVALID_DATE"],
  ])("rejects %j with %s", (q, code) => {
    expect(() => resolve(q)).toThrowError(expect.objectContaining({ code }));
    expect(() => resolve(q)).toThrow(AnalyticsError);
  });
});

describe("buildDashboardReport", () => {
  it("produces the validated month-to-date figures in every section", () => {
    const r = buildDashboardReport(records, resolve({ preset: "mtd" }));
    expect(r.sales.totalRevenue).toBe(2261.25);
    expect(r.orders.totalOrders).toBe(13);
    expect(r.customers.uniqueCustomers).toBe(12);
    expect(r.returns.returnedOrders).toBe(6);
    expect(r.returns.period.dateField).toBe("return_date");
    expect(r.products.bestSellers.products.length).toBeLessThanOrEqual(10);
  });

  it("rejects a custom range with start after end", () => {
    expect(() => buildDashboardReport(records, resolve({ start: "2025-10-10", end: "2025-10-01" }))).toThrowError(
      expect.objectContaining({ code: "INVALID_DATE_RANGE" }),
    );
  });

  it("is JSON-serialisable without loss", () => {
    const r = buildDashboardReport(records, resolve({ preset: "all" }));
    expect(JSON.parse(JSON.stringify(r))).toEqual(r);
  });
});
