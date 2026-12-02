import { describe, expect, it } from "vitest";
import {
  getSalesByDay,
  getSalesByMonth,
  getSalesPeaks,
  getSalesPerformance,
  getTotalDiscounts,
  getTotalRevenue,
} from "@/lib/analytics";
import { AS_OF, line } from "./helpers";

// Two orders on Oct 1 (one with 2 lines), one on Oct 3, one in September, one after the range.
const data = [
  line({ orderId: "#A", orderDate: "2025-10-01", unitPrice: 50, quantity: 2, discount: 10 }), // 90
  line({ orderId: "#A", orderDate: "2025-10-01", unitPrice: 20 }), // 20
  line({ orderId: "#B", orderDate: "2025-10-01", unitPrice: 15.1 }), // 15.10
  line({ orderId: "#C", orderDate: "2025-10-03", unitPrice: 0.1, quantity: 3 }), // 0.30
  line({ orderId: "#D", orderDate: "2025-09-30", unitPrice: 1000 }),
  line({ orderId: "#E", orderDate: "2025-10-28", unitPrice: 999 }),
];

describe("getTotalRevenue", () => {
  it("sums line_total once per line item and counts distinct orders", () => {
    const r = getTotalRevenue(data, "2025-10-01", "2025-10-31", AS_OF);
    expect(r.totalRevenue).toBe(125.4);
    expect(r.lineItemCount).toBe(4);
    expect(r.orderCount).toBe(3);
  });

  it("is exact for amounts that drift in floating point", () => {
    const rows = [line({ lineTotal: 0.1 }), line({ lineTotal: 0.2 })];
    expect(getTotalRevenue(rows, "2025-10-01", "2025-10-01", AS_OF).totalRevenue).toBe(0.3);
  });

  it("uses line_total as given, even if it disagrees with qty × price − discount", () => {
    const rows = [line({ unitPrice: 100, lineTotal: 80 })];
    expect(getTotalRevenue(rows, "2025-10-01", "2025-10-01", AS_OF).totalRevenue).toBe(80);
  });

  it("excludes and reports missing line totals instead of treating them as zero", () => {
    const rows = [line({ lineTotal: 10 }), line({ lineTotal: null })];
    const r = getTotalRevenue(rows, "2025-10-01", "2025-10-01", AS_OF);
    expect(r.totalRevenue).toBe(10);
    expect(r.lineItemsMissingLineTotal).toBe(1);
  });
});

describe("getSalesByDay", () => {
  it("groups line_total by order_date, ascending, with distinct order counts", () => {
    const { days } = getSalesByDay(data, "2025-10-01", "2025-10-31", AS_OF);
    expect(days).toEqual([
      { date: "2025-10-01", revenue: 125.1, orderCount: 2, lineItemCount: 3 },
      { date: "2025-10-03", revenue: 0.3, orderCount: 1, lineItemCount: 1 },
    ]);
  });
});

describe("getSalesByMonth", () => {
  it("groups by calendar month and flags partial months", () => {
    const { months } = getSalesByMonth(data, "2025-09-15", "2025-10-31", AS_OF);
    expect(months.map((m) => [m.month, m.revenue, m.orderCount, m.isPartialMonth])).toEqual([
      ["2025-09", 1000, 1, true],
      ["2025-10", 125.4, 3, true],
    ]);
    expect(months[1].coveredEndDate).toBe("2025-10-27");
  });

  it("marks a fully covered month as complete", () => {
    const { months } = getSalesByMonth(data, "2025-09-01", "2025-09-30", AS_OF);
    expect(months[0].isPartialMonth).toBe(false);
  });
});

describe("getTotalDiscounts", () => {
  it("sums discount_amount and counts discounted lines", () => {
    const r = getTotalDiscounts(data, "2025-10-01", "2025-10-31", AS_OF);
    expect(r.totalDiscounts).toBe(10);
    expect(r.discountedLineItemCount).toBe(1);
  });

  it("reports missing discounts", () => {
    const r = getTotalDiscounts([line({ discount: null, lineTotal: 10 })], "2025-10-01", "2025-10-01", AS_OF);
    expect(r.lineItemsMissingDiscount).toBe(1);
    expect(r.totalDiscounts).toBe(0);
  });
});

describe("getSalesPeaks", () => {
  it("finds the highest and lowest day and month", () => {
    const r = getSalesPeaks(data, "2025-09-01", "2025-10-31", AS_OF);
    expect(r.highestDay).toEqual({ key: "2025-09-30", revenue: 1000 });
    expect(r.lowestDay).toEqual({ key: "2025-10-03", revenue: 0.3 });
    expect(r.highestMonth).toEqual({ key: "2025-09", revenue: 1000 });
    expect(r.lowestMonth).toEqual({ key: "2025-10", revenue: 125.4 });
    expect(r.lowestMonthIsPartial).toBe(true);
  });

  it("breaks ties by the earliest period", () => {
    const rows = [line({ orderDate: "2025-10-05", lineTotal: 50 }), line({ orderDate: "2025-10-02", lineTotal: 50 })];
    const r = getSalesPeaks(rows, "2025-10-01", "2025-10-27", AS_OF);
    expect(r.highestDay?.key).toBe("2025-10-02");
    expect(r.lowestDay?.key).toBe("2025-10-02");
  });

  it("returns nulls when there are no sales", () => {
    const r = getSalesPeaks([], "2025-10-01", "2025-10-27", AS_OF);
    expect(r.highestDay).toBeNull();
    expect(r.lowestMonth).toBeNull();
  });
});

describe("getSalesPerformance", () => {
  it("matches the individual functions", () => {
    const all = getSalesPerformance(data, "2025-09-01", "2025-10-31", AS_OF);
    expect(all.totalRevenue).toBe(getTotalRevenue(data, "2025-09-01", "2025-10-31", AS_OF).totalRevenue);
    expect(all.salesByDay).toEqual(getSalesByDay(data, "2025-09-01", "2025-10-31", AS_OF).days);
    expect(all.peaks.highestDay).toEqual(getSalesPeaks(data, "2025-09-01", "2025-10-31", AS_OF).highestDay);
  });
});
