import type { ApiWorkspaceFile } from "../services/workspace-api";
import type { WorkspaceDiffResult } from "../services/workspace-diff";
import { create } from "zustand";
import { loadWorkspaceFromApi } from "../services/workspace-api";
import { computeWorkspaceDiff } from "../services/workspace-diff";
import { getCleanSnapshot, hasCleanSnapshot } from "./clean-snapshot";
import { useWorkspaceStore } from "./workspace-store";

type DiffComputeState = "idle" | "loading" | "ready" | "error";

type WorkspaceDiffState = {
  remoteSnapshot: Map<string, ApiWorkspaceFile> | null
  diffResult: WorkspaceDiffResult | null
  diffComputeState: DiffComputeState
  diffError: string | null
  selectedDiffPath: string | null

  fetchRemoteAndCompute: (projectId: string) => Promise<void>
  clearDiff: () => void
  setSelectedDiffPath: (path: string | null) => void
  revertFile: (path: string) => void
  revertAllFiles: () => void
};

export const useWorkspaceDiffStore = create<WorkspaceDiffState>((set, get) => ({
  remoteSnapshot: null,
  diffResult: null,
  diffComputeState: "idle",
  diffError: null,
  selectedDiffPath: null,

  fetchRemoteAndCompute: async (projectId: string) => {
    set({ diffComputeState: "loading", diffError: null });
    try {
      const remote = await loadWorkspaceFromApi(projectId);
      const remoteFiles = remote?.files ?? [];
      const remoteSnapshot = new Map<string, ApiWorkspaceFile>();
      for (const f of remoteFiles) {
        remoteSnapshot.set(f.path, f);
      }

      const localFiles = useWorkspaceStore.getState().files;
      const diffResult = computeWorkspaceDiff(localFiles, remoteFiles);

      set({
        remoteSnapshot,
        diffResult,
        diffComputeState: "ready",
        diffError: null,
      });
    }
    catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      set({
        diffComputeState: "error",
        diffError: message,
      });
    }
  },

  clearDiff: () => {
    set({
      remoteSnapshot: null,
      diffResult: null,
      diffComputeState: "idle",
      diffError: null,
      selectedDiffPath: null,
    });
  },

  setSelectedDiffPath: (path: string | null) => {
    set({ selectedDiffPath: path });
  },

  revertFile: (path: string) => {
    const { remoteSnapshot } = get();
    if (!remoteSnapshot) {
      // remoteSnapshot 未取得時は無音失敗ではなく明示的にエラーを出す
      console.warn(`[workspace-diff] revertFile failed: remoteSnapshot is not loaded yet (path=${path})`);
      return;
    }

    const ws = useWorkspaceStore.getState();
    const remote = remoteSnapshot.get(path);
    const localExists = ws.files.has(path);

    if (remote && localExists) {
      // modified → リモート版に戻す
      if (remote.language === "binary" && remote.data_url) {
        ws.deleteFile(path);
        ws.createBinaryFile(path, remote.data_url, remote.mime_type ?? "");
      }
      else {
        ws.updateFile(path, remote.content);
      }
    }
    else if (remote && !localExists) {
      // deleted → リモート版を復元
      if (remote.language === "binary" && remote.data_url) {
        ws.createBinaryFile(path, remote.data_url, remote.mime_type ?? "");
      }
      else {
        ws.createFile(path, remote.content);
      }
    }
    else if (!remote && localExists) {
      // added → ローカルを削除
      ws.deleteFile(path);
    }

    // diff を再計算（revert 後は subscribe が発火するが、即時反映のため明示的に再計算）
    recomputeDiff(get, set);
  },

  revertAllFiles: () => {
    const { diffResult, remoteSnapshot } = get();
    if (!diffResult || !remoteSnapshot)
      return;

    const ws = useWorkspaceStore.getState();

    for (const change of diffResult.changes) {
      const remote = remoteSnapshot.get(change.path);

      if (change.status === "modified" && remote) {
        if (remote.language === "binary" && remote.data_url) {
          ws.deleteFile(change.path);
          ws.createBinaryFile(change.path, remote.data_url, remote.mime_type ?? "");
        }
        else {
          ws.updateFile(change.path, remote.content);
        }
      }
      else if (change.status === "deleted" && remote) {
        if (remote.language === "binary" && remote.data_url) {
          ws.createBinaryFile(change.path, remote.data_url, remote.mime_type ?? "");
        }
        else {
          ws.createFile(change.path, remote.content);
        }
      }
      else if (change.status === "added") {
        ws.deleteFile(change.path);
      }
    }

    recomputeDiff(get, set);
  },
}));

