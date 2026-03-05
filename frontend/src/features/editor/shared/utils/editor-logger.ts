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
  // `no-console` lint rule allows only warn/error in this codebase.
  if (level === "warn" || level === "info") {
    console.warn(serialized);
  }
}
