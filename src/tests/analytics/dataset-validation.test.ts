/**
 * Runs every metric function against the real export
 * (src/data/store-orders.csv) and checks the results against values
 * computed independently by scripts/reference_metrics.py (Python stdlib,
 * Decimal arithmetic, no shared code). Re-run that script to re-derive any
 * number below.
 *
 * "Today" is pinned to 2025-10-27, the latest date in the export.
 */
import { describe, expect, it } from "vitest";
import * as a from "@/lib/analytics";
import { loadStoreOrdersFromFile } from "@/lib/analytics/node";

const { records: data, issues } = loadStoreOrdersFromFile();
const opts = { asOf: "2025-10-27" };
const FULL = ["2025-05-01", "2025-10-31"] as const; // end is truncated to 2025-10-27
const OCT = ["2025-10-01", "2025-10-31"] as const; // month to date
const LAST_WEEK = ["2025-10-20", "2025-10-26"] as const;
const SEP = ["2025-09-01", "2025-09-30"] as const;

describe("dataset integrity", () => {
  it("loads 28 line items, 20 orders and 18 customers with no parse issues", () => {
    expect(issues).toEqual([]);
    expect(data).toHaveLength(28);
    expect(new Set(data.map((r) => r.orderId)).size).toBe(20);
    expect(new Set(data.map((r) => r.customerId)).size).toBe(18);
    expect(a.getDatasetDateBounds(data)).toEqual({ startDate: "2025-05-06", endDate: "2025-10-27" });
  });
});

describe("full period (2025-05-01 → 2025-10-27)", () => {
  it("sales", () => {
    const s = a.getSalesPerformance(data, ...FULL, opts);
    expect(s.period).toMatchObject({ endDate: "2025-10-27", isTruncated: true, latestRecordDate: "2025-10-27" });
    expect(s.totalRevenue).toBe(3098.35);
    expect(s.totalDiscounts).toBe(117.65);
    expect(s.salesByDay).toHaveLength(20);
    expect(Object.fromEntries(s.salesByMonth.map((m) => [m.month, m.revenue]))).toEqual({
      "2025-05": 224,
      "2025-06": 162,
      "2025-07": 118,
      "2025-08": 102,
      "2025-09": 231.1,
      "2025-10": 2261.25,
    });
    expect(s.peaks.highestDay).toEqual({ key: "2025-10-02", revenue: 243 });
    expect(s.peaks.lowestDay).toEqual({ key: "2025-10-25", revenue: 72 });
    expect(s.peaks.highestMonth).toEqual({ key: "2025-10", revenue: 2261.25 });
    expect(s.peaks.highestMonthIsPartial).toBe(true);
    expect(s.peaks.lowestMonth).toEqual({ key: "2025-08", revenue: 102 });
  });

  it("orders", () => {
    const o = a.getOrderPerformance(data, ...FULL, opts);
    expect(o.totalOrders).toBe(20);
    expect(o.averageOrderValue).toBe(154.92);
    expect(o.totalUnits).toBe(33);
    expect(o.averageItemsPerOrder).toBe(1.65);
    expect(Object.fromEntries(o.ordersByMonth.map((m) => [m.key, m.orderCount]))).toEqual({
      "2025-05": 2,
      "2025-06": 1,
      "2025-07": 1,
      "2025-08": 1,
      "2025-09": 2,
      "2025-10": 13,
    });
  });

  it("products", () => {
    const best = a.getBestSellingProducts(data, ...FULL, opts).products;
    // Five products tie on 4 units; ties are ordered by revenue.
    expect(best.slice(0, 6).map((p) => [p.rank, p.productId, p.unitsSold])).toEqual([
      [1, "P-1001", 4],
      [1, "P-1002", 4],
      [1, "P-1008", 4],
      [1, "P-1006", 4],
      [1, "P-1010", 4],
      [6, "P-1004", 3],
    ]);
    const revenue = Object.fromEntries(a.getRevenueByProduct(data, ...FULL, opts).products.map((p) => [p.productId, p.revenue]));
    expect(revenue).toEqual({
      "P-1001": 854.1,
      "P-1002": 596.25,
      "P-1003": 188,
      "P-1004": 264,
      "P-1005": 186.2,
      "P-1006": 112,
      "P-1007": 55.8,
      "P-1008": 436.6,
      "P-1009": 222,
      "P-1010": 96,
      "P-1011": 87.4,
    });
    const cats = Object.fromEntries(a.getRevenueByCategory(data, ...FULL, opts).categories.map((c) => [c.category, c.revenue]));
    expect(cats).toEqual({ Outerwear: 1638.35, Bottoms: 658.6, Knitwear: 450.2, Accessories: 183.4, Tops: 167.8 });
    const variants = a.getVariantPerformance(data, ...FULL, opts).variants;
    expect(variants).toHaveLength(24);
    expect(variants.reduce((s, v) => s + v.unitsSold, 0)).toBe(33);
  });

  it("customers", () => {
    const c = a.getCustomerInsights(data, ...FULL, opts);
    expect(c).toMatchObject({
      uniqueCustomers: 18,
      newCustomers: 12,
      returningCustomers: 6,
      customersWithReturningOrder: 7,
      repeatPurchasers: 2,
      repeatPurchaseRate: 0.1111,
      returningCustomerRevenue: 1129.65,
      newCustomerRevenue: 1968.7,
    });
    expect(a.getRepeatPurchaseRate(data, ...FULL, opts).repeatPurchaserDetails.map((d) => d.customerId)).toEqual([
      "C-10233",
      "C-10642",
    ]);
  });

  it("returns and fulfillment", () => {
    const r = a.getReturnsSummary(data, ...FULL, opts);
    expect(r).toMatchObject({ returnedOrders: 8, returnedLineItems: 8, totalRefunds: 1116.94, returnRate: 0.4, cohortReturnRate: 0.4 });
    expect(Object.fromEntries(r.reasons.map((x) => [x.reason, [x.returnedLineItems, x.refundTotal]]))).toEqual({
      "Changed mind": [2, 202.79],
      Defective: [1, 219],
      "Not as pictured": [1, 94],
      "Too large": [2, 247],
      "Too small": [2, 354.15],
    });
    expect(Object.fromEntries(r.fulfillment.byOrder.map((s) => [s.status, s.count]))).toEqual({ fulfilled: 16, mixed: 2, unfulfilled: 2 });
    expect(Object.fromEntries(r.fulfillment.byLineItem.map((s) => [s.status, s.count]))).toEqual({
      fulfilled: 23,
      unfulfilled: 4,
      partially_fulfilled: 1,
    });
  });
});

