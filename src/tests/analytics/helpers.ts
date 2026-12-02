import type { OrderLineItem } from "@/lib/analytics";

let seq = 0;

/** Builds a line item with sensible defaults; amounts are given in currency units for readability. */
export function line(
  overrides: Partial<Omit<OrderLineItem, "unitPriceCents" | "discountCents" | "lineTotalCents" | "refundCents">> & {
    unitPrice?: number | null;
    discount?: number | null;
    lineTotal?: number | null;
    refund?: number | null;
  } = {},
): OrderLineItem {
  seq += 1;
  const { unitPrice = 10, discount = 0, lineTotal, refund = null, ...rest } = overrides;
  const quantity = rest.quantity === undefined ? 1 : rest.quantity;
  const toCents = (v: number | null) => (v === null ? null : Math.round(v * 100));
  const computedTotal =
    lineTotal !== undefined
      ? lineTotal
      : unitPrice === null || quantity === null || discount === null
        ? null
        : unitPrice * quantity - discount;
  return {
    orderId: `#O${seq}`,
    lineItemId: `LI-${seq}`,
    orderDate: "2025-10-01",
    customerId: `C-${seq}`,
    isRepeatCustomer: false,
    productId: "P-1",
    productTitle: "Product 1",
    productCategory: "Tops",
    variant: "M / Black",
    salesChannel: "Online Store",
    fulfillmentStatus: "fulfilled",
    returned: false,
    returnDate: null,
    returnReason: null,
    ...rest,
    quantity,
    unitPriceCents: toCents(unitPrice),
    discountCents: toCents(discount),
    lineTotalCents: toCents(computedTotal),
    refundCents: toCents(refund),
  };
}

/** Fixed "today" for deterministic tests. */
export const AS_OF = { asOf: "2025-10-27" } as const;
