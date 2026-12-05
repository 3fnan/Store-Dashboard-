"use client";

import { useState } from "react";
import { niceTicks } from "@/components/dashboard/ColumnChart";
import { formatDate } from "@/lib/dashboard/format";
import styles from "./chat.module.css";

export interface LinePoint {
  /** `YYYY-MM-DD` */
  date: string;
  value: number;
  /** Shown in the readout, e.g. "3 orders". */
  detail: string;
}

interface LineChartProps {
  points: LinePoint[];
  /** Accessible name for the chart. */
  title: string;
  formatValue: (value: number) => string;
  formatAxis: (value: number) => string;
}

const W = 640;
const H = 240;
const M = { top: 14, right: 16, bottom: 28, left: 56 };

/** Single-series line chart over consecutive days. Hover or focus a point to read it. */
export function LineChart({ points, title, formatValue, formatAxis }: LineChartProps) {
  const [active, setActive] = useState<number | null>(null);
  const ticks = niceTicks(Math.max(0, ...points.map((p) => p.value)));
  const top = ticks[ticks.length - 1] || 1;
  const innerW = W - M.left - M.right;
  const innerH = H - M.top - M.bottom;
  const x = (i: number) => M.left + (points.length === 1 ? innerW / 2 : (i / (points.length - 1)) * innerW);
  const y = (v: number) => M.top + innerH - (v / top) * innerH;
  const path = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ");
  const every = Math.max(1, Math.ceil(points.length / 6));
  const activePoint = active === null ? null : points[active];

  return (
    <figure className={styles.figure}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className={styles.lineSvg}
        role="group"
        aria-label={title}
        onPointerLeave={() => setActive(null)}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} className={styles.gridLine} />
            <text x={M.left - 8} y={y(t)} className={styles.axisText} textAnchor="end" dominantBaseline="middle">
              {formatAxis(t)}
            </text>
          </g>
        ))}
        {points.map((p, i) =>
          i % every === 0 || i === points.length - 1 ? (
            <text key={p.date} x={x(i)} y={H - 8} className={styles.axisText} textAnchor="middle">
              {formatDate(p.date, false)}
            </text>
          ) : null,
        )}
        <path d={path} className={styles.linePath} />
        {points.map((p, i) => (
          <circle
            key={p.date}
            cx={x(i)}
            cy={y(p.value)}
            r={active === i ? 5 : 3}
            className={styles.lineDot}
            tabIndex={0}
            aria-label={`${formatDate(p.date)}: ${formatValue(p.value)}, ${p.detail}`}
            onPointerEnter={() => setActive(i)}
            onFocus={() => setActive(i)}
            onBlur={() => setActive(null)}
          />
        ))}
      </svg>
      <figcaption className={styles.readout} role="status">
        {activePoint ? (
          <>
            <strong>{formatValue(activePoint.value)}</strong> · {formatDate(activePoint.date)} · {activePoint.detail}
          </>
        ) : (
          <span className={styles.muted}>Hover or focus a point to read it.</span>
        )}
      </figcaption>
    </figure>
  );
}

export interface BarItem {
  key: string;
  label: string;
  value: number;
  /** Secondary text under the label, e.g. the category. */
  sub: string;
}

interface BarChartProps {
  items: BarItem[];
  title: string;
  /** Singular and plural unit shown after each value, e.g. ["unit", "units"]. */
  unit: [string, string];
}

/** Horizontal bar chart, one bar per item, values written at the end of each bar. */
export function BarChart({ items, title, unit }: BarChartProps) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <ul className={styles.bars} aria-label={title}>
      {items.map((item) => (
        <li key={item.key} className={styles.barRow}>
          <div className={styles.barLabel}>
            <span>{item.label}</span>
            <span className={styles.muted}>{item.sub}</span>
          </div>
          <div className={styles.barTrack}>
            <span className={styles.barFill} style={{ width: `${(item.value / max) * 100}%` }} />
          </div>
          <span className={styles.barValue}>
            {item.value} {item.value === 1 ? unit[0] : unit[1]}
          </span>
        </li>
      ))}
    </ul>
  );
}

export interface TableRow {
  key: string;
  product_title: string;
  return_date: string;
  return_reason: string;
  quantity: number | null;
  product_category: string;
}

/** Returned lines with the five dataset columns. */
export function ReturnsTable({ rows }: { rows: TableRow[] }) {
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col">product_title</th>
            <th scope="col">return_date</th>
            <th scope="col">return_reason</th>
            <th scope="col" className={styles.num}>
              quantity
            </th>
            <th scope="col">product_category</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <td>{r.product_title}</td>
              <td>{r.return_date}</td>
              <td>{r.return_reason}</td>
              <td className={styles.num}>{r.quantity ?? "—"}</td>
              <td>{r.product_category}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
