import Link from "next/link";
import { PRESET_LABELS, RANGE_PRESETS, type ResolvedPreset } from "@/lib/dashboard/report";
import styles from "./dashboard.module.css";

interface Props {
  active: ResolvedPreset | null;
  start?: string;
  end?: string;
  /** Carried through so links keep a pinned "today" / timezone. */
  asOf?: string;
  tz?: string;
  maxDate?: string;
}

function href(params: Record<string, string | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `/?${s}` : "/";
}

/** Date-range filter: preset links plus a custom start/end form (plain GET, works without JS). */
export function FilterBar({ active, start, end, asOf, tz, maxDate }: Props) {
  return (
    <nav className={styles.filterBar} aria-label="Reporting period">
      <ul className={styles.presets}>
        {RANGE_PRESETS.map((p) => (
          <li key={p}>
            <Link
              href={href({ preset: p, asOf, tz })}
              className={styles.preset}
              aria-current={active === p ? "page" : undefined}
              prefetch={false}
            >
              {PRESET_LABELS[p]}
            </Link>
          </li>
        ))}
      </ul>
      <form className={styles.customRange} method="get" action="/">
        <label>
          <span>From</span>
          <input type="date" name="start" defaultValue={start} max={maxDate} required />
        </label>
        <label>
          <span>To</span>
          <input type="date" name="end" defaultValue={end} max={maxDate} required />
        </label>
        {asOf && <input type="hidden" name="asOf" value={asOf} />}
        {tz && <input type="hidden" name="tz" value={tz} />}
        <button type="submit" aria-current={active === "custom" ? "true" : undefined}>
          Apply
        </button>
      </form>
    </nav>
  );
}
