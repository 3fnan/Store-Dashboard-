/**
 * Server-only access to the bundled dataset. The CSV is parsed once per
 * server process and reused across requests.
 *
 * The path is written out statically (not passed in) so the bundler traces
 * only this file into the server output, not the whole project.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseStoreOrdersCsv, type ParseResult } from "@/lib/analytics";

let cached: ParseResult | null = null;

export function getStoreDataset(): ParseResult {
  if (cached === null) {
    cached = parseStoreOrdersCsv(readFileSync(path.join(process.cwd(), "src", "data", "store-orders.csv"), "utf8"));
  }
  return cached;
}
