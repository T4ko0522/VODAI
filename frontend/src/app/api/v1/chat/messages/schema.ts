import { z } from "zod";

export const ChatMessageRequestSchema = z.object({
  user_message: z.string().min(1).max(4000),
  workspace: z.object({
    files: z.array(z.object({
      path: z.string().min(1),
      content: z.string(),
      language: z.string(),
      read_only: z.boolean().optional(),
    })),
  }),
  project_id: z.string().uuid(),
});

export type ChatMessageRequest = z.infer<typeof ChatMessageRequestSchema>;

// Go backend response schemas

const ChatActionSchema = z.object({
  type: z.string(),
  description: z.string(),
});

const ChatRequirementsSchema = z.object({
  summary: z.string(),
  actions: z.array(ChatActionSchema),
});

const ChatFileChangeSchema = z.object({
  path: z.string(),
  content: z.string().default(""),
  action: z.enum(["create", "update", "delete"]),
});

const ChatCodeResponseSchema = z.object({
  files: z.array(ChatFileChangeSchema),
  explanation: z.string(),
});

export const ChatMessageResponseSchema = z.object({
  response_type: z.enum(["chat_reply", "needs_clarification", "code_request"]),
  content: z.string().default(""),
  requirements: ChatRequirementsSchema.optional(),
  code: ChatCodeResponseSchema.optional(),
});

export type ChatAction = z.infer<typeof ChatActionSchema>;
export type ChatRequirements = z.infer<typeof ChatRequirementsSchema>;
export type ChatFileChange = z.infer<typeof ChatFileChangeSchema>;
export type ChatCodeResponse = z.infer<typeof ChatCodeResponseSchema>;
export type ChatMessageResponse = z.infer<typeof ChatMessageResponseSchema>;