describe("October month-to-date (today = 2025-10-27)", () => {
  it("never reports Oct 28–31", () => {
    const range = a.getMonthToDateRange(opts);
    expect(range).toEqual({ startDate: "2025-10-01", endDate: "2025-10-27" });
    expect(a.getTotalRevenue(data, ...OCT, opts).period.endDate).toBe("2025-10-27");
  });

  it("sales, orders, customers", () => {
    expect(a.getTotalRevenue(data, ...OCT, opts).totalRevenue).toBe(2261.25);
    expect(a.getTotalDiscounts(data, ...OCT, opts).totalDiscounts).toBe(83.75);
    const o = a.getOrderPerformance(data, ...OCT, opts);
    expect([o.totalOrders, o.averageOrderValue, o.averageItemsPerOrder]).toEqual([13, 173.94, 1.6923]);
    const c = a.getCustomerInsights(data, ...OCT, opts);
    expect(c).toMatchObject({ uniqueCustomers: 12, newCustomers: 8, returningCustomers: 4, repeatPurchasers: 1, returningCustomerRevenue: 722.55 });
  });

  it("returns are counted by return_date, so #2214 (ordered in September) is included", () => {
    const r = a.getReturnRate(data, ...OCT, opts);
    expect(r.returnedOrders).toBe(6);
    expect(r.ordersPlaced).toBe(13);
    expect(r.returnRate).toBe(0.4615);
    expect(r.cohortReturnRate).toBe(0.3846);
    expect(a.getTotalRefunds(data, ...OCT, opts).totalRefunds).toBe(994.94);
    const fulfillment = a.getFulfillmentStatusDistribution(data, ...OCT, opts);
    expect(Object.fromEntries(fulfillment.byOrder.map((s) => [s.status, s.count]))).toEqual({ fulfilled: 9, mixed: 2, unfulfilled: 2 });
  });
});

describe("last week (2025-10-20 → 2025-10-26)", () => {
  it("is resolved from today", () => {
    expect(a.getPreviousWeekRange(opts)).toEqual({ startDate: LAST_WEEK[0], endDate: LAST_WEEK[1] });
  });

  it("counts 4 returns by return_date — filtering by order_date would wrongly give 0", () => {
    const r = a.getTotalReturnedOrders(data, ...LAST_WEEK, opts);
    expect(r.returnedOrders).toBe(4);
    expect(a.getTotalRefunds(data, ...LAST_WEEK, opts).totalRefunds).toBe(792.15);
    const byOrderDate = data.filter(
      (d) => d.returned && d.orderDate !== null && d.orderDate >= LAST_WEEK[0] && d.orderDate <= LAST_WEEK[1] && d.returnDate! <= LAST_WEEK[1],
    );
    expect(byOrderDate).toHaveLength(0);
    const rate = a.getReturnRate(data, ...LAST_WEEK, opts);
    expect([rate.returnRate, rate.cohortReturnRate]).toEqual([1, 0]);
  });

  it("sales and orders", () => {
    expect(a.getTotalRevenue(data, ...LAST_WEEK, opts).totalRevenue).toBe(543.5);
    expect(a.getAverageOrderValue(data, ...LAST_WEEK, opts).averageOrderValue).toBe(135.88);
    expect(a.getSalesPeaks(data, ...LAST_WEEK, opts).highestDay).toEqual({ key: "2025-10-23", revenue: 238.5 });
  });
});

describe("September 2025", () => {
  it("matches the reference", () => {
    expect(a.getTotalRevenue(data, ...SEP, opts).totalRevenue).toBe(231.1);
    expect(a.getAverageOrderValue(data, ...SEP, opts).averageOrderValue).toBe(115.55);
    expect(a.getTotalReturnedOrders(data, ...SEP, opts).returnedOrders).toBe(1);
    expect(a.getTotalRefunds(data, ...SEP, opts).totalRefunds).toBe(28);
    expect(a.getNewVsReturningCustomers(data, ...SEP, opts)).toMatchObject({ newCustomers: 1, returningCustomers: 1 });
  });
});

describe("determinism", () => {
  it("returns identical results for identical input", () => {
    expect(a.getSalesPerformance(data, ...FULL, opts)).toEqual(a.getSalesPerformance(data, ...FULL, opts));
    expect(a.getReturnsSummary([...data].reverse(), ...FULL, opts).reasons).toEqual(a.getReturnsSummary(data, ...FULL, opts).reasons);
  });
});
