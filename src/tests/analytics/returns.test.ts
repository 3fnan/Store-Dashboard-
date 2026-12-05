import { describe, expect, it } from "vitest";
import {
  MIXED_STATUS,
  UNKNOWN_LABEL,
  getFulfillmentStatusDistribution,
  getReturnRate,
  getReturnedLines,
  getReturnsByProduct,
  getReturnsByReason,
  getReturnsSummary,
  getTotalRefunds,
  getTotalReturnedOrders,
} from "@/lib/analytics";
import { AS_OF, line } from "./helpers";

const data = [
  // Order #R1 placed in September, two lines returned in October → one returned order.
  line({ orderId: "#R1", orderDate: "2025-09-20", returned: true, returnDate: "2025-10-03", returnReason: "Too small", quantity: 1, refund: 50 }),
  line({ orderId: "#R1", orderDate: "2025-09-20", returned: true, returnDate: "2025-10-03", returnReason: "Too large", quantity: 2, refund: 30 }),
  // Placed and returned in October; partial refund.
  line({ orderId: "#R2", orderDate: "2025-10-05", returned: true, returnDate: "2025-10-20", returnReason: "Too small", refund: 12.34 }),
  line({ orderId: "#R2", orderDate: "2025-10-05", returned: false, fulfillmentStatus: "unfulfilled" }),
  // Placed in October, returned in November (after the cutoff) → not a return yet.
  line({ orderId: "#R3", orderDate: "2025-10-10", returned: true, returnDate: "2025-11-02", returnReason: "Defective", refund: 99 }),
  // Placed in October, not returned.
  line({ orderId: "#N1", orderDate: "2025-10-12", returned: false }),
  line({ orderId: "#N2", orderDate: "2025-10-13", returned: false, fulfillmentStatus: null }),
  // Returned but with no return date / no reason / no refund amount.
  line({ orderId: "#R4", orderDate: "2025-10-14", returned: true, returnDate: null, returnReason: "Changed mind", refund: 5 }),
  line({ orderId: "#R5", orderDate: "2025-10-15", returned: true, returnDate: "2025-10-25", returnReason: null, refund: null }),
  // Has a return date but returned=false → not a return.
  line({ orderId: "#X", orderDate: "2025-10-16", returned: false, returnDate: "2025-10-18", refund: 1 }),
];

const oct = ["2025-10-01", "2025-10-31"] as const;

describe("getTotalReturnedOrders", () => {
  it("counts distinct orders, not returned line items", () => {
    const r = getTotalReturnedOrders(data, ...oct, AS_OF);
    expect(r.returnedOrders).toBe(3); // #R1, #R2, #R5
    expect(r.returnedLineItems).toBe(4);
    expect(r.returnedUnits).toBe(5);
    expect(r.returnedLinesMissingReturnDate).toBe(1); // #R4
  });

  it("filters on return_date, not order_date", () => {
    // #R1 was ordered in September but returned in October.
    expect(getTotalReturnedOrders(data, "2025-09-01", "2025-09-30", AS_OF).returnedOrders).toBe(0);
    expect(getTotalReturnedOrders(data, "2025-10-03", "2025-10-03", AS_OF).returnedOrders).toBe(1);
  });

  it("answers 'how many returns last week' by return date", () => {
    const r = getTotalReturnedOrders(data, "2025-10-20", "2025-10-26", AS_OF);
    expect(r.returnedOrders).toBe(2); // #R2 (Oct 20) and #R5 (Oct 25)
    expect(r.period.dateField).toBe("return_date");
  });

  it("never counts returns after the cutoff", () => {
    expect(getTotalReturnedOrders(data, "2025-10-01", "2025-11-30", AS_OF).returnedOrders).toBe(3);
  });
});

describe("getTotalRefunds", () => {
  it("sums refund_amount (not line_total) and reports missing refunds", () => {
    const r = getTotalRefunds(data, ...oct, AS_OF);
    expect(r.totalRefunds).toBe(92.34);
    expect(r.refundedLineItems).toBe(3);
    expect(r.returnedLinesMissingRefund).toBe(1);
  });
});

describe("getReturnRate", () => {
  it("computes the period rate (returns by return_date / orders by order_date)", () => {
    const r = getReturnRate(data, ...oct, AS_OF);
    expect(r.returnedOrders).toBe(3);
    expect(r.ordersPlaced).toBe(7); // #R2 #R3 #N1 #N2 #R4 #R5 #X
    expect(r.returnRate).toBe(0.4286);
    expect(r.period.dateField).toBe("return_date");
    expect(r.orderPeriod.dateField).toBe("order_date");
  });

  it("computes the cohort rate for orders placed in the period", () => {
    const r = getReturnRate(data, ...oct, AS_OF);
    expect(r.ordersPlacedAndReturned).toBe(2); // #R2, #R5 (#R3 not yet, #R4 has no date)
    expect(r.cohortReturnRate).toBe(0.2857);
  });

  it("returns null rates when no orders were placed", () => {
    const r = getReturnRate(data, "2025-10-03", "2025-10-03", AS_OF);
    expect(r.returnedOrders).toBe(1);
    expect(r.returnRate).toBeNull();
  });
});

describe("getReturnsByReason", () => {
  it("groups returned lines by reason, with Unknown for missing reasons", () => {
    const { reasons, totalReturnedLineItems } = getReturnsByReason(data, ...oct, AS_OF);
    expect(totalReturnedLineItems).toBe(4);
    expect(reasons.map((r) => [r.reason, r.returnedLineItems, r.returnedOrders, r.refundTotal])).toEqual([
      ["Too small", 2, 2, 62.34],
      ["Too large", 1, 1, 30],
      [UNKNOWN_LABEL, 1, 1, 0],
    ]);
  });
});

