// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPendingWorkspaceSave } from "../state/workspace-autosave";
import { releaseWorkspaceTabLock } from "../state/workspace-lock";
import { useWorkspaceStore } from "../state/workspace-store";

const { saveWorkspaceMock } = vi.hoisted(() => ({
  saveWorkspaceMock: vi.fn(async () => {}),
}));

vi.mock("../services/workspace-persistence", () => ({
  clearWorkspace: vi.fn(async () => {}),
  loadWorkspace: vi.fn(async () => null),
  saveWorkspace: saveWorkspaceMock,
}));

vi.mock("../services/workspace-api", () => ({
  loadWorkspaceFromApi: vi.fn(async () => null),
  saveWorkspaceToApi: vi.fn(async () => ({ savedAt: "2026-03-03T00:00:00.000Z" })),
}));

function resetStore() {
  useWorkspaceStore.setState({
    files: new Map(),
    directories: new Set(),
    activeFilePath: null,
    hydrationState: "idle",
    projectId: null,
    hasMultiTabConflict: false,
    remoteSaveState: "idle",
    lastRemoteSavedAt: null,
    remoteSaveError: null,
  });
}

async function schedulePendingSave(projectId: string) {
  resetStore();
  useWorkspaceStore.setState({ projectId });
  const store = useWorkspaceStore.getState();
  await store.initFromTemplate();
  useWorkspaceStore.setState({ hydrationState: "ready" });
  store.updateFile("src/Root.tsx", `// ${Date.now()}`);
}

beforeEach(() => {
  saveWorkspaceMock.mockClear();
  vi.useFakeTimers();
});

afterEach(() => {
  flushPendingWorkspaceSave();
  releaseWorkspaceTabLock();
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
  window.localStorage.clear();
  resetStore();
});

describe("workspace auto-save lifecycle flush", () => {
  it("beforeunload で未保存スナップショットを即時保存する", async () => {
    await schedulePendingSave("project-beforeunload");

    window.dispatchEvent(new Event("beforeunload"));

    expect(saveWorkspaceMock).toHaveBeenCalledTimes(1);
    expect(saveWorkspaceMock).toHaveBeenCalledWith(
      "project-beforeunload",
      expect.any(Map),
      expect.any(Set),
      null,
    );

    vi.advanceTimersByTime(1000);
    expect(saveWorkspaceMock).toHaveBeenCalledTimes(1);
  });

  it("visibilitychange(hidden) で未保存スナップショットを即時保存する", async () => {
    await schedulePendingSave("project-visibilitychange");
    const origHidden = Object.getOwnPropertyDescriptor(document, "hidden")
      ?? Object.getOwnPropertyDescriptor(Document.prototype, "hidden");
    try {
      Object.defineProperty(document, "hidden", { configurable: true, value: true });

      document.dispatchEvent(new Event("visibilitychange"));

      expect(saveWorkspaceMock).toHaveBeenCalledTimes(1);
      expect(saveWorkspaceMock).toHaveBeenCalledWith(
        "project-visibilitychange",
        expect.any(Map),
        expect.any(Set),
        null,
      );

      vi.advanceTimersByTime(1000);
      expect(saveWorkspaceMock).toHaveBeenCalledTimes(1);
    }
    finally {
      if (origHidden) {
        Object.defineProperty(document, "hidden", origHidden);
      }
    }
  });
});

describe("workspace multi-tab lock", () => {
  it("他タブがロック中の場合は競合フラグを立てて autosave しない", async () => {
    window.localStorage.setItem(
      "vodai:workspace:lock:project-conflict",
      JSON.stringify({ tabId: "another-tab", updatedAt: Date.now() }),
    );

    await useWorkspaceStore.getState().hydrateWorkspace("project-conflict");
    expect(useWorkspaceStore.getState().hasMultiTabConflict).toBe(true);

    useWorkspaceStore.getState().updateFile("src/Root.tsx", "// changed");
    vi.advanceTimersByTime(1000);

    expect(saveWorkspaceMock).not.toHaveBeenCalled();
  });

  it("ロックを取得できる場合は autosave される", async () => {
    await useWorkspaceStore.getState().hydrateWorkspace("project-single-tab");
    expect(useWorkspaceStore.getState().hasMultiTabConflict).toBe(false);

    useWorkspaceStore.getState().updateFile("src/Root.tsx", "// changed");
    vi.advanceTimersByTime(1000);

    expect(saveWorkspaceMock).toHaveBeenCalledTimes(1);
    expect(saveWorkspaceMock).toHaveBeenCalledWith(
      "project-single-tab",
      expect.any(Map),
      expect.any(Set),
      null,
    );
  });
});
