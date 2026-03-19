import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Mock dependencies before importing the module under test
vi.mock("../workspace-lock", () => ({
  getCurrentLockProjectId: vi.fn(() => null),
  lockStorageKey: vi.fn((id: string) => `lock:${id}`),
  MULTITAB_LISTENER_KEY: "__vodai_multitab__",
  releaseWorkspaceLock: vi.fn(),
  stopLockHeartbeat: vi.fn(),
  switchWorkspaceLock: vi.fn(() => true),
}));

vi.mock("../../services/workspace-persistence", () => ({
  saveWorkspace: vi.fn(async () => {}),
}));

vi.mock("../../project/utils/project-id", () => ({
  isScratchProjectId: (id: string | null | undefined) => id === "__scratch__",
  toWorkspacePersistenceProjectId: (id: string) => id,
}));

// Provide a minimal workspace store mock
const subscribers: Array<(state: Record<string, unknown>) => void> = [];
const storeState: Record<string, unknown> = {
  projectId: null,
  files: new Map(),
  directories: new Set(),
  activeFilePath: null,
  hydrationState: "idle",
  hasMultiTabConflict: false,
  remoteSaveState: "idle",
  lastRemoteSavedAt: null,
  remoteSaveError: null,
  saveWorkspaceToServer: vi.fn(async () => true),
};

vi.mock("../workspace-store", () => ({
  useWorkspaceStore: Object.assign(
    () => storeState,
    {
      subscribe: (fn: (state: Record<string, unknown>) => void) => {
        subscribers.push(fn);
        return () => {
          const idx = subscribers.indexOf(fn);
          if (idx >= 0)
            subscribers.splice(idx, 1);
        };
      },
      getState: () => storeState,
      setState: (partial: Record<string, unknown>) => {
        Object.assign(storeState, partial);
      },
    },
  ),
}));

function emitStoreChange() {
  for (const fn of subscribers) {
    fn({ ...storeState });
  }
}

function resetStoreState(overrides: Record<string, unknown> = {}) {
  Object.assign(storeState, {
    projectId: null,
    files: new Map(),
    directories: new Set(),
    activeFilePath: null,
    hydrationState: "idle",
    hasMultiTabConflict: false,
    remoteSaveState: "idle",
    lastRemoteSavedAt: null,
    remoteSaveError: null,
    ...overrides,
  });
  (storeState.saveWorkspaceToServer as ReturnType<typeof vi.fn>).mockClear();
}

describe("workspace-remote-autosave", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetStoreState();
    // Do NOT clear subscribers - they are registered at module import time
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("dirty 状態で 2 秒後にリモート保存がトリガーされる", async () => {
    // Import triggers the subscription setup
    await import("../workspace-autosave");

    resetStoreState({
      projectId: "project-123",
      hydrationState: "ready",
      remoteSaveState: "idle",
      lastRemoteSavedAt: null, // dirty
    });

    emitStoreChange();

    // Before debounce
    expect(storeState.saveWorkspaceToServer).not.toHaveBeenCalled();

    // After debounce (2000ms)
    vi.advanceTimersByTime(2000);

    expect(storeState.saveWorkspaceToServer).toHaveBeenCalledTimes(1);
  });

  it("scratch プロジェクトではリモート保存がトリガーされない", async () => {
    await import("../workspace-autosave");

    resetStoreState({
      projectId: "__scratch__",
      hydrationState: "ready",
      remoteSaveState: "idle",
      lastRemoteSavedAt: null,
    });

    emitStoreChange();
    vi.advanceTimersByTime(3000);

    expect(storeState.saveWorkspaceToServer).not.toHaveBeenCalled();
  });

  it("既に保存済み (lastRemoteSavedAt が存在) の場合はトリガーしない", async () => {
    await import("../workspace-autosave");

    resetStoreState({
      projectId: "project-123",
      hydrationState: "ready",
      remoteSaveState: "idle",
      lastRemoteSavedAt: "2026-01-01T00:00:00Z", // not dirty
    });

    emitStoreChange();
    vi.advanceTimersByTime(3000);

    expect(storeState.saveWorkspaceToServer).not.toHaveBeenCalled();
  });

  it("保存中 (remoteSaveState === saving) の場合はトリガーしない", async () => {
    await import("../workspace-autosave");

    resetStoreState({
      projectId: "project-123",
      hydrationState: "ready",
      remoteSaveState: "saving",
      lastRemoteSavedAt: null,
    });

    emitStoreChange();
    vi.advanceTimersByTime(3000);

    expect(storeState.saveWorkspaceToServer).not.toHaveBeenCalled();
  });

  it("連続変更でデバウンスが正しくリセットされる", async () => {
    await import("../workspace-autosave");

    resetStoreState({
      projectId: "project-123",
      hydrationState: "ready",
      remoteSaveState: "idle",
      lastRemoteSavedAt: null,
    });

    // First change
    emitStoreChange();
    vi.advanceTimersByTime(1500);

    // Second change before debounce fires
    emitStoreChange();
    vi.advanceTimersByTime(1500);

    // Only 1500ms since last change, should not have fired yet
    expect(storeState.saveWorkspaceToServer).not.toHaveBeenCalled();

    // After remaining 500ms
    vi.advanceTimersByTime(500);

    expect(storeState.saveWorkspaceToServer).toHaveBeenCalledTimes(1);
  });

  it("マルチタブ競合時はリモート保存がトリガーされない", async () => {
    await import("../workspace-autosave");

    resetStoreState({
      projectId: "project-123",
      hydrationState: "ready",
      remoteSaveState: "idle",
      lastRemoteSavedAt: null,
      hasMultiTabConflict: true,
    });

    emitStoreChange();
    vi.advanceTimersByTime(3000);

    expect(storeState.saveWorkspaceToServer).not.toHaveBeenCalled();
  });

  it("flushPendingRemoteAutoSave がペンディング保存を即座に実行する", async () => {
    const { flushPendingRemoteAutoSave } = await import("../workspace-autosave");

    resetStoreState({
      projectId: "project-123",
      hydrationState: "ready",
      remoteSaveState: "idle",
      lastRemoteSavedAt: null,
    });

    emitStoreChange();

    // Flush immediately without waiting for debounce
    flushPendingRemoteAutoSave();

    expect(storeState.saveWorkspaceToServer).toHaveBeenCalledTimes(1);

    // Should not fire again after debounce
    vi.advanceTimersByTime(3000);
    expect(storeState.saveWorkspaceToServer).toHaveBeenCalledTimes(1);
  });
});
