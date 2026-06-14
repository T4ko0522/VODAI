import type { SaveTrigger } from "../services/workspace-api";
import type { CleanFileData } from "./clean-snapshot";
import { create } from "zustand";
import { isScratchProjectId } from "../../project/utils/project-id";
import { loadWorkspaceFromApi, saveWorkspaceToApi } from "../services/workspace-api";
import { clearCleanSnapshot, setCleanSnapshot } from "./clean-snapshot";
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
  /** MinIO の objectKey。保存時に storage_object_key として送信し再アップロードを回避する */
  storageObjectKey?: string
};

export type HydrationState = "idle" | "loading" | "ready" | "error";

export type RemoteSaveState
  = | "idle"
    | "dirty"
    | "saving"
    | "success"
    | "error"
    | "conflict";

type WorkspaceState = {
  files: Map<string, WorkspaceFile>
  directories: Set<string>
  activeFilePath: string | null
  hydrationState: HydrationState
  projectId: string | null
  remoteSaveState: RemoteSaveState
  lastRemoteSavedAt: string | null
  /** 直近保存した workspace の manifest オブジェクトキー。採用フィードバックの code_artifacts linkage に使う */
  lastSavedManifestKey: string | null
  remoteSaveError: string | null
  /** 自動保存スケジューラが管理する再試行回数 (UI からは参照のみ) */
  retryCount: number
  /** 次回再試行の予定時刻 (ms epoch)。UI で「あと○秒」を出すために露出する */
  nextRetryAt: number | null

  // Actions
  initFromTemplate: () => Promise<void>
  hydrateWorkspace: (projectId: string) => Promise<void>
  resetWorkspace: () => Promise<void>
  createFile: (path: string, content: string) => void
  createBinaryFile: (path: string, dataUrl: string, mimeType: string, storageObjectKey?: string) => void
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
  saveWorkspaceToServer: (options?: { trigger?: SaveTrigger }) => Promise<boolean>
  /** コードエディタの「反映」ボタンから呼ばれるコールバック。editor.tsx で登録する。 */
  onApplyToTimeline: (() => void) | null
  setOnApplyToTimeline: (fn: (() => void) | null) => void
};

/**
 * 編集発生時に状態を「未保存」に倒すための部分 state。
 *
 * - 進行中 save (`saving`) 中の編集では `remoteSaveState` を上書きしない。
 *   保存中はインジケータを継続表示しつつ「保存リクエストに渡したスナップショット」
 *   との差分で保存完了後に dirty 判定する設計のため。
 * - `lastRemoteSavedAt` は意図的に保持する (UI で「○分前に保存」を出すため)。
 */
function buildRemoteDirtyPatch(state: WorkspaceState): {
  remoteSaveState: RemoteSaveState
  remoteSaveError: null
  retryCount: number
  nextRetryAt: null
} {
  return {
    remoteSaveState: state.remoteSaveState === "saving" ? "saving" : "dirty",
    remoteSaveError: null,
    retryCount: 0,
    nextRetryAt: null,
  };
}

