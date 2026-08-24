import { z } from "zod";

/**
 * Zod validation schema for a single chat message in the conversational UI.
 */
export const chatMessageSchema = z.object({
  id: z.string().optional(),
  role: z.enum(["user", "assistant", "system"]),
  content: z.string().min(1, "Message content cannot be empty"),
});

/**
 * Zod validation schema for chat request payloads.
 */
export const chatRequestSchema = z.object({
  sessionId: z.string().uuid("A valid chat session ID is required"),
  messages: z
    .array(chatMessageSchema)
    .min(1, "At least one message is required in the messages array"),
  model: z.string().optional(),
});

export type ChatMessage = z.infer<typeof chatMessageSchema>;
export type ChatRequest = z.infer<typeof chatRequestSchema>;
