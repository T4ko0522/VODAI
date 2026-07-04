import type { WorkspaceFile } from "../state/workspace-store";
import type {
  ChatCodeResponse,
  ChatMessageResponse,
} from "@/app/api/v1/chat/messages/schema";
import type { Conversation, ConversationMessage } from "@/app/api/v1/conversations/schema";
import { z } from "zod";
import {
  ChatCodeResponseSchema,
  ChatMessageResponseSchema,
} from "@/app/api/v1/chat/messages/schema";
import {
  CreateConversationResponseSchema,
  ListConversationsResponseSchema,
  ListMessagesResponseSchema,
} from "@/app/api/v1/conversations/schema";
import { logEditorEvent } from "../../../shared/utils/editor-logger";

// ---------------------------------------------------------------------------
// SSE ペイロード型
// ---------------------------------------------------------------------------

/** chat_understanding_done フェーズ: LLM が意図を解釈済みだが最終 done 前 */
export type ChatMetaPayload = {
  phase: "chat_understanding_done"
  response_type?: string
  codegen_job_id?: string
};

/** chat/codegen 完了フェーズ */
export type ChatDonePayload = {
  phase: "chat_done" | "codegen_done"
  response_type?: string
  codegen_job_id?: string
  /** chat_reply / needs_clarification の LLM 返答本文 */
  content?: string
  /** codegen エンキュー失敗など、codegen が走らなかった理由 */
  codegen_error?: string
};

/** chat/codegen 失敗フェーズ */
export type ChatFailedPayload = {
  phase: "chat_failed" | "codegen_failed" | "codegen_enqueue_failed"
  error?: string
  error_code?: string
};

// ---------------------------------------------------------------------------
// SSE wire envelope スキーマ (バックエンドの ChatEvent 構造に対応)
// ---------------------------------------------------------------------------

/**
 * バックエンドが SSE data: フィールドに送る JSON 形式。
 * phase / codegen_job_id 等は metadata オブジェクトの中に入っている。
 * wire は信頼できない入力として扱い、型 cast ではなく zod で検証する。
 * metadata は将来フィールド追加に備え passthrough で未知キーを許容する。
 */
const SseWireMetadataSchema = z
  .object({
    phase: z.string().optional(),
    response_type: z.string().optional(),
    codegen_job_id: z.string().optional(),
    codegen_error: z.string().optional(),
  })
  .passthrough();

const SseMetaWireSchema = z.object({
  type: z.literal("meta"),
  status: z.string().optional(),
  metadata: SseWireMetadataSchema.optional(),
});

const SseDoneWireSchema = z.object({
  type: z.literal("done"),
  status: z.string().optional(),
  content: z.string().optional(),
  metadata: SseWireMetadataSchema.optional(),
});

const SseFailedWireSchema = z.object({
  type: z.literal("failed"),
  status: z.string().optional(),
  error: z.string().optional(),
  error_code: z.string().optional(),
  metadata: SseWireMetadataSchema.optional(),
});

/** SSE data: フィールドを JSON.parse → zod 検証する。失敗時は null。 */
function parseSseWire<T extends z.ZodTypeAny>(raw: string, schema: T): z.infer<T> | null {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  }
  catch {
    return null;
  }
  const parsed = schema.safeParse(json);
  return parsed.success ? parsed.data : null;
}

type StreamChatMessageCallbacks = {
  onMeta?: (payload: ChatMetaPayload) => void
  onDone?: (payload: ChatDonePayload) => void
  onFailed?: (payload: ChatFailedPayload) => void
  /** codegen_done のとき fetchCodegenResult の結果を渡す。エラー時は呼ばれない */
  onCode?: (code: ChatCodeResponse) => void
  /** デバッグ用 chunk 受信コールバック */
  onChunk?: (delta: string) => void
};

type StreamHandle = {
  abort: () => void
};

type ChatApiFile = {
  path: string
  content: string
  language: string
  read_only?: boolean
};

/**
 * Collect workspace source files for LLM context.
 * Excludes binaries and public/ assets.
 */
export function collectWorkspaceFiles(files: Map<string, WorkspaceFile>): ChatApiFile[] {
  return Array.from(files.values())
    .filter(f => f.language !== "binary" && f.path.startsWith("src/"))
    .map(f => ({
      path: f.path,
      content: f.content,
      language: f.language,
      read_only: f.readOnly || undefined,
    }));
}

/**
 * Create a new conversation for the given project.
 * Returns the conversation id.
 */
