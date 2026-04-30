// @vitest-environment jsdom
import type { RemoteWorkspacePayload } from "../services/workspace-api";
import type { PersistedWorkspace } from "../services/workspace-persistence";
import { afterEach, describe, expect, it, vi } from "vitest";
import { hasCleanSnapshot, setCleanSnapshot } from "../state/clean-snapshot";
import { releaseWorkspaceTabLock } from "../state/workspace-lock";
import { useWorkspaceStore } from "../state/workspace-store";

const {
  loadWorkspaceFromApiMock,
  saveWorkspaceToApiMock,
  loadWorkspaceMock,
  saveWorkspaceMock,
  clearWorkspaceMock,
} = vi.hoisted(() => ({
  loadWorkspaceFromApiMock: vi.fn<(projectId: string) => Promise<RemoteWorkspacePayload | null>>(async () => null),
  saveWorkspaceToApiMock: vi.fn(async () => ({ savedAt: "2026-03-03T01:23:45.000Z" })),
  loadWorkspaceMock: vi.fn<(projectId: string) => Promise<PersistedWorkspace | null>>(async () => null),
  saveWorkspaceMock: vi.fn(async () => {}),
  clearWorkspaceMock: vi.fn(async () => {}),
}));

vi.mock("../services/workspace-api", () => ({
  loadWorkspaceFromApi: loadWorkspaceFromApiMock,
  saveWorkspaceToApi: saveWorkspaceToApiMock,
}));

vi.mock("../services/workspace-persistence", () => ({
  clearWorkspace: clearWorkspaceMock,
  loadWorkspace: loadWorkspaceMock,
  saveWorkspace: saveWorkspaceMock,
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

afterEach(() => {
  loadWorkspaceFromApiMock.mockReset();
  saveWorkspaceToApiMock.mockReset();
  loadWorkspaceMock.mockReset();
  saveWorkspaceMock.mockReset();
  clearWorkspaceMock.mockReset();
  releaseWorkspaceTabLock();
  window.localStorage.clear();
  resetStore();
});

const PROJECT_A = "11111111-1111-4111-9111-111111111111";
const PROJECT_B = "22222222-2222-4222-9222-222222222222";

describe("hydrateWorkspace - state isolation between projects", () => {
  it("hydrate 開始直後に前プロジェクトの files / directories / activeFilePath をクリアする", async () => {
    // Arrange: 別プロジェクト A の状態が残った store
    useWorkspaceStore.setState({
      files: new Map([
        ["src/old.tsx", { path: "src/old.tsx", content: "// project A", language: "typescript" }],
      ]),
      directories: new Set(["src", "src/legacy"]),
      activeFilePath: "src/old.tsx",
      hydrationState: "ready",
      projectId: PROJECT_A,
    });

    // API はまだ resolve させずに pending 状態を作る
    let resolveApi: (value: RemoteWorkspacePayload | null) => void = () => {};
    loadWorkspaceFromApiMock.mockImplementationOnce(() => new Promise<RemoteWorkspacePayload | null>((resolve) => {
      resolveApi = resolve;
    }));

    // Act
    const hydratePromise = useWorkspaceStore.getState().hydrateWorkspace(PROJECT_B);

    // Assert: hydrate 開始時点 (API await 前) に store がリセットされていること
    const loading = useWorkspaceStore.getState();
    expect(loading.hydrationState).toBe("loading");
    expect(loading.projectId).toBe(PROJECT_B);
    expect(loading.files.size).toBe(0);
    expect(loading.directories.size).toBe(0);
    expect(loading.activeFilePath).toBeNull();

    // Cleanup
    resolveApi(null);
    await hydratePromise;
  });

  it("hydrate 開始時に前プロジェクトの cleanSnapshot をクリアする", async () => {
    setCleanSnapshot(new Map([
      ["src/old.tsx", { content: "// project A clean", language: "typescript" }],
    ]));
    expect(hasCleanSnapshot()).toBe(true);

    let resolveApi: (value: RemoteWorkspacePayload | null) => void = () => {};
    loadWorkspaceFromApiMock.mockImplementationOnce(() => new Promise<RemoteWorkspacePayload | null>((resolve) => {
      resolveApi = resolve;
    }));

    const hydratePromise = useWorkspaceStore.getState().hydrateWorkspace(PROJECT_B);

    expect(hasCleanSnapshot()).toBe(false);

    resolveApi(null);
    await hydratePromise;
  });
});

describe("hydrateWorkspace - API failure fallback", () => {
  it("API が throw しても IndexedDB のデータがあれば復元する", async () => {
    loadWorkspaceFromApiMock.mockRejectedValueOnce(new Error("network error"));
    loadWorkspaceMock.mockResolvedValueOnce({
      schemaVersion: 1,
      files: [
        { path: "src/Idb.tsx", content: "// from indexeddb", language: "typescript" },
      ],
      directories: ["src"],
      activeFilePath: "src/Idb.tsx",
      savedAt: Date.now(),
    });

    await useWorkspaceStore.getState().hydrateWorkspace(PROJECT_A);

    const state = useWorkspaceStore.getState();
    expect(state.hydrationState).toBe("ready");
    expect(state.files.get("src/Idb.tsx")?.content).toBe("// from indexeddb");
    expect(state.activeFilePath).toBe("src/Idb.tsx");
    expect(loadWorkspaceMock).toHaveBeenCalledWith(PROJECT_A);
  });

  it("API が throw して IndexedDB も空ならテンプレで復元する", async () => {
    loadWorkspaceFromApiMock.mockRejectedValueOnce(new Error("network error"));
    loadWorkspaceMock.mockResolvedValueOnce(null);

    await useWorkspaceStore.getState().hydrateWorkspace(PROJECT_A);

    const state = useWorkspaceStore.getState();
    expect(state.hydrationState).toBe("ready");
    // テンプレには Root.tsx が存在する
    expect(state.files.has("src/Root.tsx")).toBe(true);
  });
});
