# Prompts

The prompts used to build this repository with an AI coding assistant, kept word for word. A model that later calls the analytics functions can read this to see what was asked for and why: which columns each metric uses, which date column filters which metric, and how incomplete periods are handled.

The resulting code is in `src/lib/analytics` (metric functions), `src/lib/dashboard` and `src/app` (dashboard and API). `README.md` documents what was built, including the assumptions made where the prompt left a choice open.

## Prompt 1: analytics engine (metric functions, date rules, tests, README)

Given together with `Store Order History, May to October 2025.csv` (now `src/data/store-orders.csv`).

````markdown
# Project Task: Build a Merchant Store Analytics Engine – Next.js

## Role

Act as a Senior Full-Stack Engineer with strong expertise in Next.js, TypeScript, data analytics, backend architecture, and software testing.

Your task is to initialize the existing Next.js repository (or create a new project if one does not exist) and implement a robust, reusable analytics engine for a merchant-facing Store Order Analytics application.

The immediate priority is to build and validate the analytics backend. Do not prioritize dashboard UI development at this stage.

Work systematically, inspect before modifying, and ensure every calculation is backed by the actual dataset.

---

## 1. Repository Inspection

Before writing any code:

1. Inspect the existing repository and understand its folder structure.
2. Identify the installed Next.js, React, and TypeScript versions.
3. Identify the routing architecture (App Router or Pages Router).
4. Review existing dependencies, scripts, configurations, and components.
5. Check the current Git branch, working tree, and remote configuration.
6. Identify reusable code and existing conventions.

Do not overwrite existing files or introduce unnecessary dependencies.

Before implementation, provide a concise summary of:
- Existing repository structure.
- Current technology stack.
- Relevant existing implementation.
- Proposed implementation plan.
- Any potential conflicts or missing requirements.

Once the plan is established, proceed with implementation.

---

## 2. Dataset Inspection

Use the provided CSV file:

`Store Order History, May to October 2025.csv`

Dataset overview:
- 28 line-item records.
- 20 unique orders.
- 18 unique customers.

Inspect the actual CSV before implementing any calculations.

The dataset contains the following columns:

| Column | Description |
|---|---|
| order_id | Unique order identifier |
| line_item_id | Unique line-item identifier |
| order_date | Date the order was placed |
| customer_id | Customer identifier |
| is_repeat_customer | Indicates repeat customer status |
| product_id | Product identifier |
| product_title | Product name |
| product_category | Product category |
| variant | Product variant |
| quantity | Number of units purchased |
| unit_price | Price per unit |
| discount_amount | Discount amount |
| line_total | Total line-item amount |
| fulfillment_status | Order fulfillment status |
| returned | Indicates whether an item was returned |
| return_date | Date the return occurred |
| return_reason | Reason for return |
| refund_amount | Refunded amount |

Validate the actual column names, data types, missing values, duplicate records, date formats, and value distributions.

Do not assume the dataset description is a substitute for inspecting the actual file.

---

## 3. Analytics Requirements

Implement the following five metric categories.

### A. Sales Performance

Implement:

- Total sales revenue.
- Sales by day.
- Sales by month.
- Total discounts applied.
- Highest-performing day.
- Lowest-performing day.
- Highest-performing month.
- Lowest-performing month.

**Mandatory calculation rules:**

- Revenue must be calculated by summing `line_total`.
- Daily sales must group `line_total` by `order_date`.
- Monthly sales must group `line_total` by calendar month.
- Discounts must be calculated using `discount_amount`.
- Do not count orders or line items incorrectly when aggregating revenue.

### B. Order Performance

Implement:

- Total unique orders.
- Average Order Value (AOV).
- Orders by day.
- Orders by month.
- Average items per order.

**Mandatory calculation rules:**

- Count distinct `order_id`, not individual line items.
- AOV = Total order revenue / Number of unique orders.
- Calculate items per order using the sum of `quantity` grouped by unique order.
- Avoid duplicate counting when an order contains multiple line items.

### C. Product Performance

Implement:

- Best-selling products by quantity.
- Revenue by product.
- Revenue by product category.
- Product variant performance.

**Mandatory calculation rules:**

