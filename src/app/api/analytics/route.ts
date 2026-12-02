/**
 * GET /api/analytics
 *
 * Query parameters (all optional):
 *   preset   mtd | last-week | last7 | last30 | all   (default: mtd)
 *   start    YYYY-MM-DD  ┐ custom range; both required together,
 *   end      YYYY-MM-DD  ┘ overrides preset
 *   asOf     YYYY-MM-DD  "today" for the report (capped at the real date)
 *   tz       IANA timezone (default: ANALYTICS_TIME_ZONE or UTC)
 *   section  sales | orders | products | customers | returns (default: all)
 *
 * 200 → { range, dataQuality, sales?, orders?, products?, customers?, returns? }
 * 400 → { error: { code, message } } for invalid input.
 */
import { AnalyticsError } from "@/lib/analytics";
import { getStoreDataset } from "@/lib/dashboard/dataset";
import { REPORT_SECTIONS, buildDashboardReport, resolveReportRange, type ReportSection } from "@/lib/dashboard/report";

function badRequest(code: string, message: string): Response {
  return Response.json({ error: { code, message } }, { status: 400 });
}

export async function GET(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const section = params.get("section")?.trim() || null;
  if (section !== null && !(REPORT_SECTIONS as readonly string[]).includes(section)) {
    return badRequest("INVALID_ARGUMENT", `Unknown section "${section}". Use one of: ${REPORT_SECTIONS.join(", ")}`);
  }

  const { records, issues } = getStoreDataset();
  try {
    const range = resolveReportRange(records, {
      preset: params.get("preset"),
      start: params.get("start"),
      end: params.get("end"),
      asOf: params.get("asOf"),
      tz: params.get("tz"),
    });
    const report = buildDashboardReport(records, range);
    const dataQuality = { lineItems: records.length, parseIssues: issues.length };
    const body =
      section === null
        ? { ...report, dataQuality }
        : { range: report.range, dataQuality, [section]: report[section as ReportSection] };
    return Response.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof AnalyticsError) return badRequest(error.code, error.message);
    console.error("analytics route failed", error);
    return Response.json({ error: { code: "INTERNAL_ERROR", message: "Failed to build the analytics report" } }, { status: 500 });
  }
}
