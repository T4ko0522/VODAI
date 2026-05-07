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
  conversation_id: z.string().uuid(),
});

export type ChatMessageRequest = z.infer<typeof ChatMessageRequestSchema>;

/**
 * 非同期チャット送信のレスポンス。
 *
 * チャット理解 LLM は worker で動くので、HTTP 応答は ID 群だけを返す。
 * フロントは {assistant_message_id} に対して SSE を貼り、
 * `done` または `failed` イベントを受け取って表示を確定させる。
 * リロード時は GET /conversations/{id}/messages で履歴を復元し、
 * 進行中 (status=pending|streaming) があれば SSE を貼り直せばよい。
 */
export const ChatMessageResponseSchema = z.object({
  conversation_id: z.string().uuid(),
  user_message_id: z.string().uuid(),
  assistant_message_id: z.string().uuid(),
  job_id: z.string().uuid(),
});

export type ChatMessageResponse = z.infer<typeof ChatMessageResponseSchema>;

// ---------------------------------------------------------------------------
// 既存 (codegen ジョブのポーリング用) — チャット非同期化後も互換のまま使う
// ---------------------------------------------------------------------------

const ChatActionSchema = z.object({
  type: z.string(),
  description: z.string(),
});

export const ChatRequirementsSchema = z.object({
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

export type ChatAction = z.infer<typeof ChatActionSchema>;
export type ChatRequirements = z.infer<typeof ChatRequirementsSchema>;
export type ChatFileChange = z.infer<typeof ChatFileChangeSchema>;
export type ChatCodeResponse = z.infer<typeof ChatCodeResponseSchema>;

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
