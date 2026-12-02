/**
 * Server-only helpers for loading the CSV from disk. Import from server code
 * only (Route Handlers, Server Components, scripts, tests).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseStoreOrdersCsv, type ParseOptions } from "./csv";
import type { ParseResult } from "./types";

/** Default location of the bundled dataset. */
export const DEFAULT_DATASET_PATH = path.join(process.cwd(), "src", "data", "store-orders.csv");

/** Reads and parses a store-order CSV file. */
export function loadStoreOrdersFromFile(filePath: string = DEFAULT_DATASET_PATH, options?: ParseOptions): ParseResult {
  return parseStoreOrdersCsv(readFileSync(filePath, "utf8"), options);
}
