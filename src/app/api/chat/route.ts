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
  const today = new Date().toISOString().slice(0, 10);
  const bounds = getDatasetDateBounds(getStoreDataset().records);
  return [
    "You answer a store owner's questions about their sales, returns and customers.",
    "Always use the tools for numbers; never guess them.",
    `Today is ${today}. Turn phrases like "last week" or "this month" into exact YYYY-MM-DD dates before calling a tool.`,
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
