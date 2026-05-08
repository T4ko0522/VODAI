// @vitest-environment jsdom
import type { RemoteWorkspacePayload } from "../services/workspace-api";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useWorkspaceStore } from "../state/workspace-store";

const {
  loadWorkspaceFromApiMock,
  saveWorkspaceToApiMock,
} = vi.hoisted(() => ({
  loadWorkspaceFromApiMock: vi.fn<(projectId: string) => Promise<RemoteWorkspacePayload | null>>(async () => null),
  saveWorkspaceToApiMock: vi.fn(async () => ({ savedAt: "2026-03-03T01:23:45.000Z" })),
}));

vi.mock("../services/workspace-api", () => ({
  loadWorkspaceFromApi: loadWorkspaceFromApiMock,
  saveWorkspaceToApi: saveWorkspaceToApiMock,
}));

function resetStore() {
  useWorkspaceStore.setState({
    files: new Map(),
    directories: new Set(),
    activeFilePath: null,
    hydrationState: "idle",
    projectId: null,
    remoteSaveState: "idle",
    lastRemoteSavedAt: null,
    remoteSaveError: null,
    retryCount: 0,
    nextRetryAt: null,
  });
}

afterEach(() => {
  loadWorkspaceFromApiMock.mockReset();
  saveWorkspaceToApiMock.mockReset();
  resetStore();
});

describe("workspace remote sync", () => {
  it("hydrateWorkspace は API の保存データを読み込む", async () => {
    loadWorkspaceFromApiMock.mockResolvedValue({
      savedAt: "2026-03-03T00:00:00.000Z",
      files: [{ path: "src/Root.tsx", content: "export const Root = () => null;", language: "typescript" }],
    });

    await useWorkspaceStore.getState().hydrateWorkspace("72e5f82b-2dd0-4d1e-a5b8-7ce95eb601b6");

    const state = useWorkspaceStore.getState();
    expect(state.hydrationState).toBe("ready");
    expect(state.files.get("src/Root.tsx")?.content).toContain("Root");
    expect(state.lastRemoteSavedAt).toBe("2026-03-03T00:00:00.000Z");
  });

  it("saveWorkspaceToServer は API 保存を実行して savedAt を更新する", async () => {
    const store = useWorkspaceStore.getState();
    await store.initFromTemplate();
    useWorkspaceStore.setState({
      projectId: "72e5f82b-2dd0-4d1e-a5b8-7ce95eb601b6",
      hydrationState: "ready",
    });

    const ok = await useWorkspaceStore.getState().saveWorkspaceToServer();

    expect(ok).toBe(true);
    expect(saveWorkspaceToApiMock).toHaveBeenCalledTimes(1);
    expect(useWorkspaceStore.getState().remoteSaveState).toBe("success");
    expect(useWorkspaceStore.getState().lastRemoteSavedAt).toBe("2026-03-03T01:23:45.000Z");
  });

  it("saveWorkspaceToServer に trigger を渡すと API へ伝搬する", async () => {
    const store = useWorkspaceStore.getState();
    await store.initFromTemplate();
    useWorkspaceStore.setState({
      projectId: "72e5f82b-2dd0-4d1e-a5b8-7ce95eb601b6",
      hydrationState: "ready",
    });

    await useWorkspaceStore.getState().saveWorkspaceToServer({ trigger: "export-prep" });

    expect(saveWorkspaceToApiMock).toHaveBeenCalledTimes(1);
    expect(saveWorkspaceToApiMock).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.any(Map),
      { trigger: "export-prep" },
    );
  });

  it("保存成功後にファイル変更すると remoteSaveState は dirty へ移り lastRemoteSavedAt を保持する", async () => {
    const store = useWorkspaceStore.getState();
    await store.initFromTemplate();
    useWorkspaceStore.setState({
      projectId: "72e5f82b-2dd0-4d1e-a5b8-7ce95eb601b6",
      hydrationState: "ready",
    });

    const ok = await useWorkspaceStore.getState().saveWorkspaceToServer();
    expect(ok).toBe(true);
    expect(useWorkspaceStore.getState().remoteSaveState).toBe("success");
    expect(useWorkspaceStore.getState().lastRemoteSavedAt).toBe("2026-03-03T01:23:45.000Z");

    useWorkspaceStore.getState().updateFile("src/Root.tsx", "// dirty");

    const after = useWorkspaceStore.getState();
    expect(after.remoteSaveState).toBe("dirty");
    expect(after.lastRemoteSavedAt).toBe("2026-03-03T01:23:45.000Z");
    expect(after.remoteSaveError).toBeNull();
  });

  it("保存中に追加編集が走った場合、save 完了後の状態は dirty になる", async () => {
    const store = useWorkspaceStore.getState();
    await store.initFromTemplate();
    useWorkspaceStore.setState({
      projectId: "72e5f82b-2dd0-4d1e-a5b8-7ce95eb601b6",
      hydrationState: "ready",
    });

    let resolveSave: (value: { savedAt: string }) => void = () => {};
    saveWorkspaceToApiMock.mockImplementationOnce(() => new Promise<{ savedAt: string }>((resolve) => {
      resolveSave = resolve;
    }));

    const savePromise = useWorkspaceStore.getState().saveWorkspaceToServer();
    expect(useWorkspaceStore.getState().remoteSaveState).toBe("saving");

    // 保存リクエスト送信中にユーザー編集
    useWorkspaceStore.getState().updateFile("src/Root.tsx", "// concurrent edit");

    resolveSave({ savedAt: "2026-03-03T01:23:45.000Z" });
    const ok = await savePromise;

    expect(ok).toBe(true);
    expect(useWorkspaceStore.getState().remoteSaveState).toBe("dirty");
    expect(useWorkspaceStore.getState().lastRemoteSavedAt).toBe("2026-03-03T01:23:45.000Z");
  });

  it("scratch は remote load/save を行わない", async () => {
    await useWorkspaceStore.getState().hydrateWorkspace("__scratch__");
    expect(loadWorkspaceFromApiMock).not.toHaveBeenCalled();

    const ok = await useWorkspaceStore.getState().saveWorkspaceToServer();
    expect(ok).toBe(false);
    expect(saveWorkspaceToApiMock).not.toHaveBeenCalled();
  });
});
