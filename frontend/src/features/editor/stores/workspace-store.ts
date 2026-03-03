import { create } from "zustand";
import { isScratchProjectId } from "../utils/project-id";
import { loadWorkspaceFromApi, saveWorkspaceToApi } from "../utils/workspace-api";
import { clearWorkspace, loadWorkspace, saveWorkspace } from "../utils/workspace-persistence";
import { DEFAULT_TEMPLATE_FILES } from "./workspace-template";

/** テンプレート用静的アセットを fetch し、URL → dataUrl の Map を返す。失敗した URL は含まれない。 */
async function fetchTemplateAssetDataUrls(urls: string[]): Promise<Map<string, string>> {
  const entries = await Promise.all(
    urls.map(async (url): Promise<[string, string] | null> => {
      try {
        const res = await fetch(url);
        if (!res.ok)
          return null;
        const blob = await res.blob();
        return new Promise((resolve, _reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve([url, reader.result as string]);
          reader.onerror = () => resolve(null);
          reader.readAsDataURL(blob);
        });
      }
      catch {
        return null;
      }
    }),
  );
  const map = new Map<string, string>();
  for (const e of entries) {
    if (e)
      map.set(e[0], e[1]);
  }
  return map;
}

export type WorkspaceFile = {
  path: string
  content: string
  language: string
  readOnly?: boolean
  dataUrl?: string
  mimeType?: string
};

export type HydrationState = "idle" | "loading" | "ready" | "error";

type WorkspaceState = {
  files: Map<string, WorkspaceFile>
  directories: Set<string>
  activeFilePath: string | null
  hydrationState: HydrationState
  projectId: string | null
  hasMultiTabConflict: boolean
  remoteSaveState: "idle" | "saving" | "success" | "error"
  lastRemoteSavedAt: string | null
  remoteSaveError: string | null

  // Actions
  initFromTemplate: () => Promise<void>
  hydrateWorkspace: (projectId: string) => Promise<void>
  resetWorkspace: () => Promise<void>
  createFile: (path: string, content: string) => void
  createBinaryFile: (path: string, dataUrl: string, mimeType: string) => void
  updateFile: (path: string, content: string) => void
  deleteFile: (path: string) => void
  renameFile: (oldPath: string, newPath: string) => void
  createDirectory: (path: string) => void
  deleteDirectory: (path: string) => void
  renameDirectory: (oldPath: string, newPath: string) => void
  movePath: (oldPath: string, newPath: string) => void
  setActiveFile: (path: string | null) => void
  getFile: (path: string) => WorkspaceFile | undefined
  getFilesByDirectory: (dir: string) => WorkspaceFile[]
  /**
   * package.json の dependencies を更新する唯一の公式経路。
   * readOnly ガードを bypass するため、PanelPackages 以外から呼ばない。
   */
  setPackageDependencies: (changes: Array<{ name: string, version: string | null }>) => void
  saveWorkspaceToServer: () => Promise<boolean>
};

const REMOTE_DIRTY_STATE = {
  remoteSaveState: "idle" as const,
  lastRemoteSavedAt: null,
  remoteSaveError: null,
};

function normalizePath(path: string): string {
  const replaced = path
    .replace(/\\/g, "/")
    .replace(/^\.?\//, "")
    .replace(/\/+/g, "/")
    .replace(/\/$/, "")
    .trim();
  const parts = replaced.split("/");
  const safe: string[] = [];
  for (const part of parts) {
    if (part === ".." || part === ".")
      continue;
    if (part)
      safe.push(part);
  }
  return safe.join("/");
}

function dirname(path: string): string {
  const normalized = normalizePath(path);
  const idx = normalized.lastIndexOf("/");
  return idx > 0 ? normalized.slice(0, idx) : "";
}

function collectAncestorDirs(path: string): string[] {
  const normalized = normalizePath(path);
  if (!normalized)
    return [];
  const parts = normalized.split("/");
  const dirs: string[] = [];
  for (let i = 1; i <= parts.length; i++) {
    dirs.push(parts.slice(0, i).join("/"));
  }
  return dirs;
}

/** ファイルが 0 個でも常に維持するディレクトリ */
const PERMANENT_DIRS = ["public", "public/media", "public/fonts", "public/audio"];

function rebuildDirectorySet(files: Map<string, WorkspaceFile>, existing?: Set<string>): Set<string> {
  const next = new Set<string>();
  for (const dir of PERMANENT_DIRS) {
    next.add(dir);
  }
  if (existing) {
    for (const dir of existing) {
      next.add(normalizePath(dir));
    }
  }
  for (const filePath of files.keys()) {
    const dir = dirname(filePath);
    for (const ancestor of collectAncestorDirs(dir)) {
      next.add(ancestor);
    }
  }
  next.delete("");
  return next;
}

const BINARY_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "svg",
  "bmp",
  "ico",
  "avif",
  "mp4",
  "webm",
  "mov",
  "avi",
  "mkv",
  "mp3",
  "wav",
  "ogg",
  "flac",
  "aac",
  "m4a",
  "ttf",
  "otf",
  "woff",
  "woff2",
  "eot",
]);

