/**
 * POST /api/chat
 *
 * Body: { messages: UIMessage[] }  (what the AI SDK's `useChat` sends)
 * Streams the model's answer back, running the metric tools along the way.
 *
 * Needs OPENROUTER_API_KEY and OPENROUTER_MODEL in .env.local.
 */
import { convertToModelMessages, createUIMessageStreamResponse, isStepCount, streamText, toUIMessageStream, type UIMessage } from "ai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { getDatasetDateBounds } from "@/lib/analytics";
import { metricTools } from "@/lib/chat/tools";
import { getStoreDataset } from "@/lib/dashboard/dataset";

function systemPrompt(): string {
  const realToday = new Date().toISOString().slice(0, 10);
  const records = getStoreDataset().records;
  const bounds = getDatasetDateBounds(records);
  // Like the dashboard: when the export ended before the real date, treat its last day as "today".
  const today = bounds && realToday > bounds.endDate ? bounds.endDate : realToday;
  const categories = [...new Set(records.map((r) => r.productCategory).filter(Boolean))].sort();
  return [
    "You answer a store owner's questions about their sales, returns and customers.",
    "Always use the tools for numbers; never guess them.",
    "The chat page draws each tool result itself: sales by day as a line chart, returns by product as a bar chart, and returned items as a table. Call the tool that matches the question, at most once per tool, then add one or two plain sentences saying what the result shows. Never write tables, lists or markdown, and do not repeat the rows or every number: the page already shows them.",
    categories.length > 0
      ? `Product categories are: ${categories.join(", ")}. For coats, parkas or jackets use the search word "Outerwear" or "jacket".`
      : "",
    `Treat ${today} as today. Turn phrases like "last week" (the previous full Monday to Sunday) or "this month" into exact YYYY-MM-DD dates before calling a tool.`,
    bounds ? `The store data covers ${bounds.startDate} to ${bounds.endDate}.` : "",
    "If a tool returns an error, read it and try again with corrected dates.",
  ]
    .filter(Boolean)
    .join(" ");
}

export async function POST(req: Request): Promise<Response> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  const modelId = process.env.OPENROUTER_MODEL;
  if (!apiKey || !modelId) {
    return Response.json(
      { error: { code: "MISSING_CONFIG", message: "Set OPENROUTER_API_KEY and OPENROUTER_MODEL in .env.local, then restart the dev server." } },
      { status: 500 },
    );
  }

  let messages: UIMessage[];
  try {
    ({ messages } = (await req.json()) as { messages: UIMessage[] });
    if (!Array.isArray(messages)) throw new Error("messages must be an array");
  } catch {
    return Response.json({ error: { code: "INVALID_ARGUMENT", message: "Body must be JSON like { messages: [...] }." } }, { status: 400 });
  }

  const openrouter = createOpenRouter({ apiKey });
  const result = streamText({
    model: openrouter(modelId),
    system: systemPrompt(),
    messages: await convertToModelMessages(messages),
    tools: metricTools,
    // Let the model call a tool, read the result, then write its answer.
    stopWhen: isStepCount(5),
  });

  return createUIMessageStreamResponse({ stream: toUIMessageStream({ stream: result.stream }) });
}
