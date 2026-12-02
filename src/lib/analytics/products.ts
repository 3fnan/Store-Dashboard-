/**
 * Product performance. Filters on `order_date`.
 * Volume = sum of `quantity`; revenue = sum of `line_total`.
 * Products are grouped by `product_id`; missing ids/labels fall back to `UNKNOWN_LABEL`.
 */
import { filterByDateField } from "./date-utils";
import { centsToAmount, safeRatio } from "./money";
import { compareStrings, countDistinctOrders, firstNonNull, groupBy, sumLineTotals, sumQuantities } from "./shared";
import { UNKNOWN_LABEL, type AnalyticsOptions, type DateInput, type MetricResult, type OrderLineItem, type StoreDataset } from "./types";

export interface ProductStats {
  /** `product_id`, or `UNKNOWN_LABEL` when missing. */
  productId: string;
  /** First non-empty `product_title` seen for this id, or `UNKNOWN_LABEL`. */
  productTitle: string;
  productCategory: string;
  unitsSold: number;
  revenue: number;
  orderCount: number;
  lineItemCount: number;
  /** Share of the period's total revenue (0–1, 4 dp). */
  revenueShare: number | null;
}

export interface RankedProduct extends ProductStats {
  /** Competition rank by units sold (ties share a rank: 1, 1, 3 …). */
  rank: number;
}

export interface BestSellingProductsResult extends MetricResult {
  /** Sorted by units desc, then revenue desc, then productId. */
  products: RankedProduct[];
}

export interface RevenueByProductResult extends MetricResult {
  totalRevenue: number;
  /** Sorted by revenue desc, then units desc, then productId. */
  products: ProductStats[];
}

export interface CategoryStats {
  category: string;
  revenue: number;
  unitsSold: number;
  orderCount: number;
  productCount: number;
  revenueShare: number | null;
}

export interface RevenueByCategoryResult extends MetricResult {
  totalRevenue: number;
  /** Sorted by revenue desc, then category name. */
  categories: CategoryStats[];
}

export interface VariantStats {
  productId: string;
  productTitle: string;
  /** `variant`, or `UNKNOWN_LABEL` when missing. */
  variant: string;
  unitsSold: number;
  revenue: number;
  orderCount: number;
  revenueShare: number | null;
}

export interface VariantPerformanceResult extends MetricResult {
  /** Sorted by units desc, then revenue desc, then productId, then variant. */
  variants: VariantStats[];
}

export interface ProductQueryOptions extends AnalyticsOptions {
  /** Return only the first N entries (after sorting). */
  limit?: number;
}

const productKey = (r: OrderLineItem) => r.productId ?? UNKNOWN_LABEL;

function applyLimit<T>(items: T[], limit: number | undefined): T[] {
  return limit !== undefined && limit >= 0 ? items.slice(0, limit) : items;
}

function buildProductStats(records: OrderLineItem[]): ProductStats[] {
  const totalCents = sumLineTotals(records).cents;
  return [...groupBy(records, productKey)].map(([productId, lines]) => {
    const cents = sumLineTotals(lines).cents;
    return {
      productId,
      productTitle: firstNonNull(lines, (l) => l.productTitle) ?? UNKNOWN_LABEL,
      productCategory: firstNonNull(lines, (l) => l.productCategory) ?? UNKNOWN_LABEL,
      unitsSold: sumQuantities(lines).units,
      revenue: centsToAmount(cents),
      orderCount: countDistinctOrders(lines),
      lineItemCount: lines.length,
      revenueShare: safeRatio(cents, totalCents),
    };
  });
}

/** Products ranked by units sold. */
export function getBestSellingProducts(
  data: StoreDataset,
  startDate: DateInput,
  endDate: DateInput,
  options?: ProductQueryOptions,
): BestSellingProductsResult {
  const { records, period } = filterByDateField(data, "order_date", startDate, endDate, options);
  const sorted = buildProductStats(records).sort(
    (a, b) => b.unitsSold - a.unitsSold || b.revenue - a.revenue || compareStrings(a.productId, b.productId),
  );
  let rank = 0;
  const ranked = sorted.map((p, i) => {
    if (i === 0 || p.unitsSold !== sorted[i - 1].unitsSold) rank = i + 1;
    return { ...p, rank };
  });
  return { period, products: applyLimit(ranked, options?.limit) };
}

/** Revenue (sum of `line_total`) per product. */
export function getRevenueByProduct(
  data: StoreDataset,
  startDate: DateInput,
  endDate: DateInput,
  options?: ProductQueryOptions,
): RevenueByProductResult {
  const { records, period } = filterByDateField(data, "order_date", startDate, endDate, options);
  const products = buildProductStats(records).sort(
    (a, b) => b.revenue - a.revenue || b.unitsSold - a.unitsSold || compareStrings(a.productId, b.productId),
  );
  return { period, totalRevenue: centsToAmount(sumLineTotals(records).cents), products: applyLimit(products, options?.limit) };
}

/** Revenue per `product_category`. */
export function getRevenueByCategory(
  data: StoreDataset,
  startDate: DateInput,
  endDate: DateInput,
  options?: AnalyticsOptions,
): RevenueByCategoryResult {
  const { records, period } = filterByDateField(data, "order_date", startDate, endDate, options);
  const totalCents = sumLineTotals(records).cents;
  const categories = [...groupBy(records, (r) => r.productCategory ?? UNKNOWN_LABEL)]
    .map(([category, lines]) => {
      const cents = sumLineTotals(lines).cents;
      return {
        category,
        revenue: centsToAmount(cents),
        unitsSold: sumQuantities(lines).units,
        orderCount: countDistinctOrders(lines),
        productCount: new Set(lines.map(productKey)).size,
        revenueShare: safeRatio(cents, totalCents),
      };
    })
    .sort((a, b) => b.revenue - a.revenue || compareStrings(a.category, b.category));
  return { period, totalRevenue: centsToAmount(totalCents), categories };
}

/** Units and revenue per product variant (`product_id` + `variant`). */
export function getVariantPerformance(
  data: StoreDataset,
  startDate: DateInput,
  endDate: DateInput,
  options?: ProductQueryOptions,
): VariantPerformanceResult {
  const { records, period } = filterByDateField(data, "order_date", startDate, endDate, options);
  const totalCents = sumLineTotals(records).cents;
  // \u0000 cannot appear in CSV ids, so it is a safe composite-key separator.
  const variants = [...groupBy(records, (r) => `${productKey(r)}\u0000${r.variant ?? UNKNOWN_LABEL}`)]
    .map(([key, lines]) => {
      const [productId, variant] = key.split("\u0000");
      const cents = sumLineTotals(lines).cents;
      return {
        productId,
        productTitle: firstNonNull(lines, (l) => l.productTitle) ?? UNKNOWN_LABEL,
        variant,
        unitsSold: sumQuantities(lines).units,
        revenue: centsToAmount(cents),
        orderCount: countDistinctOrders(lines),
        revenueShare: safeRatio(cents, totalCents),
      };
    })
    .sort(
      (a, b) =>
        b.unitsSold - a.unitsSold ||
        b.revenue - a.revenue ||
        compareStrings(a.productId, b.productId) ||
        compareStrings(a.variant, b.variant),
    );
  return { period, variants: applyLimit(variants, options?.limit) };
}
