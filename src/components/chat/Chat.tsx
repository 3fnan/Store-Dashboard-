"use client";

import { useChat } from "@ai-sdk/react";
import type { InferUITools, UIMessage } from "ai";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { MetricTools } from "@/lib/chat/tools";
import { formatDate, formatInt, formatMoney, formatMoneyAxis } from "@/lib/dashboard/format";
import { BarChart, LineChart, ReturnsTable, type LinePoint } from "./charts";
import styles from "./chat.module.css";

type ChatMessage = UIMessage<never, never, InferUITools<MetricTools>>;

const EXAMPLES = [
  "Which winter jackets had the most returns last week?",
  "Show daily sales for the last 8 weeks",
  "List everything that was returned in October",
];

const DAY_MS = 86_400_000;
const toTime = (date: string) => Date.parse(`${date}T00:00:00Z`);

/** Daily sales only lists days with orders; fill the days in between with zero so the line shows the real gaps. */
function fillGaps(days: { date: string; revenue: number; orderCount: number }[]): LinePoint[] {
  if (days.length === 0) return [];
  const byDate = new Map(days.map((d) => [d.date, d]));
  const points: LinePoint[] = [];
  const first = toTime(days[0].date);
  const last = toTime(days[days.length - 1].date);
  for (let t = first; t <= last; t += DAY_MS) {
    const date = new Date(t).toISOString().slice(0, 10);
    const day = byDate.get(date);
    const orders = day?.orderCount ?? 0;
    points.push({ date, value: day?.revenue ?? 0, detail: `${orders} ${orders === 1 ? "order" : "orders"}` });
  }
  return points;
}

function Card({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <section className={styles.card}>
      <header>
        <h2>{title}</h2>
        <p className={styles.muted}>{note}</p>
      </header>
      {children}
    </section>
  );
}

const period = (p: { startDate: string; endDate: string }) => `${formatDate(p.startDate)} to ${formatDate(p.endDate)}`;

/** Draws one finished tool result: line chart, bar chart or table; other tools show their numbers as text. */
function ToolResult({ part }: { part: ChatMessage["parts"][number] }) {
  if (!part.type.startsWith("tool-")) return null;
  if (!("state" in part)) return null;
  const name = part.type.slice("tool-".length);

  if (part.state === "output-error") return <p className={styles.errorNote}>That lookup failed: {part.errorText}</p>;
  if (part.state !== "output-available") return <p className={styles.muted}>Looking that up…</p>;

  const output = part.output as Record<string, unknown>;
  if ("error" in output) return <p className={styles.errorNote}>{String(output.error)}</p>;

  switch (name) {
    case "getSalesByDay": {
      const result = output as unknown as { period: { startDate: string; endDate: string }; days: Parameters<typeof fillGaps>[0] };
      const points = fillGaps(result.days);
      return (
        <Card title="Sales by day" note={period(result.period)}>
          {points.length === 0 ? (
            <p className={styles.muted}>No sales in this period.</p>
          ) : (
            <LineChart points={points} title="Sales by day" formatValue={formatMoney} formatAxis={formatMoneyAxis} />
          )}
        </Card>
      );
    }
    case "getReturnsByProduct": {
      const result = output as unknown as {
        period: { startDate: string; endDate: string };
        totalReturnedUnits: number;
        products: { productId: string; productTitle: string; productCategory: string; returnedUnits: number }[];
      };
      const items = result.products.slice(0, 10).map((p) => ({
        key: p.productId,
        label: p.productTitle,
        sub: p.productCategory,
        value: p.returnedUnits,
      }));
      return (
        <Card
          title="Returns by product"
          note={`${period(result.period)} · ${formatInt(result.totalReturnedUnits)} ${result.totalReturnedUnits === 1 ? "unit" : "units"} returned`}
        >
          {items.length === 0 ? (
            <p className={styles.muted}>Nothing was returned in this period.</p>
          ) : (
            <BarChart items={items} title="Returns by product" unit={["unit", "units"]} />
          )}
        </Card>
      );
    }
    case "getReturnedLines": {
      const result = output as unknown as {
        period: { startDate: string; endDate: string };
        totalReturnedLines: number;
        lines: { productTitle: string; returnDate: string; returnReason: string; quantity: number | null; productCategory: string }[];
      };
      const rows = result.lines.map((l, i) => ({
        key: `${l.returnDate}-${l.productTitle}-${i}`,
        product_title: l.productTitle,
        return_date: l.returnDate,
        return_reason: l.returnReason,
        quantity: l.quantity,
        product_category: l.productCategory,
      }));
      const shown = rows.length < result.totalReturnedLines ? ` · showing ${rows.length}` : "";
      return (
        <Card
          title="Returned items"
          note={`${period(result.period)} · ${formatInt(result.totalReturnedLines)} returned ${result.totalReturnedLines === 1 ? "line" : "lines"}${shown}`}
        >
          {rows.length === 0 ? <p className={styles.muted}>Nothing was returned in this period.</p> : <ReturnsTable rows={rows} />}
        </Card>
      );
    }
    default:
      // The other tools (totals and rates): the model's own sentence carries the answer.
      return null;
  }
}

