import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { HttpBindings } from "@hono/node-server";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { appRouter } from "./router";
import { createContext } from "./context";
import { env } from "./lib/env";
import { createOAuthCallbackHandler } from "./kimi/auth";
import { Paths } from "@contracts/constants";
import { streamText, convertToModelMessages } from "ai";
import { createOpenAI } from "@ai-sdk/openai";
import { SYSTEM_PROMPT } from "@contracts/prompt";
import { getDb } from "./queries/connection";
import { conversations, messages } from "@db/schema";

const openai = createOpenAI({
  baseURL: process.env.KIMI_OPEN_URL + "/v1",
  apiKey: process.env.APP_SECRET,
});

const model = openai("kimi-k2-0711-preview");

const app = new Hono<{ Bindings: HttpBindings }>();

app.use(bodyLimit({ maxSize: 50 * 1024 * 1024 }));
app.get(Paths.oauthCallback, createOAuthCallbackHandler());

// AI Chat Streaming Endpoint
app.post("/api/chat/stream", async (c) => {
  const body = await c.req.json<{
    message: string;
    conversationId?: number;
    history?: { role: string; content: string }[];
  }>();

  const db = getDb();
  let conversationId = body.conversationId;

  // Create conversation if not exists
  if (!conversationId) {
    const result = await db.insert(conversations).values({
      title: body.message.slice(0, 50) + "...",
    });
    conversationId = Number(result[0].insertId);
  }

  // Save user message
  await db.insert(messages).values({
    conversationId,
    role: "user",
    content: body.message,
  });

  // Build messages for AI
  const chatMessages = [
    { role: "system" as const, content: SYSTEM_PROMPT },
    ...(body.history ?? [])
      .filter((m) => m.role === "user" || m.role === "assistant")
      .map((m) => ({
        role: m.role as "user" | "assistant",
        content:
          m.role === "user"
            ? m.content
            : [{ type: "text" as const, text: m.content }],
      })),
    { role: "user" as const, content: body.message },
  ];

  const result = streamText({
    model,
    messages: convertToModelMessages(chatMessages),
    temperature: 0.7,
    maxTokens: 2000,
  });

  // Return streaming response with conversation ID header
  c.header("X-Conversation-Id", String(conversationId));
  return result.toDataStreamResponse();
});

app.use("/api/trpc/*", async (c) => {
  return fetchRequestHandler({
    endpoint: "/api/trpc",
    req: c.req.raw,
    router: appRouter,
    createContext,
  });
});
app.all("/api/*", (c) => c.json({ error: "Not Found" }, 404));

export default app;

if (env.isProduction) {
  const { serve } = await import("@hono/node-server");
  const { serveStaticFiles } = await import("./lib/vite");
  serveStaticFiles(app);

  const port = parseInt(process.env.PORT || "3000");
  serve({ fetch: app.fetch, port }, () => {
    console.log(`Server running on http://localhost:${port}/`);
  });
}