function inferLanguage(path: string): string {
  const ext = path.split(".").pop()?.toLowerCase();
  if (ext && BINARY_EXTENSIONS.has(ext))
    return "binary";
  switch (ext) {
    case "ts":
    case "tsx":
      return "typescript";
    case "js":
    case "jsx":
      return "javascript";
    case "css":
      return "css";
    case "json":
      return "json";
    case "html":
      return "html";
    default:
      return "plaintext";
  }
}

let currentHydrateVersion = 0;

const LOCK_HEARTBEAT_MS = 5000;
const LOCK_STALE_MS = 15000;
const LOCK_STORAGE_PREFIX = "vodai:workspace:lock:";
const MULTITAB_LISTENER_KEY = "__vodai_workspace_multitab_listener_registered__";

type WorkspaceLockPayload = {
  tabId: string
  updatedAt: number
};

const browserTabId
  = typeof window !== "undefined"
    ? (typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `tab-${Math.random().toString(36).slice(2)}`)
    : "server";

let lockHeartbeatTimer: ReturnType<typeof setInterval> | null = null;
let currentLockProjectId: string | null = null;
let setMultiTabConflictState: ((hasConflict: boolean) => void) | null = null;

function lockStorageKey(projectId: string): string {
  return `${LOCK_STORAGE_PREFIX}${projectId}`;
}

function parseLock(raw: string | null): WorkspaceLockPayload | null {
  if (!raw)
    return null;
  try {
    const parsed = JSON.parse(raw) as Partial<WorkspaceLockPayload>;
    if (typeof parsed.tabId !== "string" || typeof parsed.updatedAt !== "number")
      return null;
    return { tabId: parsed.tabId, updatedAt: parsed.updatedAt };
  }
  catch {
    return null;
  }
}

function hasValidLock(lock: WorkspaceLockPayload | null, now: number): boolean {
  return !!lock && now - lock.updatedAt < LOCK_STALE_MS;
}

function tryAcquireWorkspaceLock(projectId: string): boolean {
  if (typeof window === "undefined")
    return true;

  const key = lockStorageKey(projectId);
  const now = Date.now();
  const current = parseLock(window.localStorage.getItem(key));
  if (hasValidLock(current, now) && current!.tabId !== browserTabId) {
    return false;
  }

  const next: WorkspaceLockPayload = { tabId: browserTabId, updatedAt: now };
  window.localStorage.setItem(key, JSON.stringify(next));
  const confirmed = parseLock(window.localStorage.getItem(key));
  return confirmed?.tabId === browserTabId;
}

function releaseWorkspaceLock(projectId: string): void {
  if (typeof window === "undefined")
    return;
  const key = lockStorageKey(projectId);
  const current = parseLock(window.localStorage.getItem(key));
  if (current?.tabId === browserTabId) {
    window.localStorage.removeItem(key);
  }
}

function stopLockHeartbeat(): void {
  if (!lockHeartbeatTimer)
    return;
  clearInterval(lockHeartbeatTimer);
  lockHeartbeatTimer = null;
}