function MessageView({ message }: { message: ChatMessage }) {
  if (message.role === "user") {
    return (
      <div className={styles.userRow}>
        <p className={styles.userBubble}>{message.parts.map((p) => (p.type === "text" ? p.text : "")).join("")}</p>
      </div>
    );
  }
  // If the model calls the same tool twice (e.g. a retry with a different search), draw only the last result.
  const lastIndexOfTool = new Map<string, number>();
  message.parts.forEach((part, i) => {
    if (part.type.startsWith("tool-")) lastIndexOfTool.set(part.type, i);
  });
  return (
    <div className={styles.assistantRow}>
      {message.parts.map((part, i) => {
        if (part.type === "text") return part.text ? <p key={i}>{part.text}</p> : null;
        if (part.type.startsWith("tool-") && lastIndexOfTool.get(part.type) === i) return <ToolResult key={i} part={part} />;
        return null;
      })}
    </div>
  );
}

export function Chat() {
  const { messages, sendMessage, status, error, stop } = useChat<ChatMessage>();
  const [input, setInput] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const busy = status === "submitted" || status === "streaming";
  // The model reasons before it writes anything we can show, so keep a message up until the reply has visible content.
  const last = messages[messages.length - 1];
  const hasVisibleReply =
    last?.role === "assistant" && last.parts.some((p) => (p.type === "text" && p.text !== "") || p.type.startsWith("tool-"));
  const waiting = busy && !hasVisibleReply;

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, status]);

  const send = (text: string) => {
    const question = text.trim();
    if (!question || busy) return;
    sendMessage({ text: question });
    setInput("");
  };

  return (
    <div className={styles.chat}>
      <div className={styles.thread} aria-live="polite">
        {messages.length === 0 && (
          <div className={styles.intro}>
            <p>Ask about sales, returns or customers. Try one of these:</p>
            <div className={styles.examples}>
              {EXAMPLES.map((q) => (
                <button key={q} type="button" className={styles.example} onClick={() => send(q)}>
                  {q}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m) => (
          <MessageView key={m.id} message={m} />
        ))}
        {waiting && <p className={styles.muted}>Working on it… free models can take a minute or two.</p>}
        {error && (
          <p className={styles.errorNote} role="alert">
            Something went wrong: {error.message}
          </p>
        )}
        <div ref={endRef} />
      </div>

      <form
        className={styles.composer}
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        <input
          value={input}
          onChange={(e) => setInput(e.currentTarget.value)}
          placeholder="Ask a question about the store…"
          aria-label="Your question"
          autoComplete="off"
        />
        {busy ? (
          <button type="button" onClick={stop}>
            Stop
          </button>
        ) : (
          <button type="submit" disabled={input.trim() === ""}>
            Ask
          </button>
        )}
      </form>
    </div>
  );
}
