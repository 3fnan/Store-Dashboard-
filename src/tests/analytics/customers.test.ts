import { describe, expect, it } from "vitest";
import {
  getCustomerInsights,
  getNewVsReturningCustomers,
  getRepeatPurchaseRate,
  getRevenueFromReturningCustomers,
  getUniqueCustomers,
} from "@/lib/analytics";
import { AS_OF, line } from "./helpers";

const data = [
  // C-1: new on first order, flagged returning on the second → new + repeat purchaser.
  line({ orderId: "#1", customerId: "C-1", orderDate: "2025-10-02", isRepeatCustomer: false, lineTotal: 100 }),
  line({ orderId: "#1", customerId: "C-1", orderDate: "2025-10-02", isRepeatCustomer: false, lineTotal: 20 }),
  line({ orderId: "#2", customerId: "C-1", orderDate: "2025-10-10", isRepeatCustomer: true, lineTotal: 50 }),
  // C-2: flagged returning with a single order in the data (history before the export).
  line({ orderId: "#3", customerId: "C-2", orderDate: "2025-10-05", isRepeatCustomer: true, lineTotal: 80 }),
  // C-3: one new order with two lines.
  line({ orderId: "#4", customerId: "C-3", orderDate: "2025-10-06", isRepeatCustomer: false, lineTotal: 10 }),
  line({ orderId: "#4", customerId: "C-3", orderDate: "2025-10-06", isRepeatCustomer: false, lineTotal: 15 }),
  // C-4: flag missing — must not be guessed.
  line({ orderId: "#5", customerId: "C-4", orderDate: "2025-10-07", isRepeatCustomer: null, lineTotal: 5 }),
  // Order with no customer id.
  line({ orderId: "#6", customerId: null, orderDate: "2025-10-08", isRepeatCustomer: false, lineTotal: 1 }),
];

const range = ["2025-10-01", "2025-10-27"] as const;

describe("getUniqueCustomers", () => {
  it("counts distinct customer ids and reports unattributed orders", () => {
    const r = getUniqueCustomers(data, ...range, AS_OF);
    expect(r.uniqueCustomers).toBe(4);
    expect(r.ordersWithoutCustomer).toBe(1);
  });
});

describe("getNewVsReturningCustomers", () => {
  it("classifies each customer by the flag on their first order in the period", () => {
    const r = getNewVsReturningCustomers(data, ...range, AS_OF);
    expect(r).toMatchObject({ newCustomers: 2, returningCustomers: 1, unknownCustomers: 1, customersWithReturningOrder: 2 });
    expect(r.newCustomers + r.returningCustomers + r.unknownCustomers).toBe(r.uniqueCustomers);
  });

  it("counts orders by flag, once per order", () => {
    const r = getNewVsReturningCustomers(data, ...range, AS_OF);
    expect([r.newCustomerOrders, r.returningCustomerOrders, r.unknownFlagOrders]).toEqual([3, 2, 1]);
  });

  it("depends on the period: C-1 is returning if the period starts after their first order", () => {
    const r = getNewVsReturningCustomers(data, "2025-10-09", "2025-10-27", AS_OF);
    expect(r).toMatchObject({ uniqueCustomers: 1, returningCustomers: 1, newCustomers: 0 });
  });
});

describe("getRepeatPurchaseRate", () => {
  it("counts customers with 2+ distinct orders, not customers flagged returning", () => {
    const r = getRepeatPurchaseRate(data, ...range, AS_OF);
    expect(r.repeatPurchasers).toBe(1);
    expect(r.repeatPurchaseRate).toBe(0.25);
    expect(r.repeatPurchaserDetails).toEqual([{ customerId: "C-1", orderIds: ["#1", "#2"] }]);
  });

  it("does not treat multiple lines of one order as repeat purchases", () => {
    const rows = [line({ orderId: "#9", customerId: "C-9" }), line({ orderId: "#9", customerId: "C-9" })];
    expect(getRepeatPurchaseRate(rows, "2025-10-01", "2025-10-01", AS_OF).repeatPurchasers).toBe(0);
  });

  it("returns null for an empty period", () => {
    expect(getRepeatPurchaseRate([], ...range, AS_OF).repeatPurchaseRate).toBeNull();
  });
});

describe("getRevenueFromReturningCustomers", () => {
  it("splits revenue by order flag, counting each order once", () => {
    const r = getRevenueFromReturningCustomers(data, ...range, AS_OF);
    expect(r.totalRevenue).toBe(281);
    expect(r.returningCustomerRevenue).toBe(130); // #2 (50) + #3 (80)
    expect(r.newCustomerRevenue).toBe(146); // #1 (120) + #4 (25) + #6 (1)
    expect(r.unknownFlagRevenue).toBe(5);
    expect(r.returningCustomerRevenue + r.newCustomerRevenue + r.unknownFlagRevenue).toBe(r.totalRevenue);
    expect(r.repeatPurchaserRevenue).toBe(170); // all of C-1's orders
  });
});

describe("getCustomerInsights", () => {
  it("is consistent with the individual functions", () => {
    const all = getCustomerInsights(data, ...range, AS_OF);
    expect(all.repeatPurchaseRate).toBe(0.25);
    expect(all.returningCustomerRevenue).toBe(130);
    expect(all.newCustomers).toBe(2);
  });
});
