import type { WorkspaceFile } from "../stores/workspace-store";

import { del, get, set } from "idb-keyval";

const SCHEMA_VERSION = 1;

export type PersistedWorkspace = {
  schemaVersion: 1
  files: Array<{ path: string, content: string, language: string, readOnly?: boolean }>
  directories: string[]
  activeFilePath: string | null
  savedAt: number
};

function storageKey(projectId: string): string {
  return `workspace:${projectId}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isWorkspaceFileRecord(value: unknown): value is { path: string, content: string, language: string, readOnly?: boolean } {
  if (!isRecord(value))
    return false;

  if (typeof value.path !== "string" || typeof value.content !== "string" || typeof value.language !== "string")
    return false;

  if (value.readOnly !== undefined && typeof value.readOnly !== "boolean")
    return false;

  return true;
}

function isPersistedWorkspaceV1Current(value: unknown): value is PersistedWorkspace {
  if (!isRecord(value))
    return false;

  if (value.schemaVersion !== SCHEMA_VERSION)
    return false;

  if (!Array.isArray(value.files) || value.files.some(file => !isWorkspaceFileRecord(file)))
    return false;

  if (!Array.isArray(value.directories) || value.directories.some(dir => typeof dir !== "string"))
    return false;

  if (value.activeFilePath !== null && typeof value.activeFilePath !== "string")
    return false;

  if (typeof value.savedAt !== "number")
    return false;

  return true;
}

type MigrationFn = (raw: unknown) => PersistedWorkspace | null;
const MIGRATIONS: Partial<Record<number, MigrationFn>> = {};

export async function loadWorkspace(projectId: string): Promise<PersistedWorkspace | null> {
  try {
    const raw = await get<unknown>(storageKey(projectId));
    if (!raw)
      return null;

    if (isPersistedWorkspaceV1Current(raw))
      return raw;

    // Future hook: when schema changes, add a migrator in MIGRATIONS.
    if (!isRecord(raw) || typeof raw.schemaVersion !== "number")
      return null;
    const migration = MIGRATIONS[raw.schemaVersion];
    if (!migration)
      return null;
    return migration(raw);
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
