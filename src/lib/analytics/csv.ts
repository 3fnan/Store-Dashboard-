/**
 * CSV parsing and validation for the store order export.
 *
 * Dependency-free RFC 4180 parser (quoted fields, escaped quotes, CRLF).
 * Every value is validated; anything missing or malformed becomes `null`
 * with a recorded issue rather than a silent default.
 */
import { toCalendarDate, DEFAULT_TIME_ZONE } from "./date-utils";
import { AnalyticsError } from "./errors";
import { parseMoneyToCents } from "./money";
import type { OrderLineItem, ParseIssue, ParseResult } from "./types";

export const REQUIRED_COLUMNS = [
  "order_id",
  "line_item_id",
  "order_date",
  "customer_id",
  "is_repeat_customer",
  "product_id",
  "product_title",
  "product_category",
  "variant",
  "quantity",
  "unit_price",
  "discount_amount",
  "line_total",
  "fulfillment_status",
  "returned",
  "return_date",
  "return_reason",
  "refund_amount",
] as const;

/** Columns read when present but not required. */
export const OPTIONAL_COLUMNS = ["sales_channel"] as const;

/** Splits CSV text into rows of raw string cells. */
export function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  const src = text.replace(/^﻿/, "");

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') inQuotes = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (inQuotes) throw new AnalyticsError("INVALID_CSV", "Unterminated quoted field");
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  // Drop fully blank lines.
  return rows.filter((r) => !(r.length === 1 && r[0].trim() === ""));
}

function text(value: string | undefined): string | null {
  if (value === undefined) return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

function parseBoolean(value: string | undefined): boolean | null {
  const v = text(value)?.toLowerCase();
  if (v === "true" || v === "yes" || v === "1") return true;
  if (v === "false" || v === "no" || v === "0") return false;
  return null;
}

export interface ParseOptions {
  /** Store timezone used when a date cell carries a time and offset. Default `UTC`. */
  timeZone?: string;
}

/**
 * Parses the store order CSV into typed line items.
 *
 * - Throws `INVALID_CSV` if a required column is missing.
 * - Drops (and reports) rows without `order_id` or `line_item_id`, and
 *   repeated `line_item_id`s (first occurrence wins).
 * - Missing/invalid values become `null` with a `warning` issue.
 */
export function parseStoreOrdersCsv(csvText: string, options: ParseOptions = {}): ParseResult {
  const timeZone = options.timeZone ?? DEFAULT_TIME_ZONE;
  const rows = parseCsvRows(csvText);
  if (rows.length === 0) return { records: [], issues: [] };

  const header = rows[0].map((h) => h.trim().toLowerCase());
  const missing = REQUIRED_COLUMNS.filter((c) => !header.includes(c));
  if (missing.length > 0) {
    throw new AnalyticsError("INVALID_CSV", `Missing required column(s): ${missing.join(", ")}`);
  }
  const col = (name: string) => header.indexOf(name);

  const records: OrderLineItem[] = [];
  const issues: ParseIssue[] = [];
  const seenLineItems = new Set<string>();
  const orderSnapshot = new Map<string, { orderDate: string | null; customerId: string | null; isRepeat: boolean | null }>();

  rows.slice(1).forEach((cells, idx) => {
    const line = idx + 2;
    const get = (name: string): string | undefined => {
      const i = col(name);
      return i === -1 ? undefined : cells[i];
    };
    const orderId = text(get("order_id"));
    const lineItemId = text(get("line_item_id"));
    const warn = (field: string, message: string) =>
      issues.push({ line, lineItemId, field, message, severity: "warning" });

    if (cells.length !== header.length) {
      warn("*", `Row has ${cells.length} cells, header has ${header.length}`);
    }
    if (orderId === null || lineItemId === null) {
      issues.push({
        line,
        lineItemId,
        field: orderId === null ? "order_id" : "line_item_id",
        message: "Row dropped: order_id and line_item_id are required to count orders without duplication",
        severity: "dropped",
      });
      return;
    }
    if (seenLineItems.has(lineItemId)) {
      issues.push({ line, lineItemId, field: "line_item_id", message: "Row dropped: duplicate line_item_id", severity: "dropped" });
      return;
    }
    seenLineItems.add(lineItemId);

    const date = (field: string) => {
      const raw = text(get(field));
      const parsed = toCalendarDate(raw, timeZone);
      if (raw !== null && parsed === null) warn(field, `Invalid date "${raw}"`);
      return parsed;
    };
    const money = (field: string) => {
      const raw = text(get(field));
      const cents = parseMoneyToCents(raw);
      if (raw !== null && cents === null) warn(field, `Invalid amount "${raw}"`);
      return cents;
    };
    const bool = (field: string) => {
      const raw = text(get(field));
      const parsed = parseBoolean(raw ?? undefined);
      if (raw !== null && parsed === null) warn(field, `Invalid boolean "${raw}"`);
      return parsed;
    };

    const quantityRaw = text(get("quantity"));
    let quantity: number | null = null;
    if (quantityRaw !== null) {
      const n = Number(quantityRaw);
      if (Number.isInteger(n) && n >= 0) quantity = n;
      else warn("quantity", `Invalid quantity "${quantityRaw}"`);
    }

    const record: OrderLineItem = {
      orderId,
      lineItemId,
      orderDate: date("order_date"),
      customerId: text(get("customer_id")),
      isRepeatCustomer: bool("is_repeat_customer"),
      productId: text(get("product_id")),
      productTitle: text(get("product_title")),
      productCategory: text(get("product_category")),
      variant: text(get("variant")),
      quantity,
      unitPriceCents: money("unit_price"),
      discountCents: money("discount_amount"),
      lineTotalCents: money("line_total"),
      salesChannel: text(get("sales_channel")),
      fulfillmentStatus: text(get("fulfillment_status"))?.toLowerCase() ?? null,
      returned: bool("returned"),
      returnDate: date("return_date"),
      returnReason: text(get("return_reason")),
      refundCents: money("refund_amount"),
    };

    for (const field of ["order_date", "customer_id", "line_total", "quantity"] as const) {
      const value = { order_date: record.orderDate, customer_id: record.customerId, line_total: record.lineTotalCents, quantity: record.quantity }[field];
      if (value === null && text(get(field)) === null) warn(field, "Missing value");
    }
    if (record.returned === true && record.returnDate === null) {
      warn("return_date", "Returned line has no return_date; it cannot be placed in a return period");
    }
    if (record.returned === true && record.refundCents === null) {
      warn("refund_amount", "Returned line has no refund_amount");
    }
    if (
      record.quantity !== null &&
      record.unitPriceCents !== null &&
      record.discountCents !== null &&
      record.lineTotalCents !== null &&
      record.quantity * record.unitPriceCents - record.discountCents !== record.lineTotalCents
    ) {
      warn("line_total", "line_total does not equal quantity × unit_price − discount_amount (line_total is still used as revenue)");
    }

    const snap = orderSnapshot.get(orderId);
    if (snap === undefined) {
      orderSnapshot.set(orderId, { orderDate: record.orderDate, customerId: record.customerId, isRepeat: record.isRepeatCustomer });
    } else {
      if (snap.orderDate !== record.orderDate) warn("order_date", `Differs from other lines of order ${orderId}`);
      if (snap.customerId !== record.customerId) warn("customer_id", `Differs from other lines of order ${orderId}`);
      if (snap.isRepeat !== record.isRepeatCustomer) warn("is_repeat_customer", `Differs from other lines of order ${orderId}`);
    }

    records.push(record);
  });

  return { records, issues };
}
