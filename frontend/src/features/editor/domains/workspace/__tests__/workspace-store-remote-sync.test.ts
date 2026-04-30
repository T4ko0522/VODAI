// @vitest-environment jsdom
import type { RemoteWorkspacePayload } from "../services/workspace-api";
import { afterEach, describe, expect, it, vi } from "vitest";
import { releaseWorkspaceTabLock } from "../state/workspace-lock";
import { useWorkspaceStore } from "../state/workspace-store";

const {
  loadWorkspaceFromApiMock,
  saveWorkspaceToApiMock,
  loadWorkspaceMock,
  saveWorkspaceMock,
} = vi.hoisted(() => ({
  loadWorkspaceFromApiMock: vi.fn<(projectId: string) => Promise<RemoteWorkspacePayload | null>>(async () => null),
  saveWorkspaceToApiMock: vi.fn(async () => ({ savedAt: "2026-03-03T01:23:45.000Z" })),
  loadWorkspaceMock: vi.fn(async () => null),
  saveWorkspaceMock: vi.fn(async () => {}),
}));

vi.mock("../services/workspace-api", () => ({
  loadWorkspaceFromApi: loadWorkspaceFromApiMock,
  saveWorkspaceToApi: saveWorkspaceToApiMock,
}));

vi.mock("../services/workspace-persistence", () => ({
  clearWorkspace: vi.fn(async () => {}),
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
  releaseWorkspaceTabLock();
  window.localStorage.clear();
  resetStore();
});

describe("workspace remote sync", () => {
  it("hydrateWorkspace は API の保存データを優先して読み込む", async () => {
    loadWorkspaceFromApiMock.mockResolvedValue({
      savedAt: "2026-03-03T00:00:00.000Z",
      files: [{ path: "src/Root.tsx", content: "export const Root = () => null;", language: "typescript" }],
    });

    await useWorkspaceStore.getState().hydrateWorkspace("72e5f82b-2dd0-4d1e-a5b8-7ce95eb601b6");

    const state = useWorkspaceStore.getState();
    expect(state.hydrationState).toBe("ready");
    expect(state.files.get("src/Root.tsx")?.content).toContain("Root");
    expect(state.lastRemoteSavedAt).toBe("2026-03-03T00:00:00.000Z");
    expect(loadWorkspaceMock).not.toHaveBeenCalled();
    expect(saveWorkspaceMock).toHaveBeenCalledTimes(1);
  });

  it("saveWorkspaceToServer は API 保存を実行して savedAt を更新する", async () => {
    const store = useWorkspaceStore.getState();
    await store.initFromTemplate();
    useWorkspaceStore.setState({
      projectId: "72e5f82b-2dd0-4d1e-a5b8-7ce95eb601b6",
      hasMultiTabConflict: false,
      hydrationState: "ready",
    });

    const ok = await useWorkspaceStore.getState().saveWorkspaceToServer();

    expect(ok).toBe(true);
    expect(saveWorkspaceToApiMock).toHaveBeenCalledTimes(1);
    expect(useWorkspaceStore.getState().remoteSaveState).toBe("success");
    expect(useWorkspaceStore.getState().lastRemoteSavedAt).toBe("2026-03-03T01:23:45.000Z");
  });

  it("保存成功後にファイル変更すると remote save 状態を未保存へ戻す", async () => {
    const store = useWorkspaceStore.getState();
    await store.initFromTemplate();
    useWorkspaceStore.setState({
      projectId: "72e5f82b-2dd0-4d1e-a5b8-7ce95eb601b6",
      hasMultiTabConflict: false,
      hydrationState: "ready",
    });

    const ok = await useWorkspaceStore.getState().saveWorkspaceToServer();
    expect(ok).toBe(true);
    expect(useWorkspaceStore.getState().remoteSaveState).toBe("success");
    expect(useWorkspaceStore.getState().lastRemoteSavedAt).toBe("2026-03-03T01:23:45.000Z");

    useWorkspaceStore.getState().updateFile("src/Root.tsx", "// dirty");

    expect(useWorkspaceStore.getState().remoteSaveState).toBe("idle");
    expect(useWorkspaceStore.getState().lastRemoteSavedAt).toBeNull();
    expect(useWorkspaceStore.getState().remoteSaveError).toBeNull();
  });

  it("scratch は remote load/save を行わない", async () => {
    await useWorkspaceStore.getState().hydrateWorkspace("__scratch__");
    expect(loadWorkspaceFromApiMock).not.toHaveBeenCalled();

    const ok = await useWorkspaceStore.getState().saveWorkspaceToServer();
    expect(ok).toBe(false);
    expect(saveWorkspaceToApiMock).not.toHaveBeenCalled();
  });
});