- Use `quantity` for product sales volume.
- Use `line_total` for product revenue.
- Group products using stable product identifiers wherever possible.
- Handle missing product names, categories, and variants consistently.

### D. Customer Insights

Implement:

- Total unique customers.
- New versus returning customers.
- Repeat purchase rate.
- Revenue generated by returning customers.

**Mandatory calculation rules:**

- Use `customer_id` to identify unique customers.
- Use `is_repeat_customer` where appropriate.
- Clearly document the distinction between a customer marked as returning and a customer who has placed multiple orders.
- Do not infer missing customer history.
- Ensure revenue is not duplicated when aggregating customer-level metrics.

### E. Returns & Fulfillment

Implement:

- Total returned orders.
- Total refunds.
- Return rate.
- Returns by reason.
- Fulfillment status distribution.

**Mandatory calculation rules:**

- Use `returned` to identify returned records.
- Use `refund_amount` to calculate refunds.
- Use `return_reason` to group return reasons.
- Use `fulfillment_status` for fulfillment distribution.
- Avoid counting multiple returned line items from the same order as multiple returned orders.

**Critical date rule:**

For questions such as "How many returns occurred last week?", filter using `return_date`, NOT `order_date`.

The reporting period must represent when the return actually happened, not when the original purchase happened.

---

## 4. Date Handling and Filtering

Implement reusable date-filtering utilities.

Every public metric function MUST accept:

- `data`: The dataset.
- `startDate`: Required start date.
- `endDate`: Required end date.

Both dates are mandatory. Do not make either parameter optional.

Use explicit TypeScript types for all parameters.

**Date filtering rules:**

1. Both start and end dates must be inclusive.
2. Validate that the start date is not later than the end date.
3. Use `order_date` for sales, orders, products, and customer purchase metrics.
4. Use `return_date` for return-related metrics.
5. Do not include records outside the requested date range.
6. Handle invalid, missing, and malformed dates safely.
7. Normalize dates consistently and account for timezone issues.
8. Never include future dates in the reporting period.

**Incomplete month handling:**

The reporting end date must never automatically default to the last calendar day of an incomplete month.

Use the latest available date in the dataset, subject to the requested reporting cutoff.

Example:

If today is October 27, 2025:
- Reporting start date: October 1, 2025.
- Reporting end date: October 27, 2025.
- October 28–31 must not be included.

Do not assume future records exist.

**Important distinction:**

The date column used for filtering depends on the metric category. Do not create one universal date filter that incorrectly applies `order_date` to returns.

---

## 5. Project Architecture

Keep analytics calculations completely separate from UI components.

Use the following suggested structure, adapting it to the existing repository where appropriate:

```text
src/
  lib/
    analytics/
      sales.ts
      orders.ts
      products.ts
      customers.ts
      returns.ts
      date-utils.ts
      types.ts
      index.ts
  data/
    store-orders.csv
  tests/
    analytics/
      sales.test.ts
      orders.test.ts
      products.test.ts
      customers.test.ts
      returns.test.ts
```

Each analytics module must:

- Export clearly named metric functions.
- Accept the dataset and mandatory `startDate` and `endDate`.
- Return structured, predictable TypeScript objects.
- Handle missing and invalid values.
- Avoid duplicate counting.
- Follow consistent naming conventions.
- Be reusable by API routes and frontend components.
- Include appropriate error handling.
- Avoid hardcoded dataset-specific results.

Use shared types and date utilities wherever possible.

The public API should be accessible through the analytics `index.ts` entry point.

---

## 6. Testing and Data Validation

Create comprehensive tests for every metric category.

At minimum, test:

**Sales**
- Total revenue.
- Daily sales aggregation.
- Monthly sales aggregation.
- Discount calculations.
- Highest and lowest sales periods.

**Orders**
- Unique order counting.
- Average Order Value.
- Orders grouped by day and month.
- Average items per order.

**Products**
- Best-selling product ranking.
- Revenue by product.
- Revenue by category.
- Variant-level aggregation.

**Customers**
- Unique customer counting.
- New versus returning customers.
- Repeat purchase rate.
- Revenue from returning customers.

**Returns**
- Total returned orders.
- Total refunds.
- Return rate.
- Returns grouped by reason.
- Filtering based on `return_date`.