function ensureLockHeartbeat(projectId: string): void {
  if (typeof window === "undefined")
    return;
  if (currentLockProjectId === projectId && lockHeartbeatTimer)
    return;

  stopLockHeartbeat();
  currentLockProjectId = projectId;
  lockHeartbeatTimer = setInterval(() => {
    if (!currentLockProjectId)
      return;
    const lockHeld = tryAcquireWorkspaceLock(currentLockProjectId);
    setMultiTabConflictState?.(!lockHeld);
  }, LOCK_HEARTBEAT_MS);
}

function switchWorkspaceLock(projectId: string | null): boolean {
  if (typeof window === "undefined")
    return true;

  if (currentLockProjectId && currentLockProjectId !== projectId) {
    releaseWorkspaceLock(currentLockProjectId);
  }

  if (!projectId) {
    stopLockHeartbeat();
    currentLockProjectId = null;
    return true;
  }

  const acquired = tryAcquireWorkspaceLock(projectId);
  if (acquired) {
    ensureLockHeartbeat(projectId);
  }
  else {
    stopLockHeartbeat();
    currentLockProjectId = projectId;
  }
  return acquired;
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  files: new Map(),
  directories: new Set(),
  activeFilePath: null,
  hydrationState: "idle" as HydrationState,
  projectId: null,
  hasMultiTabConflict: false,
  remoteSaveState: "idle",
  lastRemoteSavedAt: null,
  remoteSaveError: null,

  hydrateWorkspace: async (projectId: string) => {
    const hydrateVersion = ++currentHydrateVersion;
    const lockAcquired = switchWorkspaceLock(projectId);
    set({
      hydrationState: "loading",
      projectId,
      hasMultiTabConflict: !lockAcquired,
      remoteSaveState: "idle",
      lastRemoteSavedAt: null,
      remoteSaveError: null,
    });
    try {
      const canLoadRemote = !isScratchProjectId(projectId);
      if (canLoadRemote) {
        const remote = await loadWorkspaceFromApi(projectId);
        if (hydrateVersion !== currentHydrateVersion)
          return;
        if (remote) {
          const files = new Map<string, WorkspaceFile>();
          for (const f of remote.files) {
            const file: WorkspaceFile = {
              path: f.path,
              content: f.content,
              language: f.language,
            };
            if (f.data_url) {
              file.dataUrl = f.data_url;
              file.mimeType = f.mime_type;
            }
            files.set(f.path, file);
          }
          const directories = rebuildDirectorySet(files);
          const firstFilePath = files.keys().next().value ?? null;
          set({
            files,
            directories,
            activeFilePath: firstFilePath,
            hydrationState: "ready",
            lastRemoteSavedAt: remote.savedAt,
          });
          void saveWorkspace(projectId, files, directories, firstFilePath);
          return;
        }
      }

      const persisted = await loadWorkspace(projectId);
      // Guard: another hydration was triggered while we were loading
      if (hydrateVersion !== currentHydrateVersion)
        return;
      if (persisted) {
        const files = new Map<string, WorkspaceFile>();
        for (const f of persisted.files) {
          const file: WorkspaceFile = {
            path: f.path,
            content: f.content,
            language: f.language,
          };
          if (f.readOnly) {
            file.readOnly = true;
          }
          if (f.dataUrl) {
            file.dataUrl = f.dataUrl;
            file.mimeType = f.mimeType;
          }
          files.set(f.path, file);
        }
        const directories = new Set(persisted.directories);
        set({
          files,
          directories: rebuildDirectorySet(files, directories),
          activeFilePath: persisted.activeFilePath,
          hydrationState: "ready",
        });
      }
      else {
        await get().initFromTemplate();
        set({ hydrationState: "ready" });
      }
    }
    catch {
      if (hydrateVersion !== currentHydrateVersion)
        return;
      await get().initFromTemplate();
      set({ hydrationState: "ready" });
    }
  },

  resetWorkspace: async () => {
    const { projectId } = get();
    await get().initFromTemplate();
    set({ hydrationState: "ready" });
    if (projectId) {
      void clearWorkspace(projectId);
    }
  },

  initFromTemplate: async () => {
    const files = new Map<string, WorkspaceFile>();
    const assetPaths = DEFAULT_TEMPLATE_FILES.filter(t => t.templateAssetPath).map(t => t.templateAssetPath!);
    const dataUrlByPath = await fetchTemplateAssetDataUrls(assetPaths);

    for (const tmpl of DEFAULT_TEMPLATE_FILES) {
      const file: WorkspaceFile = {
        path: tmpl.path,
        content: tmpl.content,
        language: tmpl.language,
      };
      if (tmpl.readOnly) {
        file.readOnly = true;
      }
      if (tmpl.dataUrl) {
        file.dataUrl = tmpl.dataUrl;
        file.mimeType = tmpl.mimeType;
      }
      else if (tmpl.templateAssetPath) {
        const dataUrl = dataUrlByPath.get(tmpl.templateAssetPath);
        if (dataUrl)
          file.dataUrl = dataUrl;
        if (tmpl.mimeType)
          file.mimeType = tmpl.mimeType;
      }
      files.set(tmpl.path, file);
    }
    // テンプレートでも表示したい空フォルダ（中身がなくても維持する）
    const initialEmptyDirs = new Set<string>(["public", "public/media", "public/fonts", "public/audio"]);
    set({ files, directories: rebuildDirectorySet(files, initialEmptyDirs), activeFilePath: null });
  },

  createFile: (path, content) => {
    set((state) => {
      const normalizedPath = normalizePath(path);
      if (!normalizedPath)
        return state;
      const existing = state.files.get(normalizedPath);
      if (existing?.readOnly)
        return state;
      const next = new Map(state.files);
      next.set(normalizedPath, { path: normalizedPath, content, language: inferLanguage(normalizedPath) });
      return { files: next, directories: rebuildDirectorySet(next, state.directories), ...REMOTE_DIRTY_STATE };
    });
  },

  createBinaryFile: (path, dataUrl, mimeType) => {
    set((state) => {
      const normalizedPath = normalizePath(path);
      if (!normalizedPath)
        return state;
      const existing = state.files.get(normalizedPath);
      if (existing?.readOnly)
        return state;
      const next = new Map(state.files);
      next.set(normalizedPath, {
        path: normalizedPath,
        content: "",
        language: "binary",
        dataUrl,
        mimeType,
      });
      return { files: next, directories: rebuildDirectorySet(next, state.directories), ...REMOTE_DIRTY_STATE };
    });
  },

  updateFile: (path, content) => {
    set((state) => {
      const existing = state.files.get(path);
      if (!existing || existing.readOnly)
        return state;
      const next = new Map(state.files);
      next.set(path, { ...existing, content });
      return { files: next, ...REMOTE_DIRTY_STATE };
    });
  },

  deleteFile: (path) => {
    set((state) => {
      const normalizedPath = normalizePath(path);
      const existing = state.files.get(normalizedPath);
      if (existing?.readOnly)
        return state;
      const next = new Map(state.files);
      next.delete(normalizedPath);
      const activeFilePath = state.activeFilePath === normalizedPath ? null : state.activeFilePath;
      return { files: next, directories: rebuildDirectorySet(next, state.directories), activeFilePath, ...REMOTE_DIRTY_STATE };
    });
  },

  renameFile: (oldPath, newPath) => {
    set((state) => {
      const normalizedOldPath = normalizePath(oldPath);
      const normalizedNewPath = normalizePath(newPath);
      if (!normalizedOldPath || !normalizedNewPath)
        return state;
      const existing = state.files.get(normalizedOldPath);
      if (!existing || existing.readOnly)
        return state;
      const next = new Map(state.files);
      next.delete(normalizedOldPath);
      next.set(normalizedNewPath, { ...existing, path: normalizedNewPath, language: inferLanguage(normalizedNewPath) });
      const activeFilePath = state.activeFilePath === normalizedOldPath ? normalizedNewPath : state.activeFilePath;
      return { files: next, directories: rebuildDirectorySet(next, state.directories), activeFilePath, ...REMOTE_DIRTY_STATE };
    });
  },

  createDirectory: (path) => {
    set((state) => {
      const normalizedPath = normalizePath(path);
      if (!normalizedPath)
        return state;
      const directories = new Set(state.directories);
      for (const ancestor of collectAncestorDirs(normalizedPath)) {
        directories.add(ancestor);
      }
      return { directories, ...REMOTE_DIRTY_STATE };
    });
  },

  deleteDirectory: (path) => {
    set((state) => {
      const normalizedPath = normalizePath(path);
      if (!normalizedPath)
        return state;
      for (const [filePath, file] of state.files) {
        if ((filePath === normalizedPath || filePath.startsWith(`${normalizedPath}/`)) && file.readOnly)
          return state;
      }
      const nextFiles = new Map<string, WorkspaceFile>();
      for (const [filePath, file] of state.files) {
        if (filePath !== normalizedPath && !filePath.startsWith(`${normalizedPath}/`)) {
          nextFiles.set(filePath, file);
        }
      }
      const activeFilePath = state.activeFilePath && (state.activeFilePath === normalizedPath || state.activeFilePath.startsWith(`${normalizedPath}/`))
        ? null
        : state.activeFilePath;
      return { files: nextFiles, directories: rebuildDirectorySet(nextFiles, state.directories), activeFilePath, ...REMOTE_DIRTY_STATE };
    });
  },

  renameDirectory: (oldPath, newPath) => {
    set((state) => {
      const normalizedOldPath = normalizePath(oldPath);
      const normalizedNewPath = normalizePath(newPath);
      if (!normalizedOldPath || !normalizedNewPath || normalizedOldPath === normalizedNewPath)
        return state;
      for (const [filePath, file] of state.files) {
        if ((filePath === normalizedOldPath || filePath.startsWith(`${normalizedOldPath}/`)) && file.readOnly)
          return state;
      }

      const nextFiles = new Map<string, WorkspaceFile>();
      for (const [filePath, file] of state.files) {
        if (filePath === normalizedOldPath || filePath.startsWith(`${normalizedOldPath}/`)) {
          const suffix = filePath.slice(normalizedOldPath.length);
          const movedPath = `${normalizedNewPath}${suffix}`;
          nextFiles.set(movedPath, { ...file, path: movedPath, language: inferLanguage(movedPath) });
          continue;
        }
        nextFiles.set(filePath, file);
      }

      const activeFilePath = state.activeFilePath && (state.activeFilePath === normalizedOldPath || state.activeFilePath.startsWith(`${normalizedOldPath}/`))
        ? `${normalizedNewPath}${state.activeFilePath.slice(normalizedOldPath.length)}`
        : state.activeFilePath;

      const directories = rebuildDirectorySet(nextFiles, state.directories);
      for (const ancestor of collectAncestorDirs(normalizedNewPath)) {
        directories.add(ancestor);
      }

      return { files: nextFiles, directories, activeFilePath, ...REMOTE_DIRTY_STATE };
    });
  },

  movePath: (oldPath, newPath) => {
    const normalizedOldPath = normalizePath(oldPath);
    const normalizedNewPath = normalizePath(newPath);
    if (!normalizedOldPath || !normalizedNewPath || normalizedOldPath === normalizedNewPath)
      return;

    const state = get();
    if (state.files.has(normalizedOldPath)) {
      state.renameFile(normalizedOldPath, normalizedNewPath);
      return;
    }
    state.renameDirectory(normalizedOldPath, normalizedNewPath);
  },

  setActiveFile: (path) => {
    set({ activeFilePath: path });
  },

  getFile: (path) => {
    return get().files.get(path);
  },

  getFilesByDirectory: (dir) => {
    const prefix = dir.endsWith("/") ? dir : `${dir}/`;
    const result: WorkspaceFile[] = [];
    for (const [filePath, file] of get().files) {
      if (filePath.startsWith(prefix)) {
        result.push(file);
      }
    }
    return result;
  },

  setPackageDependencies: (changes) => {
    set((state) => {
      const existing = state.files.get("package.json");
      if (!existing)
        return state;

      let parsed: unknown;
      try {
        parsed = JSON.parse(existing.content);
      }
      catch {
        return state;
      }
      if (typeof parsed !== "object" || parsed === null)
        return state;

      const obj = parsed as Record<string, unknown>;
      const deps
        = typeof obj.dependencies === "object" && obj.dependencies !== null
          ? { ...(obj.dependencies as Record<string, string>) }
          : {};

      for (const { name, version } of changes) {
        if (version === null) {
          delete deps[name];
        }
        else {
          deps[name] = version;
        }
      }

      obj.dependencies = deps;
      const newContent = `${JSON.stringify(obj, null, 2)}\n`;
      const next = new Map(state.files);
      next.set("package.json", { ...existing, content: newContent });
      return { files: next, ...REMOTE_DIRTY_STATE };
    });
  },

  saveWorkspaceToServer: async () => {
    const state = get();
    const { projectId, files, hasMultiTabConflict } = state;
    if (!projectId || isScratchProjectId(projectId))
      return false;
    if (hasMultiTabConflict) {
      set({
        remoteSaveState: "error",
        remoteSaveError: "他タブで編集中のため保存できません",
      });
      return false;
    }

    set({
      remoteSaveState: "saving",
      remoteSaveError: null,
    });

    try {
      const result = await saveWorkspaceToApi(projectId, files);
      set({
        remoteSaveState: "success",
        lastRemoteSavedAt: result.savedAt,
        remoteSaveError: null,
      });
      return true;
    }
    catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      set({
        remoteSaveState: "error",
        remoteSaveError: message,
      });
      return false;
    }
  },
}));