export async function createConversation(projectId: string): Promise<string> {
  const response = await fetch("/api/v1/conversations", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ project_id: projectId }),
  });
  if (!response.ok) {
    const fallback = `会話の作成に失敗しました (${response.status})`;
    let message = fallback;
    try {
      const data = (await response.json()) as { message?: unknown };
      if (typeof data?.message === "string" && data.message) {
        message = data.message;
      }
    }
    catch {
      // parse 失敗はフォールバックメッセージを使用
    }
    throw new Error(message);
  }
  const raw: unknown = await response.json();
  const parsed = CreateConversationResponseSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error("会話作成レスポンスのスキーマが不正です");
  }
  return parsed.data.conversation.id;
}

export async function listConversations(projectId: string): Promise<Conversation[]> {
  const params = new URLSearchParams({
    project_id: projectId,
    limit: "1",
  });
  const response = await fetch(`/api/v1/conversations?${params.toString()}`, {
    method: "GET",
    credentials: "include",
  });
  if (!response.ok) {
    throw new Error(await readErrorMessage(response, `会話一覧の取得に失敗しました (${response.status})`));
  }
  const raw: unknown = await response.json();
  const parsed = ListConversationsResponseSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error("会話一覧レスポンスのスキーマが不正です");
  }
  return parsed.data.conversations;
}

export async function listConversationMessages(conversationId: string): Promise<ConversationMessage[]> {
  const response = await fetch(`/api/v1/conversations/${encodeURIComponent(conversationId)}/messages`, {
    method: "GET",
    credentials: "include",
  });
  if (!response.ok) {
    throw new Error(await readErrorMessage(response, `メッセージ一覧の取得に失敗しました (${response.status})`));
  }
  const raw: unknown = await response.json();
  const parsed = ListMessagesResponseSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error("メッセージ一覧レスポンスのスキーマが不正です");
  }
  return parsed.data.messages;
}

/**
 * Send a chat message with workspace context to the Go backend (via Next.js API proxy).
 */
export async function sendChatMessage(
  projectId: string,
  conversationId: string,
  userMessage: string,
  files: Map<string, WorkspaceFile>,
): Promise<ChatMessageResponse> {
  const startedAt = Date.now();
  const workspaceFiles = collectWorkspaceFiles(files);

  const response = await fetch("/api/v1/chat/messages", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      user_message: userMessage,
      project_id: projectId,
      conversation_id: conversationId,
      workspace: { files: workspaceFiles },
    }),
  });

  if (!response.ok) {
    const message = await readErrorMessage(response);
    logEditorEvent("error", "editor.chat.send", {
      projectId,
      duration: Date.now() - startedAt,
      error: message,
    });
    throw new Error(message);
  }

  // LLM 経路のレスポンスは必ず schema validate してから使用する (coding.md ルール)
  const rawData: unknown = await response.json();
  const parsed = ChatMessageResponseSchema.safeParse(rawData);
  if (!parsed.success) {
    logEditorEvent("error", "editor.chat.send", {
      projectId,
      duration: Date.now() - startedAt,
      error: `invalid response schema: ${parsed.error.message}`,
    });
    throw new Error("LLM 応答のスキーマが不正です");
  }
  const data: ChatMessageResponse = parsed.data;

  logEditorEvent("info", "editor.chat.send", {
    projectId,
    conversationId: data.conversation_id,
    assistantMessageId: data.assistant_message_id,
    jobId: data.job_id,
    duration: Date.now() - startedAt,
    error: null,
  });

  return data;
}

// ---------------------------------------------------------------------------
// SSE クライアント
// ---------------------------------------------------------------------------

/**
 * assistantMessageId に対する SSE ストリームを開き、イベントをコールバックに渡す。
 *
 * phase fall-through:
 *   meta (chat_understanding_done) → onMeta → 継続
 *   done (chat_done / codegen_done / codegen_enqueue_failed 相当) → [fetchCodegenResult] → onDone → close
 *   failed (chat_failed / codegen_failed) → onFailed → close
 */
