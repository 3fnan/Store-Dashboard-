import { describe, expect, it } from "vitest";
import {
  formatDate,
  formatMoney,
  formatMoneyAxis,
  formatMonth,
  formatPercent,
  formatRange,
  humanize,
} from "@/lib/dashboard/format";

describe("format helpers", () => {
  it("formats money and compact axis ticks the same way on server and client", () => {
    expect(formatMoney(2261.25)).toBe("$2,261.25");
    expect([0, 850, 1000, 2500, 3000, 12500, 1_200_000].map(formatMoneyAxis)).toEqual([
      "$0",
      "$850",
      "$1K",
      "$2.5K",
      "$3K",
      "$12.5K",
      "$1.2M",
    ]);
  });

  it("formats calendar dates without timezone shifts", () => {
    expect(formatDate("2025-10-01")).toBe("1 Oct 2025");
    expect(formatMonth("2025-05")).toBe("May 2025");
    expect(formatRange("2025-10-01", "2025-10-27")).toBe("1 Oct – 27 Oct 2025");
    expect(formatRange("2024-12-30", "2025-01-02")).toBe("30 Dec 2024 – 2 Jan 2025");
    expect(formatRange("2025-10-27", "2025-10-27")).toBe("27 Oct 2025");
  });

  it("formats ratios and labels", () => {
    expect(formatPercent(0.4615)).toBe("46.2%");
    expect(formatPercent(null)).toBe("—");
    expect(humanize("partially_fulfilled")).toBe("Partially fulfilled");
  });
});