setMultiTabConflictState = hasConflict => useWorkspaceStore.setState({ hasMultiTabConflict: hasConflict });

// ---------------------------------------------------------------------------
// Auto-save subscription (debounced)
// ---------------------------------------------------------------------------

const DEBOUNCE_MS = 1000;

let saveTimer: ReturnType<typeof setTimeout> | null = null;
/** Snapshot for the pending save; used to flush on project switch so we don't lose the previous project's edits. */
let pendingSaveSnapshot: {
  projectId: string
  files: Map<string, WorkspaceFile>
  directories: Set<string>
  activeFilePath: string | null
} | null = null;

function flushPendingSave(): void {
  if (!pendingSaveSnapshot)
    return;

  const snapshot = pendingSaveSnapshot;
  pendingSaveSnapshot = null;

  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }

  void saveWorkspace(
    snapshot.projectId,
    snapshot.files,
    snapshot.directories,
    snapshot.activeFilePath,
  );
}

export function flushPendingWorkspaceSave(): void {
  flushPendingSave();
}

export function releaseWorkspaceTabLock(): void {
  if (currentLockProjectId) {
    releaseWorkspaceLock(currentLockProjectId);
  }
  stopLockHeartbeat();
  currentLockProjectId = null;
}

useWorkspaceStore.subscribe((state) => {
  const { projectId, files, directories, activeFilePath, hydrationState, hasMultiTabConflict } = state;

  // Always flush pending save for the previous project when projectId changes,
  // even during loading or when navigating away (projectId === null).
  if (pendingSaveSnapshot && pendingSaveSnapshot.projectId !== projectId) {
    flushPendingSave();
  }

  // Only schedule new saves when hydration is complete and projectId is set.
  if (hydrationState !== "ready" || !projectId || hasMultiTabConflict)
    return;

  // Same project: cancel previous debounce so we reschedule with latest state.
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }

  pendingSaveSnapshot = { projectId, files, directories, activeFilePath };
  saveTimer = setTimeout(() => {
    flushPendingSave();
  }, DEBOUNCE_MS);
});

const LIFECYCLE_LISTENER_KEY = "__vodai_workspace_save_lifecycle_listener_registered__";

if (typeof window !== "undefined" && typeof document !== "undefined") {
  const globalState = globalThis as typeof globalThis & Record<string, boolean | undefined>;
  if (!globalState[LIFECYCLE_LISTENER_KEY]) {
    window.addEventListener("beforeunload", () => {
      flushPendingSave();
      if (currentLockProjectId) {
        releaseWorkspaceLock(currentLockProjectId);
      }
      stopLockHeartbeat();
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        flushPendingSave();
      }
    });
    globalState[LIFECYCLE_LISTENER_KEY] = true;
  }

  if (!globalState[MULTITAB_LISTENER_KEY]) {
    window.addEventListener("storage", (event) => {
      const projectId = useWorkspaceStore.getState().projectId;
      if (!projectId || event.key !== lockStorageKey(projectId))
        return;
      const acquired = switchWorkspaceLock(projectId);
      useWorkspaceStore.setState({ hasMultiTabConflict: !acquired });
    });
    globalState[MULTITAB_LISTENER_KEY] = true;
  }
}
