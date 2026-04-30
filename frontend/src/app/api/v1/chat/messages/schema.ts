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

export const ChatCodeResponseSchema = z.object({
  files: z.array(ChatFileChangeSchema),
  explanation: z.string(),
});

/**
 * チャット応答スキーマ。
 *
 * code_request の場合、コード生成は非同期ジョブとして実行され、
 * `codegen_job_id` が返る。フロントは GET /api/v1/jobs/{id} で
 * 状態をポーリングし、done になったら GET /api/v1/jobs/{id}/codegen
 * で生成結果を取得する。
 */
export const ChatMessageResponseSchema = z.object({
  response_type: z.enum(["chat_reply", "needs_clarification", "code_request"]),
  content: z.string().default(""),
  requirements: ChatRequirementsSchema.optional(),
  codegen_job_id: z.string().optional(),
});

export type ChatAction = z.infer<typeof ChatActionSchema>;
export type ChatRequirements = z.infer<typeof ChatRequirementsSchema>;
export type ChatFileChange = z.infer<typeof ChatFileChangeSchema>;
export type ChatCodeResponse = z.infer<typeof ChatCodeResponseSchema>;
export type ChatMessageResponse = z.infer<typeof ChatMessageResponseSchema>;

// Job status / codegen result schemas (for polling)

export const JobStatusResponseSchema = z.object({
  job_id: z.string(),
  status: z.enum([
    "queued",
    "running",
    "uploading",
    "done",
    "failed",
    "cancel_requested",
    "cancelled",
    "dlq",
  ]),
  type: z.string(),
  error: z.string().nullable(),
  error_code: z.string().nullable(),
});

export type JobStatusResponse = z.infer<typeof JobStatusResponseSchema>;
