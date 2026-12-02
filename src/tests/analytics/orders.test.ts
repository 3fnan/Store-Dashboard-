import { describe, expect, it } from "vitest";
import {
  getAverageItemsPerOrder,
  getAverageOrderValue,
  getOrderPerformance,
  getOrdersByDay,
  getOrdersByMonth,
  getTotalOrders,
} from "@/lib/analytics";
import { AS_OF, line } from "./helpers";

// Order #A has three lines; a naive line count would report 5 orders instead of 3.
const data = [
  line({ orderId: "#A", orderDate: "2025-10-01", unitPrice: 100, quantity: 2 }),
  line({ orderId: "#A", orderDate: "2025-10-01", unitPrice: 50 }),
  line({ orderId: "#A", orderDate: "2025-10-01", unitPrice: 25, quantity: 3 }),
  line({ orderId: "#B", orderDate: "2025-10-02", unitPrice: 40 }),
  line({ orderId: "#C", orderDate: "2025-09-15", unitPrice: 60 }),
];

describe("getTotalOrders", () => {
  it("counts distinct order ids, not line items", () => {
    const r = getTotalOrders(data, "2025-09-01", "2025-10-27", AS_OF);
    expect(r.totalOrders).toBe(3);
    expect(r.lineItemCount).toBe(5);
  });
});

describe("getAverageOrderValue", () => {
  it("divides revenue by distinct orders", () => {
    const r = getAverageOrderValue(data, "2025-09-01", "2025-10-27", AS_OF);
    expect(r.totalRevenue).toBe(425);
    expect(r.totalOrders).toBe(3);
    expect(r.averageOrderValue).toBe(141.67);
  });

  it("rounds half-cents up without float drift", () => {
    const rows = [
      line({ orderId: "#1", lineTotal: 135.87 }),
      line({ orderId: "#2", lineTotal: 135.88 }),
    ]; // 271.75 / 2 = 135.875
    expect(getAverageOrderValue(rows, "2025-10-01", "2025-10-01", AS_OF).averageOrderValue).toBe(135.88);
  });

  it("returns null with no orders and flags incomplete revenue", () => {
    expect(getAverageOrderValue([], "2025-10-01", "2025-10-27", AS_OF).averageOrderValue).toBeNull();
    const rows = [line({ orderId: "#X", lineTotal: null }), line({ orderId: "#X", lineTotal: 5 })];
    expect(getAverageOrderValue(rows, "2025-10-01", "2025-10-01", AS_OF).ordersWithIncompleteRevenue).toBe(1);
  });
});

describe("getOrdersByDay / getOrdersByMonth", () => {
  it("counts each order once per day", () => {
    const { days } = getOrdersByDay(data, "2025-09-01", "2025-10-27", AS_OF);
    expect(days.map((d) => [d.key, d.orderCount, d.revenue])).toEqual([
      ["2025-09-15", 1, 60],
      ["2025-10-01", 1, 325],
      ["2025-10-02", 1, 40],
    ]);
  });

  it("counts each order once per month", () => {
    const { months } = getOrdersByMonth(data, "2025-09-01", "2025-10-27", AS_OF);
    expect(months.map((m) => [m.key, m.orderCount, m.averageOrderValue])).toEqual([
      ["2025-09", 1, 60],
      ["2025-10", 2, 182.5],
    ]);
  });
});

describe("getAverageItemsPerOrder", () => {
  it("sums quantity per order then averages over distinct orders", () => {
    const r = getAverageItemsPerOrder(data, "2025-09-01", "2025-10-27", AS_OF);
    expect(r.totalUnits).toBe(8); // #A: 2+1+3, #B: 1, #C: 1
    expect(r.averageItemsPerOrder).toBe(2.6667);
  });

  it("flags orders with missing quantities", () => {
    const rows = [line({ orderId: "#Q", quantity: null, lineTotal: 10 })];
    expect(getAverageItemsPerOrder(rows, "2025-10-01", "2025-10-01", AS_OF).ordersWithMissingQuantity).toBe(1);
  });
});

describe("getOrderPerformance", () => {
  it("is consistent with the individual functions", () => {
    const all = getOrderPerformance(data, "2025-09-01", "2025-10-27", AS_OF);
    expect(all.totalOrders).toBe(3);
    expect(all.averageOrderValue).toBe(141.67);
    expect(all.averageItemsPerOrder).toBe(2.6667);
    expect(all.ordersByMonth).toEqual(getOrdersByMonth(data, "2025-09-01", "2025-10-27", AS_OF).months);
  });
});
