import { describe, expect, it } from "vitest";
import { GET } from "@/app/api/analytics/route";

async function call(query: string) {
  const res = await GET(new Request(`http://localhost/api/analytics${query}`));
  return { status: res.status, body: await res.json() };
}

// asOf is pinned so the tests don't depend on the real date.
describe("GET /api/analytics", () => {
  it("returns every section for a preset", async () => {
    const { status, body } = await call("?preset=all&asOf=2025-10-27");
    expect(status).toBe(200);
    expect(Object.keys(body).sort()).toEqual(["customers", "dataQuality", "orders", "products", "range", "returns", "sales"]);
    expect(body.range).toMatchObject({ preset: "all", startDate: "2025-05-06", endDate: "2025-10-27" });
    expect(body.sales.totalRevenue).toBe(3098.35);
    expect(body.orders.averageOrderValue).toBe(154.92);
    expect(body.dataQuality).toEqual({ lineItems: 28, parseIssues: 0 });
  });

  it("returns one section when asked", async () => {
    const { body } = await call("?preset=last-week&asOf=2025-10-27&section=returns");
    expect(Object.keys(body).sort()).toEqual(["dataQuality", "range", "returns"]);
    expect(body.returns.returnedOrders).toBe(4);
    expect(body.returns.totalRefunds).toBe(792.15);
  });

  it("accepts a custom range", async () => {
    const { body } = await call("?start=2025-09-01&end=2025-09-30&asOf=2025-10-27&section=sales");
    expect(body.range.preset).toBe("custom");
    expect(body.sales.totalRevenue).toBe(231.1);
  });

  it.each([
    ["?start=2025-10-10&end=2025-10-01", "INVALID_DATE_RANGE"],
    ["?start=2025-10-01", "MISSING_DATE"],
    ["?start=2025-02-30&end=2025-03-01", "INVALID_DATE"],
    ["?preset=yesterday", "INVALID_ARGUMENT"],
    ["?section=foo", "INVALID_ARGUMENT"],
    ["?tz=Mars/Base", "INVALID_TIME_ZONE"],
  ])("returns 400 for %s", async (query, code) => {
    const { status, body } = await call(query);
    expect(status).toBe(400);
    expect(body.error.code).toBe(code);
    expect(typeof body.error.message).toBe("string");
  });
});
