export const SCRATCH_PROJECT_ID = "__scratch__";
const SCRATCH_SESSION_STORAGE_KEY = "vodai:editor:scratch-session-id";

function createSessionId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `scratch-${Math.random().toString(36).slice(2)}`;
}

export function isScratchProjectId(projectId: string | null | undefined): boolean {
  return projectId === SCRATCH_PROJECT_ID;
}

export function toEditorProjectId(projectId: string | null | undefined): string {
  return projectId ?? SCRATCH_PROJECT_ID;
}

export function toWorkspacePersistenceProjectId(projectId: string): string {
  if (!isScratchProjectId(projectId)) {
    return projectId;
  }

  if (typeof window === "undefined" || typeof sessionStorage === "undefined") {
    return `${SCRATCH_PROJECT_ID}:server`;
  }

  const current = sessionStorage.getItem(SCRATCH_SESSION_STORAGE_KEY);
  if (current) {
    return `${SCRATCH_PROJECT_ID}:${current}`;
  }

  const next = createSessionId();
  sessionStorage.setItem(SCRATCH_SESSION_STORAGE_KEY, next);
  return `${SCRATCH_PROJECT_ID}:${next}`;
}
