import type { WorkspaceFile } from "../state/workspace-store";

import { del, get, set } from "idb-keyval";
import { logEditorEvent, toErrorMessage } from "../../../shared/utils/editor-logger";
import { toWorkspacePersistenceProjectId } from "../../project/utils/project-id";

const SCHEMA_VERSION = 1;

export type PersistedWorkspace = {
  schemaVersion: 1
  files: Array<{ path: string, content: string, language: string, readOnly?: boolean, dataUrl?: string, mimeType?: string, storageObjectKey?: string }>
  directories: string[]
  activeFilePath: string | null
  savedAt: number
};

function storageKey(projectId: string): string {
  return `workspace:${toWorkspacePersistenceProjectId(projectId)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isWorkspaceFileRecord(value: unknown): value is { path: string, content: string, language: string, readOnly?: boolean, dataUrl?: string, mimeType?: string } {
  if (!isRecord(value))
    return false;

  if (typeof value.path !== "string" || typeof value.content !== "string" || typeof value.language !== "string")
    return false;

  if (value.readOnly !== undefined && typeof value.readOnly !== "boolean")
    return false;

  if (value.dataUrl !== undefined && typeof value.dataUrl !== "string")
    return false;

  if (value.mimeType !== undefined && typeof value.mimeType !== "string")
    return false;

  if (value.storageObjectKey !== undefined && typeof value.storageObjectKey !== "string")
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
  const startedAt = Date.now();
  try {
    const raw = await get<unknown>(storageKey(projectId));
    if (!raw) {
      logEditorEvent("info", "editor.indexeddb.load", {
        projectId,
        fileCount: 0,
        duration: Date.now() - startedAt,
        error: null,
      });
      return null;
    }

    if (isPersistedWorkspaceV1Current(raw)) {
      logEditorEvent("info", "editor.indexeddb.load", {
        projectId,
        fileCount: raw.files.length,
        duration: Date.now() - startedAt,
        error: null,
      });
      return raw;
    }

    // Future hook: when schema changes, add a migrator in MIGRATIONS.
    if (!isRecord(raw) || typeof raw.schemaVersion !== "number") {
      logEditorEvent("warn", "editor.indexeddb.load", {
        projectId,
        fileCount: 0,
        duration: Date.now() - startedAt,
        error: "Invalid persisted workspace payload",
      });
      return null;
    }
    const migration = MIGRATIONS[raw.schemaVersion];
    if (!migration) {
      logEditorEvent("warn", "editor.indexeddb.load", {
        projectId,
        fileCount: 0,
        duration: Date.now() - startedAt,
        error: `Unsupported schema version: ${raw.schemaVersion}`,
      });
      return null;
    }
    const migrated = migration(raw);
    if (!migrated) {
      logEditorEvent("warn", "editor.indexeddb.load", {
        projectId,
        fileCount: 0,
        duration: Date.now() - startedAt,
        error: `Migration failed for schema version: ${raw.schemaVersion}`,
      });
      return null;
    }
    logEditorEvent("info", "editor.indexeddb.load", {
      projectId,
      fileCount: migrated.files.length,
      duration: Date.now() - startedAt,
      error: null,
    });
    return migrated;
  }
  catch (error) {
    logEditorEvent("error", "editor.indexeddb.load", {
      projectId,
      fileCount: 0,
      duration: Date.now() - startedAt,
      error: toErrorMessage(error),
    });
    return null;
  }
}

export async function saveWorkspace(
  projectId: string,
  files: Map<string, WorkspaceFile>,
  directories: Set<string>,
  activeFilePath: string | null,
): Promise<void> {
  const startedAt = Date.now();
  const serializedFiles = Array.from(files.values()).map((f) => {
    const entry: PersistedWorkspace["files"][number] = {
      path: f.path,
      content: f.content,
      language: f.language,
    };
    if (f.readOnly) {
      entry.readOnly = true;
    }
    if (f.dataUrl) {
      entry.dataUrl = f.dataUrl;
      entry.mimeType = f.mimeType;
    }
    if (f.storageObjectKey) {
      entry.storageObjectKey = f.storageObjectKey;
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

  try {
    await set(storageKey(projectId), data);
  }
  catch (error) {
    logEditorEvent("error", "editor.indexeddb.save", {
      projectId,
      fileCount: serializedFiles.length,
      duration: Date.now() - startedAt,
      error: toErrorMessage(error),
    });
    throw error;
  }
}

export async function clearWorkspace(projectId: string): Promise<void> {
  await del(storageKey(projectId));
}
