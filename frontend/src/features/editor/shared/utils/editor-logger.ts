export type EditorLogLevel = "info" | "warn" | "error";

type EditorLogPayload = {
  projectId: string
  [key: string]: unknown
};

function normalizeProjectId(projectId: string | null | undefined): string {
  if (!projectId)
    return "__unknown__";
  return projectId;
}

export function toErrorMessage(error: unknown): string {
  if (error instanceof Error)
    return error.message;
  return String(error);
}

export function logEditorEvent(
  level: EditorLogLevel,
  event: string,
  payload: Omit<EditorLogPayload, "projectId"> & { projectId: string | null | undefined },
): void {
  const record = {
    event,
    ts: new Date().toISOString(),
    ...payload,
    projectId: normalizeProjectId(payload.projectId),
  };

  const serialized = JSON.stringify(record);
  if (level === "error") {
    console.error(serialized);
    return;
  }
  if (level === "warn") {
    console.warn(serialized);
    return;
  }
  if (level === "info") {
    // info レベルは情報ログとして出すため console.info を使用 (warn 経路と区別する)
    // eslint-disable-next-line no-console -- info ログを意図的に分離 (#13)
    console.info(serialized);
  }
}