// saveWorkspaceToServer の二重実行ガード (モジュールスコープ)
let inFlightSavePromise: Promise<boolean> | null = null;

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

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  files: new Map(),
  directories: new Set(),
  activeFilePath: null,
  hydrationState: "idle" as HydrationState,
  projectId: null,
  remoteSaveState: "idle",
  lastRemoteSavedAt: null,
  lastSavedManifestKey: null,
  remoteSaveError: null,
  retryCount: 0,
  nextRetryAt: null,
  onApplyToTimeline: null,
  setOnApplyToTimeline: (fn) => { set({ onApplyToTimeline: fn }); },

  hydrateWorkspace: async (projectId: string) => {
    const hydrateVersion = ++currentHydrateVersion;
    // 別プロジェクトの残骸 (files / directories / activeFilePath / cleanSnapshot) を
    // 同期的に消し、ロード中に旧プロジェクトの内容が表示されるのを防ぐ。
    clearCleanSnapshot();
    set({
      files: new Map(),
      directories: new Set(),
      activeFilePath: null,
      hydrationState: "loading",
      projectId,
      remoteSaveState: "idle",
      lastRemoteSavedAt: null,
      lastSavedManifestKey: null,
      remoteSaveError: null,
      retryCount: 0,
      nextRetryAt: null,
    });

    const isStale = () => hydrateVersion !== currentHydrateVersion;

    try {
      // 1. API (scratch 以外)
      if (!isScratchProjectId(projectId)) {
        let remote: Awaited<ReturnType<typeof loadWorkspaceFromApi>> | null = null;
        try {
          remote = await loadWorkspaceFromApi(projectId);
        }
        catch {
          // API 失敗時は template フォールバックに進む
          remote = null;
        }
        if (isStale())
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
            if (f.storage_object_key) {
              file.storageObjectKey = f.storage_object_key;
            }
            files.set(f.path, file);
          }
          const directories = rebuildDirectorySet(files);
          const firstFilePath = files.keys().next().value ?? null;
          // ガター dirty diff + ソース管理パネルの基準としてリモート版をスナップショット
          const cleanMap = new Map<string, CleanFileData>();
          for (const [path, file] of files) {
            cleanMap.set(path, {
              content: file.content,
              language: file.language,
              dataUrl: file.dataUrl,
              mimeType: file.mimeType,
              storageObjectKey: file.storageObjectKey,
            });
          }
          setCleanSnapshot(cleanMap);
          set({
            files,
            directories,
            activeFilePath: firstFilePath,
            hydrationState: "ready",
            lastRemoteSavedAt: remote.savedAt,
          });
          return;
        }
      }

      // 2. Template
      await get().initFromTemplate();
      if (isStale())
        return;
      set({ hydrationState: "ready" });
    }
    catch {
      if (isStale())
        return;
      await get().initFromTemplate();
      if (isStale())
        return;
      set({ hydrationState: "ready" });
    }
  },

  resetWorkspace: async () => {
    clearCleanSnapshot();
    await get().initFromTemplate();
    set({ hydrationState: "ready" });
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
      return { files: next, directories: rebuildDirectorySet(next, state.directories), ...buildRemoteDirtyPatch(state) };
    });
  },

  createBinaryFile: (path, dataUrl, mimeType, storageObjectKey) => {
    set((state) => {
      const normalizedPath = normalizePath(path);
      if (!normalizedPath)
        return state;
      const existing = state.files.get(normalizedPath);
      if (existing?.readOnly)
        return state;
      // 既存エントリの blob URL は上書き前に解放しないと漏れる
      if (existing?.dataUrl && existing.dataUrl !== dataUrl && existing.dataUrl.startsWith("blob:")) {
        URL.revokeObjectURL(existing.dataUrl);
      }
      const next = new Map(state.files);
      next.set(normalizedPath, {
        path: normalizedPath,
        content: "",
        language: "binary",
        dataUrl,
        mimeType,
        ...(storageObjectKey ? { storageObjectKey } : {}),
      });
      return { files: next, directories: rebuildDirectorySet(next, state.directories), ...buildRemoteDirtyPatch(state) };
    });
  },

  updateFile: (path, content) => {
    set((state) => {
      const existing = state.files.get(path);
      if (!existing || existing.readOnly)
        return state;
      const next = new Map(state.files);
      next.set(path, { ...existing, content });
      return { files: next, ...buildRemoteDirtyPatch(state) };
    });
  },

  deleteFile: (path) => {
    set((state) => {
      const normalizedPath = normalizePath(path);
      const existing = state.files.get(normalizedPath);
      if (existing?.readOnly)
        return state;
      if (existing?.dataUrl?.startsWith("blob:")) {
        URL.revokeObjectURL(existing.dataUrl);
      }
      const next = new Map(state.files);
      next.delete(normalizedPath);
      const activeFilePath = state.activeFilePath === normalizedPath ? null : state.activeFilePath;
      return { files: next, directories: rebuildDirectorySet(next, state.directories), activeFilePath, ...buildRemoteDirtyPatch(state) };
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
      return { files: next, directories: rebuildDirectorySet(next, state.directories), activeFilePath, ...buildRemoteDirtyPatch(state) };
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
      // ディレクトリ単独の作成は files を変えず、サーバー側にも永続化経路がないため
      // 自動保存スケジューラを起こさない。dirty に倒さず directories のみ更新する。
      // (autosave-scheduler は files の参照変化のみを購読しているため、ここで
      //  dirty 化すると保存されないまま remoteSaveState が固着する)
      return { directories };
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
      return { files: nextFiles, directories: rebuildDirectorySet(nextFiles, state.directories), activeFilePath, ...buildRemoteDirtyPatch(state) };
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

      return { files: nextFiles, directories, activeFilePath, ...buildRemoteDirtyPatch(state) };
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
      return { files: next, ...buildRemoteDirtyPatch(state) };
    });
  },

  saveWorkspaceToServer: async (options) => {
    const state = get();
    const { projectId, files, hydrationState } = state;
    if (!projectId || isScratchProjectId(projectId))
      return false;
    // hydration 未完了中の保存は、前プロジェクトのデータを新プロジェクトへ
    // 書き込んだり、空の状態でマニフェストを上書きしてしまう危険がある。
    if (hydrationState !== "ready") {
      set({
        remoteSaveState: "error",
        remoteSaveError: "ワークスペースの読み込み中は保存できません",
      });
      return false;
    }
    // 並行 save をガード: すでに in-flight なら待ってから結果を返す
    if (inFlightSavePromise) {
      return inFlightSavePromise;
    }

    // 保存リクエストに渡す files の Map インスタンスを固定する。
    // 保存中にユーザーが追加編集すると state.files は新しい Map に差し替わるため、
    // 「何を保存したか」を識別するために参照を保持しておく。
    const filesAtSaveStart = files;

    set({
      remoteSaveState: "saving",
      remoteSaveError: null,
    });

    inFlightSavePromise = (async () => {
      try {
        const result = await saveWorkspaceToApi(projectId, filesAtSaveStart, options);
        // 保存成功 → 「保存した版」をクリーンスナップショットに反映する。
        // 進行中編集が走った場合でも snapshot は古い版のままにする (新しい dirty を
        // 誤って saved と誤認しないため)。
        const cleanMap = new Map<string, CleanFileData>();
        for (const [path, file] of filesAtSaveStart) {
          cleanMap.set(path, {
            content: file.content,
            language: file.language,
            dataUrl: file.dataUrl,
            mimeType: file.mimeType,
            storageObjectKey: file.storageObjectKey,
          });
        }
        setCleanSnapshot(cleanMap);

        // save 完了時点の files が保存対象と同一であれば success、
        // 進行中編集で差し替わっていれば dirty に戻す。
        const filesAfter = get().files;
        const stillClean = filesAfter === filesAtSaveStart;
        set({
          remoteSaveState: stillClean ? "success" : "dirty",
          lastRemoteSavedAt: result.savedAt,
          lastSavedManifestKey: result.manifestKey ?? get().lastSavedManifestKey,
          remoteSaveError: null,
          retryCount: 0,
          nextRetryAt: null,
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
      finally {
        inFlightSavePromise = null;
      }
    })();
    return inFlightSavePromise;
  },
}));
