import type { WorkspaceFile } from "../state/workspace-store";
import type {
  ChatCodeResponse,
  ChatMessageResponse,
  JobStatusResponse,
} from "@/app/api/v1/chat/messages/schema";
import {
  ChatCodeResponseSchema,
  ChatMessageResponseSchema,
  JobStatusResponseSchema,
} from "@/app/api/v1/chat/messages/schema";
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
// SSE wire envelope 型 (バックエンドの ChatEvent 構造に対応)
// ---------------------------------------------------------------------------

/**
 * バックエンドが SSE data: フィールドに送る JSON 形式。
 * phase / codegen_job_id 等は metadata オブジェクトの中に入っている。
 */
type SseWireEnvelopeMetadata = {
  phase?: string
  response_type?: string
  codegen_job_id?: string
  codegen_error?: string
  [key: string]: unknown
};

type SseDoneWire = {
  type: "done"
  status?: string
  content?: string
  metadata?: SseWireEnvelopeMetadata
};

type SseMetaWire = {
  type: "meta"
  status?: string
  metadata?: SseWireEnvelopeMetadata
};

type SseFailedWire = {
  type: "failed"
  status?: string
  error?: string
  error_code?: string
  metadata?: SseWireEnvelopeMetadata
};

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

// NEXT_PUBLIC_SSE_ENABLED=false のとき旧ポーリング経路にフォールバックする
const SSE_ENABLED = process.env.NEXT_PUBLIC_SSE_ENABLED !== "false";

type ChatApiFile = {
  path: string
  content: string
  language: string
  read_only?: boolean
};

/** Codegen ジョブ完了監視のポーリング設定。 */
const CODEGEN_POLL_INTERVAL_MS = 1500;
const CODEGEN_POLL_TIMEOUT_MS = 180_000;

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
 * Send a chat message with workspace context to the Go backend (via Next.js API proxy).
 *
 * 戻り値の `job_id` はチャット理解 / コード生成ジョブとして Redis キューに積まれており、
 * `waitForCodegenResult` でポーリングし、done になった時点で結果を取得する。
 * SSE による assistant_message_id ストリーミングは issue #18 で実装予定。
 */