describe("getReturnsByProduct", () => {
  const items = [
    line({ orderId: "#A", productId: "P-JKT", productTitle: "Puffer Jacket", productCategory: "Outerwear", returned: true, returnDate: "2025-10-20", quantity: 2, refund: 80 }),
    line({ orderId: "#B", productId: "P-JKT", productTitle: "Puffer Jacket", productCategory: "Outerwear", returned: true, returnDate: "2025-10-22", quantity: 1, refund: 40 }),
    line({ orderId: "#C", productId: "P-TEE", productTitle: "Basic Tee", productCategory: "Tops", returned: true, returnDate: "2025-10-21", quantity: 1, refund: 15 }),
    // Not returned, returned outside the period, and returned with no product id.
    line({ orderId: "#D", productId: "P-JKT", returned: false }),
    line({ orderId: "#E", productId: "P-TEE", returned: true, returnDate: "2025-09-01", quantity: 5, refund: 75 }),
    line({ orderId: "#F", productId: null, productTitle: null, productCategory: null, returned: true, returnDate: "2025-10-23", quantity: 1, refund: 10 }),
  ];
  const week = ["2025-10-20", "2025-10-26"] as const;

  it("ranks products by returned units and filters on return_date", () => {
    const r = getReturnsByProduct(items, ...week, AS_OF);
    expect(r.totalReturnedUnits).toBe(5);
    expect(r.products.map((p) => [p.productTitle, p.returnedUnits, p.returnedOrders, p.refundTotal])).toEqual([
      ["Puffer Jacket", 3, 2, 120],
      ["Basic Tee", 1, 1, 15],
      [UNKNOWN_LABEL, 1, 1, 10],
    ]);
    expect(r.products[0].shareOfReturnedUnits).toBe(0.6);
    expect(r.period.dateField).toBe("return_date");
  });

  it("applies limit after sorting", () => {
    const r = getReturnsByProduct(items, ...week, { ...AS_OF, limit: 1 });
    expect(r.products.map((p) => p.productId)).toEqual(["P-JKT"]);
  });

  it("returns an empty list when nothing was returned in the period", () => {
    const r = getReturnsByProduct(items, "2025-08-01", "2025-08-31", AS_OF);
    expect(r.products).toEqual([]);
    expect(r.totalReturnedUnits).toBe(0);
  });
});

describe("getReturnedLines", () => {
  const items = [
    line({ productTitle: "Alpine Down Parka", productCategory: "Outerwear", returned: true, returnDate: "2025-10-20", returnReason: "Too small", quantity: 2 }),
    line({ productTitle: "Organic Cotton Tee", productCategory: "Tops", returned: true, returnDate: "2025-10-22", returnReason: null, quantity: 1 }),
    line({ productTitle: "Wool Beanie", productCategory: "Accessories", returned: true, returnDate: "2025-10-22", returnReason: "Defective", quantity: null }),
    // Outside the period, not returned, and no return date: none of these appear.
    line({ returned: true, returnDate: "2025-09-01" }),
    line({ returned: false }),
    line({ returned: true, returnDate: null }),
  ];

  it("lists returned lines newest first with the five table fields", () => {
    const r = getReturnedLines(items, "2025-10-01", "2025-10-31", AS_OF);
    expect(r.totalReturnedLines).toBe(3);
    expect(r.lines).toEqual([
      { productTitle: "Organic Cotton Tee", returnDate: "2025-10-22", returnReason: UNKNOWN_LABEL, quantity: 1, productCategory: "Tops" },
      { productTitle: "Wool Beanie", returnDate: "2025-10-22", returnReason: "Defective", quantity: null, productCategory: "Accessories" },
      { productTitle: "Alpine Down Parka", returnDate: "2025-10-20", returnReason: "Too small", quantity: 2, productCategory: "Outerwear" },
    ]);
    expect(r.period.dateField).toBe("return_date");
  });

  it("applies limit after sorting but still reports the full count", () => {
    const r = getReturnedLines(items, "2025-10-01", "2025-10-31", { ...AS_OF, limit: 1 });
    expect(r.lines).toHaveLength(1);
    expect(r.totalReturnedLines).toBe(3);
  });
});

describe("getFulfillmentStatusDistribution", () => {
  it("counts lines and orders by status, using order_date", () => {
    const r = getFulfillmentStatusDistribution(data, ...oct, AS_OF);
    expect(r.totalOrders).toBe(7);
    expect(r.byOrder.map((s) => [s.status, s.count])).toEqual([
      ["fulfilled", 5],
      [UNKNOWN_LABEL, 1], // ties sort by status name; "Unknown" < "mixed" in code-point order
      [MIXED_STATUS, 1],
    ]);
    expect(r.byLineItem.find((s) => s.status === "unfulfilled")?.count).toBe(1);
  });
});

describe("getReturnsSummary", () => {
  it("combines all return metrics consistently", () => {
    const r = getReturnsSummary(data, ...oct, AS_OF);
    expect(r).toMatchObject({ returnedOrders: 3, totalRefunds: 92.34, returnRate: 0.4286, cohortReturnRate: 0.2857 });
    expect(r.fulfillment.totalOrders).toBe(7);
  });
});