function recomputeDiff(
  get: () => WorkspaceDiffState,
  set: (partial: Partial<WorkspaceDiffState>) => void,
) {
  const { remoteSnapshot } = get();
  if (!remoteSnapshot)
    return;

  const localFiles = useWorkspaceStore.getState().files;
  const remoteFiles = Array.from(remoteSnapshot.values());
  const diffResult = computeWorkspaceDiff(localFiles, remoteFiles);

  // selectedDiffPath が存在しない変更なら解除
  const { selectedDiffPath } = get();
  const stillExists = selectedDiffPath && diffResult.changes.some(c => c.path === selectedDiffPath);

  set({
    diffResult,
    selectedDiffPath: stillExists ? selectedDiffPath : null,
  });
}

// ---------------------------------------------------------------------------
// Auto diff recompute subscription (debounced)
// workspace-store の変更を監視し、clean-snapshot と比較して自動で diff を再計算する。
// workspace-autosave.ts と同じパターン。
// ---------------------------------------------------------------------------

const AUTO_DIFF_DEBOUNCE_MS = 500;
let autoDiffTimer: ReturnType<typeof setTimeout> | null = null;

function autoRecomputeDiff(): void {
  const { hydrationState } = useWorkspaceStore.getState();
  if (hydrationState !== "ready")
    return;

  if (!hasCleanSnapshot()) {
    // スクラッチモード: diff をクリア
    const { diffComputeState } = useWorkspaceDiffStore.getState();
    if (diffComputeState !== "idle") {
      useWorkspaceDiffStore.setState({
        remoteSnapshot: null,
        diffResult: null,
        diffComputeState: "idle",
        diffError: null,
        selectedDiffPath: null,
      });
    }
    return;
  }

  // clean-snapshot から remoteSnapshot を構築
  const clean = getCleanSnapshot();
  if (!clean)
    return;

  const remoteFiles: ApiWorkspaceFile[] = [];
  const remoteSnapshot = new Map<string, ApiWorkspaceFile>();
  for (const [path, data] of clean) {
    const apiFile: ApiWorkspaceFile = {
      path,
      content: data.content,
      language: data.language,
    };
    if (data.dataUrl) {
      apiFile.data_url = data.dataUrl;
      apiFile.mime_type = data.mimeType;
    }
    remoteFiles.push(apiFile);
    remoteSnapshot.set(path, apiFile);
  }

  const localFiles = useWorkspaceStore.getState().files;
  const diffResult = computeWorkspaceDiff(localFiles, remoteFiles);

  // selectedDiffPath が存在しない変更なら解除
  const { selectedDiffPath } = useWorkspaceDiffStore.getState();
  const stillExists = selectedDiffPath && diffResult.changes.some(c => c.path === selectedDiffPath);

  useWorkspaceDiffStore.setState({
    remoteSnapshot,
    diffResult,
    diffComputeState: "ready",
    diffError: null,
    selectedDiffPath: stillExists ? selectedDiffPath : null,
  });
}

useWorkspaceStore.subscribe((state) => {
  const { hydrationState } = state;
  if (hydrationState !== "ready")
    return;

  if (autoDiffTimer) {
    clearTimeout(autoDiffTimer);
    autoDiffTimer = null;
  }

  autoDiffTimer = setTimeout(() => {
    autoDiffTimer = null;
    autoRecomputeDiff();
  }, AUTO_DIFF_DEBOUNCE_MS);
});