export function streamChatMessage(
  assistantMessageId: string,
  callbacks: StreamChatMessageCallbacks,
): StreamHandle {
  const abortCtrl = new AbortController();

  const url = `/api/v1/chat/messages/${encodeURIComponent(assistantMessageId)}/stream`;
  const es = new EventSource(url, { withCredentials: true });

  function close() {
    es.close();
  }

  es.addEventListener("meta", (e: MessageEvent) => {
    const wire = parseSseWire(String(e.data), SseMetaWireSchema);
    if (!wire) {
      // 不正な wire は無視してストリームを継続する (meta は非終端イベント)。
      return;
    }
    const md = wire.metadata ?? {};
    const payload: ChatMetaPayload = {
      phase: (md.phase as ChatMetaPayload["phase"]) ?? "chat_understanding_done",
      response_type: md.response_type,
      codegen_job_id: md.codegen_job_id,
    };
    callbacks.onMeta?.(payload);
  });

  es.addEventListener("done", (e: MessageEvent) => {
    const wire = parseSseWire(String(e.data), SseDoneWireSchema);
    if (!wire) {
      // 終端イベントが不正な場合、UI が無限待機しないよう失敗として扱う。
      callbacks.onFailed?.({ phase: "chat_failed", error: "不正な完了イベントを受信しました" });
      close();
      return;
    }
    const md = wire.metadata ?? {};
    const payload: ChatDonePayload = {
      phase: (md.phase as ChatDonePayload["phase"]) ?? "chat_done",
      response_type: md.response_type,
      codegen_job_id: md.codegen_job_id,
      content: wire.content,
      codegen_error: md.codegen_error,
    };
    // onDone は常に同期的に呼ぶ (EventSource 経由の "done" は終端イベント)
    callbacks.onDone?.(payload);
    close();
    // codegen_done + codegen_job_id がある場合のみ result を fetch する
    // codegen_error がある場合は fetch しない (BLOCKER-N2)
    if (payload.phase === "codegen_done" && payload.codegen_job_id && !payload.codegen_error) {
      const jobId = payload.codegen_job_id;
      const signal = abortCtrl.signal;
      fetchCodegenResult(jobId, signal)
        .then((code) => {
          callbacks.onCode?.(code);
        })
        .catch((err: unknown) => {
          // 利用者の明示的な abort は通知不要 (パネル離脱・新規送信などの正常系)。
          if (signal.aborted)
            return;
          // それ以外の API / 認証 / ネットワーク失敗は UI が
          // 「結果も来ず、エラーも出ない」状態にならないよう onFailed に伝播する
          // (chatgpt-codex-connector P2)。
          const message = err instanceof Error
            ? err.message
            : "コード生成結果の取得に失敗しました";
          callbacks.onFailed?.({
            phase: "codegen_failed",
            error: message,
          });
        });
    }
  });

  es.addEventListener("failed", (e: MessageEvent) => {
    const wire = parseSseWire(String(e.data), SseFailedWireSchema);
    const md = wire?.metadata ?? {};
    const payload: ChatFailedPayload = {
      phase: (md.phase as ChatFailedPayload["phase"]) ?? "chat_failed",
      error: wire?.error ?? "処理に失敗しました",
      error_code: wire?.error_code,
    };
    callbacks.onFailed?.(payload);
    close();
  });

  es.addEventListener("chunk", (e: MessageEvent) => {
    callbacks.onChunk?.(String(e.data));
  });

  es.onerror = () => {
    callbacks.onFailed?.({ phase: "chat_failed", error: "SSE 接続が切断されました" });
    close();
  };

  return {
    abort: () => {
      abortCtrl.abort();
      close();
    },
  };
}

async function fetchCodegenResult(
  jobId: string,
  signal?: AbortSignal,
): Promise<ChatCodeResponse> {
  const res = await fetch(
    `/api/v1/jobs/${encodeURIComponent(jobId)}/codegen`,
    { credentials: "include", signal },
  );
  if (!res.ok) {
    throw new Error(await readErrorMessage(res));
  }
  const raw: unknown = await res.json();
  const parsed = ChatCodeResponseSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error("コード生成結果のスキーマが不正です");
  }
  return parsed.data;
}

/**
 * Apply code changes from the codegen result to the workspace store.
 */
export function applyChatCodeChanges(
  code: ChatCodeResponse,
  actions: {
    createFile: (path: string, content: string) => void
    updateFile: (path: string, content: string) => void
    deleteFile: (path: string) => void
  },
): number {
  let applied = 0;
  for (const fileChange of code.files) {
    switch (fileChange.action) {
      case "create":
        actions.createFile(fileChange.path, fileChange.content);
        applied++;
        break;
      case "update":
        actions.updateFile(fileChange.path, fileChange.content);
        applied++;
        break;
      case "delete":
        actions.deleteFile(fileChange.path);
        applied++;
        break;
    }
  }
  return applied;
}

async function readErrorMessage(response: Response, fallback = `チャットリクエストに失敗しました (${response.status})`): Promise<string> {
  try {
    const data = (await response.json()) as { message?: unknown };
    if (typeof data?.message === "string" && data.message)
      return data.message;
    return fallback;
  }
  catch {
    return fallback;
  }
}
