/** Money helpers. Internally all amounts are integer cents to keep sums exact. */

const MONEY = /^-?\d+(\.\d{1,2})?$/;

/** Parses `"143.10"` → `14310`. Returns null for blank or non-numeric input (and anything with >2 decimals). */
export function parseMoneyToCents(value: string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim().replace(/^\$/, "");
  if (trimmed === "" || !MONEY.test(trimmed)) return null;
  const negative = trimmed.startsWith("-");
  const [whole, frac = ""] = trimmed.replace("-", "").split(".");
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  return negative ? -cents : cents;
}

/** `14310` → `143.1` (a number in currency units, exact to 2 dp). */
export function centsToAmount(cents: number): number {
  return Math.round(cents) / 100;
}

/** Ratio rounded to 4 dp (e.g. 0.1111), or null when the denominator is 0. */
export function safeRatio(numerator: number, denominator: number): number | null {
  if (denominator === 0) return null;
  return Math.round((numerator / denominator) * 10000) / 10000;
}

/** Sum of the non-null values. */
export function sumNonNull(values: Iterable<number | null>): number {
  let total = 0;
  for (const v of values) if (v !== null) total += v;
  return total;
}
