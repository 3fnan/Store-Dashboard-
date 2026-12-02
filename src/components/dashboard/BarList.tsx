import styles from "./dashboard.module.css";

export interface BarRow {
  key: string;
  label: string;
  /** Optional secondary text under the label. */
  sublabel?: string;
  value: number;
  valueLabel: string;
}

/** Ranked horizontal bars with the value at each bar's tip. Doubles as its own table. */
export function BarList({ rows, emptyText = "No data in this period" }: { rows: BarRow[]; emptyText?: string }) {
  if (rows.length === 0) return <p className={styles.empty}>{emptyText}</p>;
  const max = Math.max(...rows.map((r) => r.value), 0) || 1;
  return (
    <ul className={styles.barList}>
      {rows.map((r) => (
        <li key={r.key} className={styles.barRow} title={`${r.label}: ${r.valueLabel}`}>
          <div className={styles.barLabel}>
            <span>{r.label}</span>
            {r.sublabel && <span className={styles.muted}>{r.sublabel}</span>}
          </div>
          <div className={styles.barTrack}>
            <span className={styles.bar} style={{ width: `${Math.max((r.value / max) * 100, r.value > 0 ? 1 : 0)}%` }} />
            <span className={styles.barValue}>{r.valueLabel}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}
