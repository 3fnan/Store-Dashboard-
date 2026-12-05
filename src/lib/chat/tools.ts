/**
 * Metric tools the chat model can call.
 *
 * Each tool = a description (the only thing the model reads when choosing),
 * an input schema (what the model must fill in), and an `execute` function
 * that runs one of our analytics functions on the dataset.
 *
 * The chat page draws three of them: `getSalesByDay` as a line chart,
 * `getReturnsByProduct` as a bar chart and `getReturnedLines` as a table.
 */
import { tool } from "ai";
import { z } from "zod";
import {
  AnalyticsError,
  getNewVsReturningCustomers,
  getRepeatPurchaseRate,
  getReturnedLines,
  getReturnsByProduct,
  getSalesByDay,
  getTotalReturnedOrders,
  getTotalRevenue,
  type StoreDataset,
} from "@/lib/analytics";
import { getStoreDataset } from "@/lib/dashboard/dataset";

const dateInput = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use the format YYYY-MM-DD");

/** Every tool takes the same two inputs. */
const dateRangeInput = z.object({
  startDate: dateInput.describe("First day to include, as YYYY-MM-DD."),
  endDate: dateInput.describe("Last day to include, as YYYY-MM-DD."),
});

/** The two returns tools can also be narrowed to some products. */
const productSearchInput = dateRangeInput.extend({
  search: z
    .string()
    .optional()
    .describe(
      'Optional. Words to match against product names and categories, like "jacket" or "Outerwear". A product matches if any word appears; jacket, coat, parka, puffer and winter also match the whole Outerwear category. Leave out to include every product.',
    ),
});

/** Everyday words that also mean a whole category, so "jackets" finds a parka that has no "jacket" in its name. */
const CATEGORY_WORDS: Record<string, string> = {
  jacket: "outerwear",
  coat: "outerwear",
  parka: "outerwear",
  puffer: "outerwear",
  winter: "outerwear",
};

/** Keeps only lines whose product title or category contains any search word (plural "s" ignored). */
function filterBySearch(data: StoreDataset, search: string | undefined): StoreDataset {
  const typed = (search ?? "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((w) => (w.length > 3 ? w.replace(/s$/, "") : w));
  const words = [...new Set(typed.flatMap((w) => (CATEGORY_WORDS[w] ? [w, CATEGORY_WORDS[w]] : [w])))];
  if (words.length === 0) return data;
  return data.filter((r) => {
    const text = `${r.productTitle ?? ""} ${r.productCategory ?? ""}`.toLowerCase();
    return words.some((w) => text.includes(w));
  });
}

/**
 * Runs a metric. A bad date range comes back as `{ error }` so the model can
 * read it and try again, instead of the whole chat request failing.
 */
function run<T>(metric: () => T): T | { error: string } {
  try {
    return metric();
  } catch (error) {
    if (error instanceof AnalyticsError) return { error: error.message };
    throw error;
  }
}

export const metricTools = {
  getTotalReturnedOrders: tool({
    description:
      "Shows how many orders and items came back as returns between a start date and an end date, like returns processed last week or this month.",
    inputSchema: dateRangeInput,
    execute: ({ startDate, endDate }) => run(() => getTotalReturnedOrders(getStoreDataset().records, startDate, endDate)),
  }),

  getReturnsByProduct: tool({
    description:
      "Shows how many of each product came back as returns between a start date and an end date, most returned first, drawn as a bar chart, like jackets returned this month. Can be narrowed to products matching a word like jacket or a category like Outerwear.",
    inputSchema: productSearchInput,
    execute: ({ startDate, endDate, search }) =>
      run(() => getReturnsByProduct(filterBySearch(getStoreDataset().records, search), startDate, endDate)),
  }),

  getReturnedLines: tool({
    description:
      "Lists each returned item with its product, return date, reason, quantity and category between a start date and an end date, shown as a table, like every jacket returned last week. Can be narrowed to products matching a word like jacket or a category like Outerwear.",
    inputSchema: productSearchInput,
    execute: ({ startDate, endDate, search }) =>
      run(() => getReturnedLines(filterBySearch(getStoreDataset().records, search), startDate, endDate, { limit: 100 })),
  }),

  getSalesByDay: tool({
    description:
      "Shows how much the store sold on each day between a start date and an end date, drawn as a line chart, like daily sales for the last 8 weeks or the sales trend since August.",
    inputSchema: dateRangeInput,
    execute: ({ startDate, endDate }) => run(() => getSalesByDay(getStoreDataset().records, startDate, endDate)),
  }),

  getTotalRevenue: tool({
    description:
      "Shows how much the store sold, and how many orders that came from, between a start date and an end date, like sales last week or revenue this month.",
    inputSchema: dateRangeInput,
    execute: ({ startDate, endDate }) => run(() => getTotalRevenue(getStoreDataset().records, startDate, endDate)),
  }),

  getNewVsReturningCustomers: tool({
    description:
      "Shows what percentage of customers were returning customers who had bought before, compared with new customers, between a start date and an end date, like returning customers this month.",
    inputSchema: dateRangeInput,
    execute: ({ startDate, endDate }) =>
      run(() => {
        const result = getNewVsReturningCustomers(getStoreDataset().records, startDate, endDate);
        // Share of all customers in the period (new + returning + unknown), as a percentage to 1 decimal.
        const pct = (count: number) =>
          result.uniqueCustomers === 0 ? null : Math.round((count / result.uniqueCustomers) * 1000) / 10;
        return {
          ...result,
          returningCustomerPercentage: pct(result.returningCustomers),
          newCustomerPercentage: pct(result.newCustomers),
        };
      }),
  }),

  getRepeatPurchaseRate: tool({
    description:
      "Shows how many customers ordered more than once, and what share of customers that is, between a start date and an end date, like repeat customers this quarter.",
    inputSchema: dateRangeInput,
    execute: ({ startDate, endDate }) => run(() => getRepeatPurchaseRate(getStoreDataset().records, startDate, endDate)),
  }),
};

export type MetricTools = typeof metricTools;
