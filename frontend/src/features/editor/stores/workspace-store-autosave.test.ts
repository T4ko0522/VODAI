// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPendingWorkspaceSave, useWorkspaceStore } from "./workspace-store";

const { saveWorkspaceMock } = vi.hoisted(() => ({
  saveWorkspaceMock: vi.fn(async () => {}),
}));

vi.mock("../utils/workspace-persistence", () => ({
  clearWorkspace: vi.fn(async () => {}),
  loadWorkspace: vi.fn(async () => null),
  saveWorkspace: saveWorkspaceMock,
}));

function resetStore() {
  useWorkspaceStore.setState({
    files: new Map(),
    directories: new Set(),
    activeFilePath: null,
    hydrationState: "idle",
    projectId: null,
  });
}

function schedulePendingSave(projectId: string) {
  resetStore();
  useWorkspaceStore.setState({ projectId });
  const store = useWorkspaceStore.getState();
  store.initFromTemplate();
  useWorkspaceStore.setState({ hydrationState: "ready" });
  store.updateFile("src/Root.tsx", `// ${Date.now()}`);
}

beforeEach(() => {
  saveWorkspaceMock.mockClear();
  vi.useFakeTimers();
});

afterEach(() => {
  flushPendingWorkspaceSave();
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
  resetStore();
});

describe("workspace auto-save lifecycle flush", () => {
  it("beforeunload で未保存スナップショットを即時保存する", () => {
    schedulePendingSave("project-beforeunload");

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

  it("visibilitychange(hidden) で未保存スナップショットを即時保存する", () => {
    schedulePendingSave("project-visibilitychange");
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