**Date handling**
- Inclusive start-date boundary.
- Inclusive end-date boundary.
- Records outside the requested period.
- Invalid date ranges.
- Future-date exclusion.
- Missing dates.
- Empty datasets.

Use realistic test cases and ensure multiple line items belonging to the same order do not produce incorrect counts.

### Dataset Validation

Run all implemented metric functions against the provided CSV.

Verify the resulting calculations manually or through independent checks.

Document the expected results obtained from the dataset and explain how they were validated.

Do not fabricate expected values or modify the source data merely to make tests pass.

---

## 7. Engineering Standards

Follow these implementation standards:

- TypeScript throughout the analytics layer.
- Follow existing Next.js conventions.
- Write modular, readable, maintainable code.
- Use strict typing wherever possible.
- Avoid unnecessary dependencies.
- Avoid duplicated business logic.
- Do not hardcode dataset-specific results.
- Do not silently replace missing values with misleading defaults.
- Document assumptions and limitations.
- Ensure functions produce consistent results for identical inputs.

Do not build unnecessary UI components, authentication, databases, or external integrations unless the existing repository already requires them.

The objective is a reliable analytics engine that can later power a merchant-facing dashboard and natural-language analytics assistant.

---

## 8. Implementation Workflow

Follow this sequence:

1. Inspect the repository and dataset.
2. Present the implementation plan.
3. Set up the analytics architecture.
4. Define shared TypeScript interfaces.
5. Implement reusable date utilities.
6. Implement the five analytics modules.
7. Create comprehensive unit tests.
8. Validate all calculations against the CSV.
9. Fix errors and run the complete test suite.
10. Update the README.
11. Review the complete Git changes.
12. Commit and push the completed implementation.

Do not stop after generating boilerplate. Implement, execute, test, and verify the actual calculations.

---

## 9. README Documentation

Create or update the root `README.md`.

It must be fully populated and reflect the actual implementation.

Include:

1. Project overview and objectives.
2. Key features and supported analytics.
3. Technology stack and versions.
4. Complete project structure.
5. Prerequisites.
6. Installation instructions.
7. Environment variable configuration, if applicable.
8. Instructions for running the application locally.
9. Analytics module documentation.
10. Every metric function's name, parameters, and return structure.
11. Date-filtering rules.
12. Calculation assumptions and limitations.
13. Dataset information.
14. Testing instructions and example commands.

Include practical usage examples showing how to import and call metric functions with explicit start and end dates.

Do not leave placeholder sections, TODOs, or generic documentation.

The README must describe what has actually been implemented, not what might be implemented in the future.

---

## 10. GitHub Delivery

After completing implementation and testing, prepare the repository for GitHub delivery.

Follow these steps:

1. Check the current Git branch.
2. Check configured Git remotes.
3. Review `git status`.
4. Review all changed and untracked files.
5. Ensure `.env`, credentials, API keys, secrets, and unnecessary generated files are excluded.
6. Verify `.gitignore`.
7. Stage only the relevant project files.
8. Commit changes using a clear, descriptive commit message.
9. Push to the existing GitHub repository and appropriate branch.
10. Verify that the push succeeded.

**Important safeguards:**

- Never force-push.
- Never overwrite existing branches.
- Never modify unrelated user work.
- Never commit secrets or credentials.
- Do not create a new remote or repository without authorization.
- Do not claim a successful push unless it has been verified.

If GitHub authentication, permissions, or remote configuration prevent pushing, explain the exact issue and provide the commands required to complete the process manually.

---

## 11. Final Delivery Report

Once everything is complete, provide a concise implementation report containing:

- Repository structure and changes made.
- Analytics functions implemented.
- Date-filtering approach.
- Key calculation assumptions.
- Test results.
- Dataset validation results.
- README updates.
- Git commit hash.
- GitHub branch and push verification status.

Clearly distinguish completed work from anything that remains pending.

Do not claim that something works unless you have actually executed and verified it.

**Final objective:** Deliver a clean, tested, documented, reusable merchant analytics engine that is ready to be integrated into a Next.js merchant dashboard.
````

## Prompt 2: dashboard and API route

Follow-up after Prompt 1 was delivered:

```text
need to build a dashboard and api route,
```
