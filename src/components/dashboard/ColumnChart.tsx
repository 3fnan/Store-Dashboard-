"use client";

import { useState } from "react";
import { formatMoneyAxis } from "@/lib/dashboard/format";
import styles from "./dashboard.module.css";

export interface ColumnPoint {
  key: string;
  /** Short axis label, e.g. "2 Oct". */
  label: string;
  /** Full label for tooltip/table, e.g. "2 Oct 2025". */
  fullLabel: string;
  value: number;
  valueLabel: string;
  /** Secondary tooltip line, e.g. "3 orders". */
  detail: string;
}

interface Props {
  points: ColumnPoint[];
  /** Accessible name for the chart. */
  title: string;
}

/** Clean tick step (1, 2, 2.5, 5 × 10^n) giving ~4 intervals. */
export function niceTicks(max: number): number[] {
  if (max <= 0) return [0];
  const rough = max / 4;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= rough) ?? rough;
  const top = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= top + step / 2; v += step) ticks.push(Math.round(v * 100) / 100);
  return ticks;
}

/** Single-series column chart with a per-column hover/focus tooltip. */
export function ColumnChart({ points, title }: Props) {
  const [active, setActive] = useState<number | null>(null);
  const ticks = niceTicks(Math.max(0, ...points.map((p) => p.value)));
  const top = ticks[ticks.length - 1] || 1;
  // Show at most ~8 x-axis labels, always including the last one.
  const every = Math.max(1, Math.ceil(points.length / 8));
  const showLabel = (i: number) => i === points.length - 1 || (i % every === 0 && points.length - 1 - i >= every / 2);
  const activePoint = active === null ? null : points[active];

  return (
    <div className={styles.columnChart} role="group" aria-label={title} onPointerLeave={() => setActive(null)}>
      <div className={styles.yAxis} aria-hidden>
        {[...ticks].reverse().map((t) => (
          <span key={t}>{formatMoneyAxis(t)}</span>
        ))}
      </div>
      <div className={styles.plot}>
        <div className={styles.gridlines} aria-hidden>
          {ticks.map((t) => (
            <span key={t} style={{ bottom: `${(t / top) * 100}%` }} />
          ))}
        </div>
        <div className={styles.columns}>
          {points.map((p, i) => (
            <button
              key={p.key}
              type="button"
              className={styles.columnSlot}
              data-active={active === i || undefined}
              aria-label={`${p.fullLabel}: ${p.valueLabel}, ${p.detail}`}
              onPointerEnter={() => setActive(i)}
              onFocus={() => setActive(i)}
              onBlur={() => setActive(null)}
            >
              <span
                className={styles.column}
                style={{ height: p.value > 0 ? `max(2px, ${(p.value / top) * 100}%)` : 0 }}
              />
            </button>
          ))}
        </div>
        {activePoint && active !== null && (
          <div
            className={styles.tooltip}
            role="status"
            style={{
              left: `${((active + 0.5) / points.length) * 100}%`,
              transform: `translateX(${active / points.length > 0.6 ? "-100%" : active / points.length < 0.2 ? "0" : "-50%"})`,
            }}
          >
            <strong>{activePoint.valueLabel}</strong>
            <span>{activePoint.fullLabel}</span>
            <span>{activePoint.detail}</span>
          </div>
        )}
      </div>
      <div className={styles.xAxis} aria-hidden>
        {points.map((p, i) => (
          <span key={p.key}>{showLabel(i) ? p.label : ""}</span>
        ))}
      </div>
    </div>
  );
}