export async function sendChatMessage(
  projectId: string,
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

/**
 * codegen ジョブの完了を待ち、生成された code 結果を返す。
 *
 * - `GET /api/v1/jobs/{jobId}` で status をポーリング
 * - `done` になったら `GET /api/v1/jobs/{jobId}/codegen` で結果取得
 * - `failed` / `dlq` / `cancelled` は例外として throw
 * - タイムアウト時は throw（呼び出し側で UI 表示）
 *
 * AbortSignal を渡すと中断できる（メッセージ削除や離脱時に呼ぶ）。
 */
async function waitForCodegenResult(
  jobId: string,
  options: { signal?: AbortSignal } = {},
): Promise<ChatCodeResponse> {
  const deadline = Date.now() + CODEGEN_POLL_TIMEOUT_MS;

  while (Date.now() < deadline) {
    if (options.signal?.aborted) {
      throw new DOMException("aborted", "AbortError");
    }

    const status = await fetchJobStatus(jobId, options.signal);

    if (status.status === "done") {
      return await fetchCodegenResult(jobId, options.signal);
    }

    if (
      status.status === "failed"
      || status.status === "dlq"
      || status.status === "cancelled"
    ) {
      const reason = status.error ?? status.error_code ?? "コード生成に失敗しました";
      throw new Error(reason);
    }

    await sleep(CODEGEN_POLL_INTERVAL_MS, options.signal);
  }

  throw new Error("コード生成がタイムアウトしました");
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
 *
 * NEXT_PUBLIC_SSE_ENABLED=false のとき、waitForCodegenResult ポーリング経路に
 * フォールバックする。フォールバック時は jobId が必要なため options に渡す。
 */
export function streamChatMessage(
  assistantMessageId: string,
  callbacks: StreamChatMessageCallbacks,
  options: { jobId?: string } = {},
): StreamHandle {
  if (!SSE_ENABLED) {
    return streamChatMessagePollingFallback(assistantMessageId, callbacks, options);
  }

  const abortCtrl = new AbortController();

  const url = `/api/v1/chat/messages/${encodeURIComponent(assistantMessageId)}/stream`;
  const es = new EventSource(url, { withCredentials: true });

  function close() {
    es.close();
  }

  es.addEventListener("meta", (e: MessageEvent) => {
    try {
      const wire = JSON.parse(String(e.data)) as SseMetaWire;
      const md = wire.metadata ?? {};
      const payload: ChatMetaPayload = {
        phase: "chat_understanding_done",
        response_type: md.response_type,
        codegen_job_id: md.codegen_job_id,
      };
      callbacks.onMeta?.(payload);
    }
    catch {
      // parse 失敗はスキップ
    }
  });

  es.addEventListener("done", (e: MessageEvent) => {
    try {
      const wire = JSON.parse(String(e.data)) as SseDoneWire;
      const md = wire.metadata ?? {};
      const payload: ChatDonePayload = {
        phase: (md.phase as ChatDonePayload["phase"]) ?? "chat_done",
        response_type: md.response_type,
        codegen_job_id: md.codegen_job_id,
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
          .catch(() => {
            // fetch 失敗は onCode 呼ばない
          });
      }
    }
    catch {
      close();
    }
  });

  es.addEventListener("failed", (e: MessageEvent) => {
    try {
      const wire = JSON.parse(String(e.data)) as SseFailedWire;
      const md = wire.metadata ?? {};
      const payload: ChatFailedPayload = {
        phase: (md.phase as ChatFailedPayload["phase"]) ?? "chat_failed",
        error: wire.error,
        error_code: wire.error_code,
      };
      callbacks.onFailed?.(payload);
    }
    catch {
      // parse 失敗はスキップ
    }
    close();
  });

  es.addEventListener("chunk", (e: MessageEvent) => {
    callbacks.onChunk?.(String(e.data));
  });

  es.onerror = () => {
    close();
  };

  return {
    abort: () => {
      abortCtrl.abort();
      close();
    },
  };
}

function streamChatMessagePollingFallback(
  _assistantMessageId: string,
  callbacks: StreamChatMessageCallbacks,
  options: { jobId?: string },
): StreamHandle {
  const abortCtrl = new AbortController();

  if (options.jobId) {
    const jobId = options.jobId;
    waitForCodegenResult(jobId, { signal: abortCtrl.signal })
      .then((code) => {
        callbacks.onCode?.(code);
        const payload: ChatDonePayload = { phase: "codegen_done", codegen_job_id: jobId };
        callbacks.onDone?.(payload);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError")
          return;
        const msg = err instanceof Error ? err.message : "ポーリング失敗";
        const payload: ChatFailedPayload = { phase: "chat_failed", error: msg };
        callbacks.onFailed?.(payload);
      });
  }

  return {
    abort: () => {
      abortCtrl.abort();
    },
  };
}

async function fetchJobStatus(
  jobId: string,
  signal?: AbortSignal,
): Promise<JobStatusResponse> {
  const res = await fetch(`/api/v1/jobs/${encodeURIComponent(jobId)}`, {
    credentials: "include",
    signal,
  });
  if (!res.ok) {
    throw new Error(await readErrorMessage(res));
  }
  const raw: unknown = await res.json();
  const parsed = JobStatusResponseSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error("ジョブ状態のスキーマが不正です");
  }
  return parsed.data;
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

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("aborted", "AbortError"));
      return;
    }
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onAbort = () => {
      if (timer != null)
        clearTimeout(timer);
      reject(new DOMException("aborted", "AbortError"));
    };
    timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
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

async function readErrorMessage(response: Response): Promise<string> {
  const fallback = `チャットリクエストに失敗しました (${response.status})`;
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
