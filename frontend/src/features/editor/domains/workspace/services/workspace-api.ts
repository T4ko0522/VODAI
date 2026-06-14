import type { WorkspaceFile } from "../state/workspace-store";
import { logEditorEvent, toErrorMessage } from "../../../shared/utils/editor-logger";

export type ApiWorkspaceFile = {
  path: string
  content: string
  language: string
  data_url?: string
  mime_type?: string
  storage_object_key?: string
};

export type SaveTrigger = "auto-debounce" | "export-prep" | "retry";

type LoadWorkspaceApiResponse = {
  saved_at: string
  files: ApiWorkspaceFile[]
};

type SaveWorkspaceApiResponse = {
  saved_at: string
  object_key_manifest?: string
};

export type RemoteWorkspacePayload = {
  savedAt: string
  files: ApiWorkspaceFile[]
};

export async function loadWorkspaceFromApi(projectId: string): Promise<RemoteWorkspacePayload | null> {
  const startedAt = Date.now();
  try {
    const response = await fetch(`/api/v1/projects/${projectId}/workspace/load`, {
      method: "GET",
      credentials: "include",
      cache: "no-store",
    });
    if (response.status === 404) {
      logEditorEvent("info", "editor.api.load", {
        projectId,
        fileCount: 0,
        duration: Date.now() - startedAt,
        error: null,
      });
      return null;
    }
    if (!response.ok) {
      throw new Error(await readErrorMessage(response));
    }
    const data = (await response.json()) as Partial<LoadWorkspaceApiResponse>;
    if (!data || typeof data.saved_at !== "string" || !Array.isArray(data.files)) {
      throw new Error("Workspace load response が不正です");
    }
    const files = data.files.filter(file =>
      !!file
      && typeof file.path === "string"
      && typeof file.content === "string"
      && typeof file.language === "string");
    logEditorEvent("info", "editor.api.load", {
      projectId,
      fileCount: files.length,
      duration: Date.now() - startedAt,
      error: null,
    });
    return {
      savedAt: data.saved_at,
      files,
    };
  }
  catch (error) {
    logEditorEvent("warn", "editor.api.load", {
      projectId,
      fileCount: 0,
      duration: Date.now() - startedAt,
      error: toErrorMessage(error),
    });
    return null;
  }
}

/**
 * dataUrl がストレージの object_key (file_key) らしきかを判定する。
 * 明確な URL スキーム (http/https/blob/data) 以外で、`artifacts/` 等のストレージ prefix を
 * 持つ文字列を file_key とみなす。
 */
function looksLikeObjectKey(dataUrl: string): boolean {
  if (!dataUrl)
    return false;
  if (dataUrl.startsWith("http://") || dataUrl.startsWith("https://"))
    return false;
  if (dataUrl.startsWith("blob:") || dataUrl.startsWith("data:"))
    return false;
  return dataUrl.startsWith("artifacts/");
}

function serializeWorkspaceFiles(files: Map<string, WorkspaceFile>): ApiWorkspaceFile[] {
  return Array.from(files.values())
    .filter((file) => {
      if (!file.path.startsWith("public/"))
        return true;
      // public/ はストレージ参照がある場合のみ保存（バイナリ転送なし）
      return !!file.storageObjectKey;
    })
    .map((file) => {
      const entry: ApiWorkspaceFile = {
        path: file.path,
        content: file.content,
        language: file.language,
      };
      // storageObjectKey があればバイナリ再送不要（ストレージ参照で保存）
      if (file.storageObjectKey) {
        entry.storage_object_key = file.storageObjectKey;
        entry.mime_type = file.mimeType;
      }
      else if (file.dataUrl) {
        if (file.dataUrl.startsWith("data:")) {
          // base64 data URL → バイナリデータとして送信
          entry.data_url = file.dataUrl;
          entry.mime_type = file.mimeType;
        }
        else if (looksLikeObjectKey(file.dataUrl)) {
          // dataUrl に object_key (file_key) が埋め込まれているケース
          entry.storage_object_key = file.dataUrl;
          entry.mime_type = file.mimeType;
        }
        // 署名付き URL（https://...）や blob: は storageObjectKey がない場合スキップ（通常起きない）
      }
      return entry;
    })
    .sort((a, b) => a.path.localeCompare(b.path));
}

export async function saveWorkspaceToApi(
  projectId: string,
  files: Map<string, WorkspaceFile>,
  options?: { trigger?: SaveTrigger },
): Promise<{ savedAt: string, manifestKey: string | null }> {
  const startedAt = Date.now();
  const trigger: SaveTrigger = options?.trigger ?? "auto-debounce";
  const payloadFiles = serializeWorkspaceFiles(files);
  if (payloadFiles.length === 0) {
    throw new Error("保存対象ファイルがありません");
  }

  const response = await fetch(`/api/v1/projects/${projectId}/workspace/save`, {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      files: payloadFiles,
    }),
  });

  if (!response.ok) {
    const message = await readErrorMessage(response);
    logEditorEvent("error", "editor.api.save", {
      projectId,
      fileCount: payloadFiles.length,
      duration: Date.now() - startedAt,
      error: message,
      trigger,
    });
    throw new Error(message);
  }

  const data = (await response.json()) as Partial<SaveWorkspaceApiResponse>;
  if (!data || typeof data.saved_at !== "string") {
    throw new Error("Workspace save response が不正です");
  }

  logEditorEvent("info", "editor.api.save", {
    projectId,
    fileCount: payloadFiles.length,
    duration: Date.now() - startedAt,
    error: null,
    trigger,
  });
  return {
    savedAt: data.saved_at,
    manifestKey: typeof data.object_key_manifest === "string" ? data.object_key_manifest : null,
  };
}

async function readErrorMessage(response: Response): Promise<string> {
  const fallback = `保存に失敗しました (${response.status})`;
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
