import { z } from "zod";
import { createRouter, publicQuery } from "./middleware";
import { getDb } from "./queries/connection";
import { conversations, messages } from "@db/schema";
import { eq, desc } from "drizzle-orm";
import { SYSTEM_PROMPT } from "@contracts/prompt";
import { streamText, convertToModelMessages } from "ai";
import { createOpenAI } from "@ai-sdk/openai";

const openai = createOpenAI({
  baseURL: process.env.KIMI_OPEN_URL + "/v1",
  apiKey: process.env.APP_SECRET,
});

const model = openai("kimi-k2-0711-preview");

export const chatRouter = createRouter({
  createConversation: publicQuery
    .input(
      z.object({
        title: z.string().min(1).max(255),
        subject: z.string().optional(),
        grade: z.string().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      const db = getDb();
      const result = await db.insert(conversations).values({
        userId: ctx.user?.id,
        title: input.title,
        subject: input.subject,
        grade: input.grade,
      });
      return { id: Number(result[0].insertId) };
    }),

  listConversations: publicQuery.query(async ({ ctx }) => {
    const db = getDb();
    if (ctx.user) {
      return db
        .select()
        .from(conversations)
        .where(eq(conversations.userId, ctx.user.id))
        .orderBy(desc(conversations.updatedAt));
    }
    return [];
  }),

  getMessages: publicQuery
    .input(z.object({ conversationId: z.number() }))
    .query(async ({ input }) => {
      const db = getDb();
      return db
        .select()
        .from(messages)
        .where(eq(messages.conversationId, input.conversationId))
        .orderBy(messages.createdAt);
    }),

  sendMessage: publicQuery
    .input(
      z.object({
        conversationId: z.number(),
        content: z.string().min(1),
      })
    )
    .mutation(async ({ input }) => {
      const db = getDb();
      await db.insert(messages).values({
        conversationId: input.conversationId,
        role: "user",
        content: input.content,
      });
      return { success: true };
    }),

  streamChat: publicQuery
    .input(
      z.object({
        message: z.string().min(1),
        conversationId: z.number().optional(),
        history: z
          .array(
            z.object({
              role: z.enum(["user", "assistant"]),
              content: z.string(),
            })
          )
          .optional(),
      })
    )
    .mutation(async ({ input }) => {
      const db = getDb();
      let conversationId = input.conversationId;

      if (!conversationId) {
        const result = await db.insert(conversations).values({
          title: input.message.slice(0, 50) + "...",
        });
        conversationId = Number(result[0].insertId);
      }

      await db.insert(messages).values({
        conversationId,
        role: "user",
        content: input.message,
      });

      const chatMessages = [
        { role: "system" as const, content: SYSTEM_PROMPT },
        ...(input.history ?? []).map((m) => ({
          role: m.role as "user" | "assistant",
          content: m.role === "user" ? m.content : [{ type: "text" as const, text: m.content }],
        })),
        { role: "user" as const, content: input.message },
      ];

      const result = streamText({
        model,
        messages: convertToModelMessages(chatMessages),
        temperature: 0.7,
        maxTokens: 2000,
      });

      // Save assistant message after stream completes
      // We'll handle this on the client side for simplicity
      // The client will call saveAssistantMessage after stream ends

      return {
        conversationId,
        stream: await result.toDataStream(),
      };
    }),

  saveAssistantMessage: publicQuery
    .input(
      z.object({
        conversationId: z.number(),
        content: z.string(),
      })
    )
    .mutation(async ({ input }) => {
      const db = getDb();
      await db.insert(messages).values({
        conversationId: input.conversationId,
        role: "assistant",
        content: input.content,
      });
      return { success: true };
    }),
});
