import type { WorkspaceFile } from "../state/workspace-store";
import type { ChatMessageResponse } from "@/app/api/v1/chat/messages/schema";
import { ChatMessageResponseSchema } from "@/app/api/v1/chat/messages/schema";
import { logEditorEvent } from "../../../shared/utils/editor-logger";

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
 * Send a chat message with workspace context to the Go backend (via Next.js API proxy).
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
    responseType: data.response_type,
    filesChanged: data.code?.files.length ?? 0,
    duration: Date.now() - startedAt,
    error: null,
  });

  return data;
}

/**
 * Apply code changes from LLM response to the workspace store.
 */
export function applyChatCodeChanges(
  response: ChatMessageResponse,
  actions: {
    createFile: (path: string, content: string) => void
    updateFile: (path: string, content: string) => void
    deleteFile: (path: string) => void
  },
): number {
  if (!response.code) {
    return 0;
  }

  let applied = 0;
  for (const fileChange of response.code.files) {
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
