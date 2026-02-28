import type { WorkspaceFile } from "../stores/workspace-store";

import { del, get, set } from "idb-keyval";

const SCHEMA_VERSION = 1;

export type PersistedWorkspace = {
  schemaVersion: number
  files: Array<{ path: string, content: string, language: string, readOnly?: boolean }>
  directories: string[]
  activeFilePath: string | null
  savedAt: number
};

function storageKey(projectId: string): string {
  return `workspace:${projectId}`;
}

export async function loadWorkspace(projectId: string): Promise<PersistedWorkspace | null> {
  try {
    const data = await get<PersistedWorkspace>(storageKey(projectId));
    if (!data)
      return null;
    if (data.schemaVersion !== SCHEMA_VERSION)
      return null;
    return data;
  }
  catch {
    return null;
  }
}

export async function saveWorkspace(
  projectId: string,
  files: Map<string, WorkspaceFile>,
  directories: Set<string>,
  activeFilePath: string | null,
): Promise<void> {
  const serializedFiles = Array.from(files.values()).map((f) => {
    const entry: PersistedWorkspace["files"][number] = {
      path: f.path,
      content: f.content,
      language: f.language,
    };
    if (f.readOnly) {
      entry.readOnly = true;
    }
    return entry;
  });

  const data: PersistedWorkspace = {
    schemaVersion: SCHEMA_VERSION,
    files: serializedFiles,
    directories: Array.from(directories),
    activeFilePath,
    savedAt: Date.now(),
  };

  await set(storageKey(projectId), data);
}

export async function clearWorkspace(projectId: string): Promise<void> {
  await del(storageKey(projectId));
}
