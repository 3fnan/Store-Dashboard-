/** Display formatting for the dashboard. Safe on server and client. */

const CURRENCY = process.env.NEXT_PUBLIC_STORE_CURRENCY || "USD";

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: CURRENCY });
const moneyWhole = new Intl.NumberFormat("en-US", { style: "currency", currency: CURRENCY, maximumFractionDigits: 0 });
const integer = new Intl.NumberFormat("en-US");

export function formatMoney(value: number): string {
  return money.format(value);
}

/**
 * Short form for axis ticks: $850, $2.5K, $3K, $1.2M.
 *
 * Built by hand rather than with Intl's compact notation, because Node's ICU
 * and browsers disagree on it ("$3.0K" vs "$3K"), which breaks hydration for
 * labels rendered on the server and again on the client.
 */
export function formatMoneyAxis(value: number): string {
  const abs = Math.abs(value);
  const scaled = (n: number, suffix: string) => {
    const v = Math.round(n * 10) / 10;
    return `${moneyWhole.format(Math.trunc(v)).replace(/\d[\d,]*/, String(v))}${suffix}`;
  };
  if (abs >= 1_000_000) return scaled(value / 1_000_000, "M");
  if (abs >= 1000) return scaled(value / 1000, "K");
  return moneyWhole.format(Math.round(value));
}

export function formatInt(value: number): string {
  return integer.format(value);
}

/** 0.4615 → "46.2%". Null → "—". */
export function formatPercent(ratio: number | null, digits = 1): string {
  return ratio === null ? "—" : `${(ratio * 100).toFixed(digits)}%`;
}

export function formatNumber(value: number | null, digits = 2): string {
  return value === null ? "—" : value.toFixed(digits);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2025-10-27" → "27 Oct 2025" (string-based, timezone-proof). */
export function formatDate(date: string, withYear = true): string {
  const [y, m, d] = date.split("-");
  return `${Number(d)} ${MONTHS[Number(m) - 1]}${withYear ? ` ${y}` : ""}`;
}

/** "2025-10" → "Oct 2025". */
export function formatMonth(month: string): string {
  const [y, m] = month.split("-");
  return `${MONTHS[Number(m) - 1]} ${y}`;
}

/** "27 Oct – 2 Nov 2025" style range label. */
export function formatRange(start: string, end: string): string {
  if (start === end) return formatDate(start);
  const sameYear = start.slice(0, 4) === end.slice(0, 4);
  return `${formatDate(start, !sameYear)} – ${formatDate(end)}`;
}

/** "partially_fulfilled" → "Partially fulfilled". */
export function humanize(value: string): string {
  const s = value.replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}
