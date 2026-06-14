import type { WorkspaceFile } from "../state/workspace-store";
import type {
  ChatFeedbackDecision,
  ChatFeedbackResponse,
} from "@/app/api/v1/chat/messages/[messageId]/feedback/schema";
import type {
  ChatCodeResponse,
  ChatMessageResponse,
  JobStatusResponse,
} from "@/app/api/v1/chat/messages/schema";
import {
  ChatFeedbackResponseSchema,
} from "@/app/api/v1/chat/messages/[messageId]/feedback/schema";
import {
  ChatCodeResponseSchema,
  ChatMessageResponseSchema,
  JobStatusResponseSchema,
} from "@/app/api/v1/chat/messages/schema";
import { logEditorEvent } from "../../../shared/utils/editor-logger";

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

/** 生成コードを持つ assistant message に採否フィードバックを送る。 */
export async function sendChatFeedback(
  assistantMessageId: string,
  decision: ChatFeedbackDecision,
  appliedPaths?: string[],
  workspaceManifestKey?: string,
): Promise<ChatFeedbackResponse> {
  const response = await fetch(`/api/v1/chat/messages/${encodeURIComponent(assistantMessageId)}/feedback`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      decision,
      ...(appliedPaths ? { appliedPaths } : {}),
      ...(workspaceManifestKey ? { workspaceManifestKey } : {}),
    }),
  });

  if (!response.ok) {
    throw new Error(await readErrorMessage(response));
  }

  const rawData: unknown = await response.json();
  const parsed = ChatFeedbackResponseSchema.safeParse(rawData);
  if (!parsed.success) {
    throw new Error("採否フィードバック応答のスキーマが不正です");
  }
  return parsed.data;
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
export async function waitForCodegenResult(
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

/** codegen 適用直前の snapshot へ workspace files を戻す。 */
export function revertChatCodeChanges(
  snapshot: Map<string, WorkspaceFile>,
  store: {
    files: Map<string, WorkspaceFile>
    createFile: (path: string, content: string) => void
    updateFile: (path: string, content: string) => void
    deleteFile: (path: string) => void
  },
): void {
  for (const [path, snapshotFile] of snapshot) {
    const current = store.files.get(path);
    if (!current) {
      store.createFile(path, snapshotFile.content);
      continue;
    }
    if (current.content !== snapshotFile.content) {
      store.updateFile(path, snapshotFile.content);
    }
  }

  for (const path of store.files.keys()) {
    if (!snapshot.has(path)) {
      store.deleteFile(path);
    }
  }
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
