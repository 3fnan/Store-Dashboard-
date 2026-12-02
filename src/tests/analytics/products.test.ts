import { describe, expect, it } from "vitest";
import {
  UNKNOWN_LABEL,
  getBestSellingProducts,
  getRevenueByCategory,
  getRevenueByProduct,
  getVariantPerformance,
} from "@/lib/analytics";
import { AS_OF, line } from "./helpers";

const data = [
  line({ orderId: "#1", productId: "P-1", productTitle: "Tee", productCategory: "Tops", variant: "M", quantity: 3, unitPrice: 10 }),
  line({ orderId: "#2", productId: "P-1", productTitle: "Tee", productCategory: "Tops", variant: "L", quantity: 1, unitPrice: 10 }),
  line({ orderId: "#2", productId: "P-2", productTitle: "Parka", productCategory: "Outerwear", variant: "M", quantity: 1, unitPrice: 200 }),
  line({ orderId: "#3", productId: "P-3", productTitle: "Beanie", productCategory: "Accessories", variant: "One Size", quantity: 4, unitPrice: 5 }),
  // Same product id with a renamed title: still grouped by id.
  line({ orderId: "#4", productId: "P-2", productTitle: "Parka (2025)", productCategory: "Outerwear", variant: "M", quantity: 1, unitPrice: 200 }),
  line({ orderId: "#5", orderDate: "2025-11-01", productId: "P-9", quantity: 100 }), // future, excluded
];

describe("getBestSellingProducts", () => {
  it("ranks by units with ties sharing a rank and revenue breaking the order", () => {
    const { products } = getBestSellingProducts(data, "2025-10-01", "2025-10-31", AS_OF);
    expect(products.map((p) => [p.rank, p.productId, p.unitsSold, p.revenue])).toEqual([
      [1, "P-1", 4, 40],
      [1, "P-3", 4, 20],
      [3, "P-2", 2, 400],
    ]);
  });

  it("groups by product id and keeps the first title seen", () => {
    const { products } = getBestSellingProducts(data, "2025-10-01", "2025-10-31", AS_OF);
    const parka = products.find((p) => p.productId === "P-2");
    expect(parka?.productTitle).toBe("Parka");
    expect(parka?.orderCount).toBe(2);
  });

  it("respects limit", () => {
    expect(getBestSellingProducts(data, "2025-10-01", "2025-10-31", { ...AS_OF, limit: 1 }).products).toHaveLength(1);
  });
});

describe("getRevenueByProduct", () => {
  it("sums line_total per product, sorted by revenue", () => {
    const r = getRevenueByProduct(data, "2025-10-01", "2025-10-31", AS_OF);
    expect(r.totalRevenue).toBe(460);
    expect(r.products.map((p) => [p.productId, p.revenue, p.revenueShare])).toEqual([
      ["P-2", 400, 0.8696],
      ["P-1", 40, 0.087],
      ["P-3", 20, 0.0435],
    ]);
  });
});

describe("getRevenueByCategory", () => {
  it("sums revenue per category with distinct order and product counts", () => {
    const { categories } = getRevenueByCategory(data, "2025-10-01", "2025-10-31", AS_OF);
    expect(categories.map((c) => [c.category, c.revenue, c.orderCount, c.productCount])).toEqual([
      ["Outerwear", 400, 2, 1],
      ["Tops", 40, 2, 1],
      ["Accessories", 20, 1, 1],
    ]);
  });
});

describe("getVariantPerformance", () => {
  it("aggregates by product id + variant", () => {
    const { variants } = getVariantPerformance(data, "2025-10-01", "2025-10-31", AS_OF);
    expect(variants.map((v) => [v.productId, v.variant, v.unitsSold, v.revenue])).toEqual([
      ["P-3", "One Size", 4, 20],
      ["P-1", "M", 3, 30],
      ["P-2", "M", 2, 400],
      ["P-1", "L", 1, 10],
    ]);
  });
});

describe("missing product fields", () => {
  const rows = [
    line({ productId: null, productTitle: null, productCategory: null, variant: null, lineTotal: 7 }),
    line({ productId: null, productTitle: null, productCategory: null, variant: null, lineTotal: 3 }),
  ];

  it("are grouped consistently under the Unknown label", () => {
    const products = getRevenueByProduct(rows, "2025-10-01", "2025-10-01", AS_OF).products;
    expect(products).toHaveLength(1);
    expect(products[0]).toMatchObject({ productId: UNKNOWN_LABEL, productTitle: UNKNOWN_LABEL, revenue: 10 });
    expect(getRevenueByCategory(rows, "2025-10-01", "2025-10-01", AS_OF).categories[0].category).toBe(UNKNOWN_LABEL);
    expect(getVariantPerformance(rows, "2025-10-01", "2025-10-01", AS_OF).variants[0].variant).toBe(UNKNOWN_LABEL);
  });
});
