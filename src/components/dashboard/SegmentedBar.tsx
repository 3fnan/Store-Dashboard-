import styles from "./dashboard.module.css";

export interface Segment {
  key: string;
  label: string;
  value: number;
  valueLabel: string;
  /** CSS color (usually a custom property, e.g. var(--series-1)). */
  color: string;
  /** Optional glyph shown in the legend (used for status colors, never color alone). */
  icon?: string;
}

/** One whole split into parts, with a legend that carries every label and value. */
export function SegmentedBar({ segments, label }: { segments: Segment[]; label: string }) {
  const total = segments.reduce((s, x) => s + x.value, 0);
  if (total === 0) return <p className={styles.empty}>No data in this period</p>;
  const visible = segments.filter((s) => s.value > 0);
  return (
    <figure className={styles.segmented}>
      <div className={styles.segmentTrack} role="img" aria-label={`${label}: ${visible.map((s) => `${s.label} ${s.valueLabel}`).join(", ")}`}>
        {visible.map((s) => (
          <span
            key={s.key}
            className={styles.segment}
            style={{ flexGrow: s.value, background: s.color }}
            title={`${s.label}: ${s.valueLabel}`}
          />
        ))}
      </div>
      <figcaption className={styles.legend}>
        {segments.map((s) => (
          <span key={s.key} className={styles.legendItem}>
            <span className={styles.swatch} style={{ background: s.color }} aria-hidden />
            {s.icon && <span aria-hidden>{s.icon}</span>}
            <span>{s.label}</span>
            <strong>{s.valueLabel}</strong>
          </span>
        ))}
      </figcaption>
    </figure>
  );
}
