import { z } from "zod";

// ---------------------------------------------------------------------------
// 入出力スキーマ：Go バックエンドの conversation_handler / chat handlers と一致
// ---------------------------------------------------------------------------

export const CreateConversationRequestSchema = z.object({
  project_id: z.string().uuid(),
  title: z.string().max(200).optional().default(""),
});

export type CreateConversationRequest = z.infer<typeof CreateConversationRequestSchema>;

export const ConversationSchema = z.object({
  id: z.string().uuid(),
  user_id: z.string().uuid(),
  project_id: z.string().uuid(),
  title: z.string(),
  message_count: z.number().int().nonnegative(),
  last_message_at: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
});

export const CreateConversationResponseSchema = z.object({
  conversation: ConversationSchema,
});

export const ListConversationsResponseSchema = z.object({
  conversations: z.array(ConversationSchema),
});

export const MessageSchema = z.object({
  id: z.string().uuid(),
  role: z.enum(["user", "assistant", "system"]),
  status: z.enum(["pending", "streaming", "completed", "failed"]),
  content: z.string().optional(),
  metadata: z.unknown().optional(),
  created_at: z.string(),
});

export const ListMessagesResponseSchema = z.object({
  messages: z.array(MessageSchema),
});

export type Conversation = z.infer<typeof ConversationSchema>;
export type ConversationMessage = z.infer<typeof MessageSchema>;
