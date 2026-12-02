import { connection } from "next/server";
import { AnalyticsError } from "@/lib/analytics";
import { getStoreDataset } from "@/lib/dashboard/dataset";
import {
  formatDate,
  formatInt,
  formatMoney,
  formatMonth,
  formatNumber,
  formatPercent,
  formatRange,
  humanize,
} from "@/lib/dashboard/format";
import { PRESET_LABELS, buildDashboardReport, resolveReportRange, type DashboardReport, type ReportQuery } from "@/lib/dashboard/report";
import { BarList } from "./BarList";
import { ColumnChart, type ColumnPoint } from "./ColumnChart";
import { FilterBar } from "./FilterBar";
import { SegmentedBar, type Segment } from "./SegmentedBar";
import { StatTile } from "./StatTile";
import styles from "./dashboard.module.css";

/** Daily columns up to this many days; beyond it the chart switches to months. */
const MAX_DAILY_COLUMNS = 62;

function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function plural(n: number, word: string): string {
  return `${formatInt(n)} ${word}${n === 1 ? "" : "s"}`;
}

/** Every day in the period, with zero for days that had no orders (zero sales is a fact, not an estimate). */
function timeSeries(report: DashboardReport): { points: ColumnPoint[]; granularity: "day" | "month" } {
  const { startDate, endDate } = report.sales.period;
  if (startDate > endDate) return { points: [], granularity: "day" };
  const dayCount = Math.round((Date.parse(endDate) - Date.parse(startDate)) / 86_400_000) + 1;

  if (dayCount > MAX_DAILY_COLUMNS) {
    return {
      granularity: "month",
      points: report.sales.salesByMonth.map((m) => ({
        key: m.month,
        label: formatMonth(m.month).slice(0, 3),
        fullLabel: formatMonth(m.month) + (m.isPartialMonth ? ` (to ${formatDate(m.coveredEndDate, false)})` : ""),
        value: m.revenue,
        valueLabel: formatMoney(m.revenue),
        detail: plural(m.orderCount, "order"),
      })),
    };
  }
  const byDay = new Map(report.sales.salesByDay.map((d) => [d.date, d]));
  const points: ColumnPoint[] = [];
  for (let d = startDate; d <= endDate; d = addDays(d, 1)) {
    const day = byDay.get(d);
    points.push({
      key: d,
      // Month name only on the first day shown and where the month changes: "1 Oct, 5, 9 …".
      label: d === startDate || d.endsWith("-01") ? formatDate(d, false) : String(Number(d.slice(8))),
      fullLabel: formatDate(d),
      value: day?.revenue ?? 0,
      valueLabel: formatMoney(day?.revenue ?? 0),
      detail: plural(day?.orderCount ?? 0, "order"),
    });
  }
  return { points, granularity: "day" };
}

function peakNote(report: DashboardReport, granularity: "day" | "month"): string | undefined {
  const p = report.sales.peaks;
  if (granularity === "month" && p.highestMonth && p.lowestMonth) {
    const partial = (isPartial: boolean) => (isPartial ? ", partial month" : "");
    return `Best month ${formatMonth(p.highestMonth.key)} (${formatMoney(p.highestMonth.revenue)}${partial(p.highestMonthIsPartial)}) · slowest ${formatMonth(p.lowestMonth.key)} (${formatMoney(p.lowestMonth.revenue)}${partial(p.lowestMonthIsPartial)}) · best day ${p.highestDay ? `${formatDate(p.highestDay.key)} (${formatMoney(p.highestDay.revenue)})` : "—"}`;
  }
  if (p.highestDay && p.lowestDay) {
    return `Best day ${formatDate(p.highestDay.key)} (${formatMoney(p.highestDay.revenue)}) · slowest day with sales ${formatDate(p.lowestDay.key)} (${formatMoney(p.lowestDay.revenue)})`;
  }
  return undefined;
}

const FULFILLMENT_STYLE: Record<string, { color: string; icon: string }> = {
  fulfilled: { color: "var(--status-good)", icon: "✓" },
  partially_fulfilled: { color: "var(--status-warning)", icon: "◐" },
  unfulfilled: { color: "var(--status-serious)", icon: "○" },
  mixed: { color: "var(--neutral-mark)", icon: "≈" },
};

