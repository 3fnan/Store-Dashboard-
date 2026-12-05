/**
 * Metric tools the chat model can call.
 *
 * Each tool = a description (the only thing the model reads when choosing),
 * an input schema (what the model must fill in), and an `execute` function
 * that runs one of our analytics functions on the dataset.
 */
import { tool } from "ai";
import { z } from "zod";
import { AnalyticsError, getNewVsReturningCustomers, getRepeatPurchaseRate, getReturnsByProduct, getTotalReturnedOrders, getTotalRevenue } from "@/lib/analytics";
import { getStoreDataset } from "@/lib/dashboard/dataset";

const dateInput = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use the format YYYY-MM-DD");

/** Every tool takes the same two inputs. */
const dateRangeInput = z.object({
  startDate: dateInput.describe("First day to include, as YYYY-MM-DD."),
  endDate: dateInput.describe("Last day to include, as YYYY-MM-DD."),
});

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
      "Shows how many of each product came back as returns between a start date and an end date, most returned first, like jackets returned this month.",
    inputSchema: dateRangeInput,
    execute: ({ startDate, endDate }) => run(() => getReturnsByProduct(getStoreDataset().records, startDate, endDate)),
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
