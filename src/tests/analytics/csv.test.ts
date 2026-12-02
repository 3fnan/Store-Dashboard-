import { describe, expect, it } from "vitest";
import { AnalyticsError, REQUIRED_COLUMNS, parseCsvRows, parseStoreOrdersCsv } from "@/lib/analytics";

const HEADER = [...REQUIRED_COLUMNS.slice(0, 13), "sales_channel", ...REQUIRED_COLUMNS.slice(13)].join(",");

function csv(...rows: string[]): string {
  return [HEADER, ...rows].join("\n");
}

const GOOD = "#1,LI-1,2025-10-01,C-1,false,P-1,Tee,Tops,M / Black,2,28.00,0.00,56.00,Online Store,fulfilled,false,,,";

describe("parseCsvRows", () => {
  it("handles quotes, escaped quotes, CRLF and a BOM", () => {
    expect(parseCsvRows('﻿a,b\r\n"x, y","he said ""hi"""\r\n')).toEqual([
      ["a", "b"],
      ["x, y", 'he said "hi"'],
    ]);
  });

  it("throws on an unterminated quote", () => {
    expect(() => parseCsvRows('a\n"oops')).toThrow(AnalyticsError);
  });
});

describe("parseStoreOrdersCsv", () => {
  it("parses a valid row into typed values (money in cents)", () => {
    const { records, issues } = parseStoreOrdersCsv(csv(GOOD));
    expect(issues).toEqual([]);
    expect(records[0]).toMatchObject({
      orderId: "#1",
      orderDate: "2025-10-01",
      isRepeatCustomer: false,
      quantity: 2,
      unitPriceCents: 2800,
      lineTotalCents: 5600,
      returned: false,
      returnDate: null,
      refundCents: null,
      salesChannel: "Online Store",
    });
  });

  it("rejects files missing required columns", () => {
    expect(() => parseStoreOrdersCsv("order_id,line_item_id\n#1,LI-1")).toThrowError(/Missing required column/);
  });

  it("returns nothing for an empty file", () => {
    expect(parseStoreOrdersCsv("")).toEqual({ records: [], issues: [] });
  });

  it("drops duplicate line items and rows without ids, and reports them", () => {
    const { records, issues } = parseStoreOrdersCsv(
      csv(GOOD, GOOD, ",LI-9,2025-10-01,C-1,false,P-1,Tee,Tops,M,1,1.00,0.00,1.00,,fulfilled,false,,,"),
    );
    expect(records).toHaveLength(1);
    expect(issues.filter((i) => i.severity === "dropped").map((i) => i.field)).toEqual(["line_item_id", "order_id"]);
  });

  it("keeps rows with malformed values as null and records a warning", () => {
    const { records, issues } = parseStoreOrdersCsv(
      csv("#2,LI-2,2025-13-45,,maybe,P-1,Tee,Tops,M,two,abc,0.00,,Online Store,fulfilled,true,10/27/2025,,"),
    );
    expect(records[0]).toMatchObject({
      orderDate: null,
      customerId: null,
      isRepeatCustomer: null,
      quantity: null,
      unitPriceCents: null,
      lineTotalCents: null,
      returnDate: null,
    });
    const fields = issues.map((i) => i.field);
    for (const f of ["order_date", "is_repeat_customer", "quantity", "unit_price", "return_date", "refund_amount", "customer_id", "line_total"]) {
      expect(fields).toContain(f);
    }
  });

  it("flags a line_total that disagrees with qty × price − discount but keeps the stated value", () => {
    const { records, issues } = parseStoreOrdersCsv(
      csv("#3,LI-3,2025-10-01,C-1,false,P-1,Tee,Tops,M,2,28.00,0.00,50.00,Online Store,fulfilled,false,,,"),
    );
    expect(records[0].lineTotalCents).toBe(5000);
    expect(issues[0].field).toBe("line_total");
  });

  it("flags inconsistent order-level fields across lines of one order", () => {
    const { issues } = parseStoreOrdersCsv(
      csv(GOOD, "#1,LI-2,2025-10-02,C-2,true,P-1,Tee,Tops,M,1,28.00,0.00,28.00,Online Store,fulfilled,false,,,"),
    );
    expect(issues.map((i) => i.field).sort()).toEqual(["customer_id", "is_repeat_customer", "order_date"]);
  });

  it("converts timestamped dates in the store timezone", () => {
    const row = "#4,LI-4,2025-10-27T20:00:00Z,C-1,false,P-1,Tee,Tops,M,1,1.00,0.00,1.00,,fulfilled,false,,,";
    expect(parseStoreOrdersCsv(csv(row), { timeZone: "Asia/Kolkata" }).records[0].orderDate).toBe("2025-10-28");
  });
});