function Card({ title, note, children, wide }: { title: string; note?: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <section className={wide ? `${styles.card} ${styles.wide}` : styles.card}>
      <header className={styles.cardHeader}>
        <h2>{title}</h2>
        {note && <p className={styles.muted}>{note}</p>}
      </header>
      {children}
    </section>
  );
}

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

export async function Dashboard({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  // The report depends on today's date, so it must render per request.
  await connection();
  const query = {
    preset: first(sp.preset),
    start: first(sp.start),
    end: first(sp.end),
    asOf: first(sp.asOf),
    tz: first(sp.tz),
  } satisfies ReportQuery;
  const { records, issues } = getStoreDataset();

  let report: DashboardReport;
  try {
    report = buildDashboardReport(records, resolveReportRange(records, query));
  } catch (error) {
    if (!(error instanceof AnalyticsError)) throw error;
    return (
      <>
        <FilterBar active={null} start={query.start} end={query.end} asOf={query.asOf} tz={query.tz} />
        <div className={styles.errorBanner} role="alert">
          <strong>Can’t show that period.</strong> {error.message}
        </div>
      </>
    );
  }

  const { range, sales, orders, products, customers, returns } = report;
  const period = sales.period;
  const hasOrders = orders.totalOrders > 0;
  const series = timeSeries(report);
  const asOfNote =
    range.asOfSource === "dataset"
      ? `“Today” is ${formatDate(range.asOf)}, the latest date in the data`
      : `Today: ${formatDate(range.asOf)}`;

  return (
    <>
      <div className={styles.periodLine}>
        <h2 className={styles.periodTitle}>
          {PRESET_LABELS[range.preset]} · {period.startDate <= period.endDate ? formatRange(period.startDate, period.endDate) : "no days yet"}
        </h2>
        <p className={styles.muted}>
          {asOfNote}
          {range.dataThrough && ` · Data through ${formatDate(range.dataThrough)}`}
          {period.isTruncated && ` · Days after ${formatDate(period.endDate)} aren’t included`}
          {issues.length > 0 && ` · ${plural(issues.length, "data issue")} in the source file`}
        </p>
      </div>

      <FilterBar
        active={range.preset}
        start={range.startDate}
        end={range.preset === "custom" ? period.requestedEndDate : range.endDate}
        asOf={query.asOf}
        tz={query.tz}
        maxDate={range.asOf}
      />

      <section className={styles.tiles} aria-label="Key figures">
        <StatTile label="Revenue" value={formatMoney(sales.totalRevenue)} sub={`after ${formatMoney(sales.totalDiscounts)} discounts`} />
        <StatTile label="Orders" value={formatInt(orders.totalOrders)} sub={plural(orders.totalUnits, "item")} />
        <StatTile label="Average order value" value={orders.averageOrderValue === null ? "—" : formatMoney(orders.averageOrderValue)} />
        <StatTile label="Items per order" value={formatNumber(orders.averageItemsPerOrder)} />
        <StatTile label="Customers" value={formatInt(customers.uniqueCustomers)} sub={`${customers.newCustomers} new · ${customers.returningCustomers} returning`} />
        <StatTile label="Refunds" value={formatMoney(returns.totalRefunds)} sub={`${plural(returns.returnedOrders, "returned order")}`} />
      </section>

      <div className={styles.grid}>
        <Card
          wide
          title={series.granularity === "day" ? "Revenue by day" : "Revenue by month"}
          note={peakNote(report, series.granularity)}
        >
          {hasOrders ? (
            <>
              <ColumnChart points={series.points} title={series.granularity === "day" ? "Revenue by day" : "Revenue by month"} />
              <details className={styles.tableView}>
                <summary>View as table</summary>
                <table>
                  <thead>
                    <tr>
                      <th scope="col">{series.granularity === "day" ? "Day" : "Month"}</th>
                      <th scope="col">Revenue</th>
                      <th scope="col">Orders</th>
                    </tr>
                  </thead>
                  <tbody>
                    {series.points
                      .filter((p) => p.value > 0)
                      .map((p) => (
                        <tr key={p.key}>
                          <td>{p.fullLabel}</td>
                          <td>{p.valueLabel}</td>
                          <td>{p.detail}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </details>
            </>
          ) : (
            <p className={styles.empty}>No orders in this period.</p>
          )}
        </Card>

        <Card title="Best-selling products" note="By units sold; ties share a rank">
          <BarList
            rows={products.bestSellers.products.map((p) => ({
              key: p.productId,
              label: `${p.rank}. ${p.productTitle}`,
              sublabel: `${formatMoney(p.revenue)} revenue`,
              value: p.unitsSold,
              valueLabel: plural(p.unitsSold, "unit"),
            }))}
          />
        </Card>

        <Card title="Revenue by category">
          <BarList
            rows={products.revenueByCategory.categories.map((c) => ({
              key: c.category,
              label: c.category,
              sublabel: `${formatPercent(c.revenueShare)} of revenue · ${plural(c.unitsSold, "unit")}`,
              value: c.revenue,
              valueLabel: formatMoney(c.revenue),
            }))}
          />
        </Card>

        <Card title="Customers" note="New or returning, from the store’s flag on each customer’s first order in this period">
          <SegmentedBar
            label="Customers"
            segments={[
              { key: "new", label: "New", value: customers.newCustomers, valueLabel: formatInt(customers.newCustomers), color: "var(--series-1)" },
              { key: "returning", label: "Returning", value: customers.returningCustomers, valueLabel: formatInt(customers.returningCustomers), color: "var(--series-2)" },
              ...(customers.unknownCustomers > 0
                ? [{ key: "unknown", label: "Unknown", value: customers.unknownCustomers, valueLabel: formatInt(customers.unknownCustomers), color: "var(--neutral-mark)" } satisfies Segment]
                : []),
            ]}
          />
          <dl className={styles.facts}>
            <div>
              <dt>Repeat purchase rate</dt>
              <dd>
                {formatPercent(customers.repeatPurchaseRate)}
                <span className={styles.muted}> · {plural(customers.repeatPurchasers, "customer")} ordered 2+ times</span>
              </dd>
            </div>
            <div>
              <dt>Revenue from returning customers</dt>
              <dd>
                {formatMoney(customers.returningCustomerRevenue)}
                <span className={styles.muted}> · {formatPercent(customers.returningCustomerRevenueShare)} of revenue</span>
              </dd>
            </div>
          </dl>
        </Card>

        <Card title="Returns" note="Counted on the day the return happened, not the order date">
          <dl className={styles.facts}>
            <div>
              <dt>Returned orders</dt>
              <dd>
                {formatInt(returns.returnedOrders)}
                <span className={styles.muted}> · {formatMoney(returns.totalRefunds)} refunded</span>
              </dd>
            </div>
            <div>
              <dt>Return rate</dt>
              <dd>
                {formatPercent(returns.returnRate)}
                <span className={styles.muted}> · returns ÷ orders placed in this period</span>
              </dd>
            </div>
            <div>
              <dt>Orders from this period returned so far</dt>
              <dd>{formatPercent(returns.cohortReturnRate)}</dd>
            </div>
          </dl>
          <h3 className={styles.subhead}>By reason</h3>
          <BarList
            emptyText="No returns in this period"
            rows={returns.reasons.map((r) => ({
              key: r.reason,
              label: r.reason,
              sublabel: `${formatMoney(r.refundTotal)} refunded`,
              value: r.returnedLineItems,
              valueLabel: plural(r.returnedLineItems, "item"),
            }))}
          />
        </Card>

        <Card title="Fulfillment" note="Orders placed in this period, by current status">
          <SegmentedBar
            label="Orders by fulfillment status"
            segments={returns.fulfillment.byOrder.map((s) => {
              const style = FULFILLMENT_STYLE[s.status] ?? { color: "var(--neutral-mark)", icon: "?" };
              return {
                key: s.status,
                label: s.status === "mixed" ? "Mixed (lines differ)" : humanize(s.status),
                value: s.count,
                valueLabel: plural(s.count, "order"),
                ...style,
              };
            })}
          />
        </Card>

        <Card title="Top variants" note="By units sold">
          <BarList
            rows={products.topVariants.variants.map((v) => ({
              key: `${v.productId}|${v.variant}`,
              label: v.productTitle,
              sublabel: `${v.variant} · ${formatMoney(v.revenue)}`,
              value: v.unitsSold,
              valueLabel: plural(v.unitsSold, "unit"),
            }))}
          />
        </Card>
      </div>
    </>
  );
}
