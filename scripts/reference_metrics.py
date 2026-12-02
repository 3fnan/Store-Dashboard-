#!/usr/bin/env python3
"""
Independent reference calculation for the store analytics engine.

Recomputes the headline metrics straight from the CSV with Python's standard
library (csv + Decimal), sharing no code with the TypeScript engine. The values
it prints are the expected values in src/tests/analytics/dataset-validation.test.ts.

Usage: python3 scripts/reference_metrics.py [path/to/store-orders.csv]
"""
import csv
import json
import sys
from collections import Counter, defaultdict
from decimal import Decimal as D

path = sys.argv[1] if len(sys.argv) > 1 else "src/data/store-orders.csv"
rows = list(csv.DictReader(open(path, newline="", encoding="utf-8")))


def money(x):
    return float(x.quantize(D("0.01")))


def window(rows, field, start, end):
    return [r for r in rows if r[field] and start <= r[field] <= end]


def returns_in(start, end):
    return [r for r in window(rows, "return_date", start, end) if r["returned"] == "true"]


def metrics(start, end):
    o = window(rows, "order_date", start, end)
    orders = defaultdict(list)
    for r in o:
        orders[r["order_id"]].append(r)
    rev = sum((D(r["line_total"]) for r in o), D(0))
    day, mon = defaultdict(D), defaultdict(D)
    for r in o:
        day[r["order_date"]] += D(r["line_total"])
        mon[r["order_date"][:7]] += D(r["line_total"])
    # earliest wins on ties: iterate in key order and only replace on strict improvement
    def peak(d, hi):
        best = None
        for k in sorted(d):
            if best is None or (d[k] > d[best] if hi else d[k] < d[best]):
                best = k
        return [best, money(d[best])] if best else None

    cust_orders = defaultdict(list)
    for oid, ls in sorted(orders.items(), key=lambda x: (x[1][0]["order_date"], x[0])):
        cust_orders[ls[0]["customer_id"]].append((oid, ls[0]["is_repeat_customer"]))
    ret = returns_in(start, end)
    placed_and_returned = {
        oid for oid, ls in orders.items()
        if any(l["returned"] == "true" and l["return_date"] and start <= l["return_date"] <= end for l in ls)
    }
    order_status = Counter(
        ls[0]["fulfillment_status"] if len({l["fulfillment_status"] for l in ls}) == 1 else "mixed"
        for ls in orders.values()
    )
    prod_units, prod_rev = Counter(), defaultdict(D)
    cat_rev, var_units = defaultdict(D), Counter()
    for r in o:
        prod_units[r["product_id"]] += int(r["quantity"])
        prod_rev[r["product_id"]] += D(r["line_total"])
        cat_rev[r["product_category"]] += D(r["line_total"])
        var_units[(r["product_id"], r["variant"])] += int(r["quantity"])
    reasons = defaultdict(lambda: [0, D(0)])
    for r in ret:
        reasons[r["return_reason"]][0] += 1
        reasons[r["return_reason"]][1] += D(r["refund_amount"])
    return {
        "range": [start, end],
        "lineItems": len(o),
        "totalRevenue": money(rev),
        "totalDiscounts": money(sum((D(r["discount_amount"]) for r in o), D(0))),
        "salesByMonth": {k: money(v) for k, v in sorted(mon.items())},
        "daysWithSales": len(day),
        "highestDay": peak(day, True), "lowestDay": peak(day, False),
        "highestMonth": peak(mon, True), "lowestMonth": peak(mon, False),
        "totalOrders": len(orders),
        "ordersByMonth": dict(sorted(Counter(ls[0]["order_date"][:7] for ls in orders.values()).items())),
        "aov": money(rev / len(orders)) if orders else None,
        "totalUnits": sum(int(r["quantity"]) for r in o),
        "avgItemsPerOrder": round(sum(int(r["quantity"]) for r in o) / len(orders), 4) if orders else None,
        "productUnits": dict(sorted(prod_units.items())),
        "productRevenue": {k: money(v) for k, v in sorted(prod_rev.items())},
        "categoryRevenue": {k: money(v) for k, v in sorted(cat_rev.items())},
        "variantGroups": len(var_units),
        "uniqueCustomers": len(cust_orders),
        "newCustomers": sum(1 for v in cust_orders.values() if v[0][1] == "false"),
        "returningCustomers": sum(1 for v in cust_orders.values() if v[0][1] == "true"),
        "customersWithReturningOrder": sum(1 for v in cust_orders.values() if any(f == "true" for _, f in v)),
        "repeatPurchasers": sorted(c for c, v in cust_orders.items() if len(v) >= 2),
        "repeatPurchaseRate": round(sum(1 for v in cust_orders.values() if len(v) >= 2) / len(cust_orders), 4) if cust_orders else None,
        "returningCustomerRevenue": money(sum((D(r["line_total"]) for r in o if r["is_repeat_customer"] == "true"), D(0))),
        "newCustomerRevenue": money(sum((D(r["line_total"]) for r in o if r["is_repeat_customer"] == "false"), D(0))),
        "returnedOrders": len({r["order_id"] for r in ret}),
        "returnedLineItems": len(ret),
        "totalRefunds": money(sum((D(r["refund_amount"]) for r in ret), D(0))),
        "returnRate": round(len({r["order_id"] for r in ret}) / len(orders), 4) if orders else None,
        "cohortReturnRate": round(len(placed_and_returned) / len(orders), 4) if orders else None,
        "returnsByReason": {k: [v[0], money(v[1])] for k, v in sorted(reasons.items())},
        "fulfillmentByLine": dict(sorted(Counter(r["fulfillment_status"] for r in o).items())),
        "fulfillmentByOrder": dict(sorted(order_status.items())),
        "returnOrderIds": sorted({r["order_id"] for r in ret}),
    }


print(json.dumps({
    "dataset": {
        "rows": len(rows),
        "columns": list(rows[0].keys()),
        "orders": len({r["order_id"] for r in rows}),
        "customers": len({r["customer_id"] for r in rows}),
        "duplicateLineItemIds": [k for k, v in Counter(r["line_item_id"] for r in rows).items() if v > 1],
        "orderDateRange": [min(r["order_date"] for r in rows), max(r["order_date"] for r in rows)],
        "lineTotalMismatches": [r["line_item_id"] for r in rows
                                if int(r["quantity"]) * D(r["unit_price"]) - D(r["discount_amount"]) != D(r["line_total"])],
    },
    # Full export, cut off at the latest data date (2025-10-27).
    "full": metrics("2025-05-01", "2025-10-27"),
    # October month-to-date with today = 2025-10-27.
    "octoberToDate": metrics("2025-10-01", "2025-10-27"),
    # "Last week" relative to Monday 2025-10-27.
    "weekOct20to26": metrics("2025-10-20", "2025-10-26"),
    "september": metrics("2025-09-01", "2025-09-30"),
}, indent=1))
