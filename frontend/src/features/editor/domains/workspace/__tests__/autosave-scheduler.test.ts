// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  __resetAutosaveForTest,
  flushNow,
  startAutosave,
  stopAutosave,
} from "../state/autosave-scheduler";
import { clearCleanSnapshot, setCleanSnapshot } from "../state/clean-snapshot";
import { useWorkspaceStore } from "../state/workspace-store";

const { saveWorkspaceToApiMock } = vi.hoisted(() => ({
  saveWorkspaceToApiMock: vi.fn(),
}));

vi.mock("../services/workspace-api", () => ({
  saveWorkspaceToApi: saveWorkspaceToApiMock,
  loadWorkspaceFromApi: vi.fn(async () => null),
}));

const PROJECT = "11111111-1111-4111-9111-111111111111";

function seedReadyStore(content: string = "// initial"): void {
  const files = new Map([
    ["src/Root.tsx", { path: "src/Root.tsx", content, language: "typescript" }],
  ]);
  setCleanSnapshot(new Map([
    ["src/Root.tsx", { content, language: "typescript" }],
  ]));
  useWorkspaceStore.setState({
    files,
    directories: new Set(["src"]),
    activeFilePath: "src/Root.tsx",
    hydrationState: "ready",
    projectId: PROJECT,
    remoteSaveState: "idle",
    lastRemoteSavedAt: null,
    remoteSaveError: null,
    retryCount: 0,
    nextRetryAt: null,
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  saveWorkspaceToApiMock.mockReset();
  saveWorkspaceToApiMock.mockResolvedValue({ savedAt: "2026-05-08T10:00:00.000Z" });
  __resetAutosaveForTest();
  clearCleanSnapshot();
  seedReadyStore();
});

afterEach(() => {
  __resetAutosaveForTest();
  vi.useRealTimers();
});

describe("autosave-scheduler", () => {
  it("編集後 1.5s 経過で saveWorkspaceToApi が呼ばれる", async () => {
    startAutosave();

    useWorkspaceStore.getState().updateFile("src/Root.tsx", "// edited 1");
    expect(useWorkspaceStore.getState().remoteSaveState).toBe("dirty");
    expect(saveWorkspaceToApiMock).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1500);

    expect(saveWorkspaceToApiMock).toHaveBeenCalledTimes(1);
    expect(useWorkspaceStore.getState().remoteSaveState).toBe("success");
  });

  it("連続編集では debounce タイマーがリセットされ最後の編集から 1.5s で保存される", async () => {
    startAutosave();

    useWorkspaceStore.getState().updateFile("src/Root.tsx", "// edit 1");
    await vi.advanceTimersByTimeAsync(1000);
    useWorkspaceStore.getState().updateFile("src/Root.tsx", "// edit 2");
    await vi.advanceTimersByTimeAsync(1000);

    expect(saveWorkspaceToApiMock).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(500);

    expect(saveWorkspaceToApiMock).toHaveBeenCalledTimes(1);
  });

  it("hydrationState !== 'ready' なら保存しない", async () => {
    useWorkspaceStore.setState({ hydrationState: "loading" });
    startAutosave();

    useWorkspaceStore.getState().updateFile("src/Root.tsx", "// edit");
    await vi.advanceTimersByTimeAsync(1500);

    expect(saveWorkspaceToApiMock).not.toHaveBeenCalled();
  });

  it("scratch プロジェクトでは保存しない", async () => {
    useWorkspaceStore.setState({ projectId: "__scratch__" });
    startAutosave();

    useWorkspaceStore.getState().updateFile("src/Root.tsx", "// edit");
    await vi.advanceTimersByTimeAsync(1500);

    expect(saveWorkspaceToApiMock).not.toHaveBeenCalled();
  });

  it("isMediaUploading が true を返す間は保存をスキップする", async () => {
    let uploading = true;
    startAutosave({ isMediaUploading: () => uploading });

    useWorkspaceStore.getState().updateFile("src/Root.tsx", "// edit");
    await vi.advanceTimersByTimeAsync(1500);

    expect(saveWorkspaceToApiMock).not.toHaveBeenCalled();

    // アップロード完了後の次の編集で保存される
    uploading = false;
    useWorkspaceStore.getState().updateFile("src/Root.tsx", "// edit2");
    await vi.advanceTimersByTimeAsync(1500);

    expect(saveWorkspaceToApiMock).toHaveBeenCalledTimes(1);
  });

  it("保存リクエスト直前に beforeFlush が呼ばれる", async () => {
    const beforeFlush = vi.fn();
    startAutosave({ beforeFlush });

    useWorkspaceStore.getState().updateFile("src/Root.tsx", "// edit");
    await vi.advanceTimersByTimeAsync(1500);

    expect(beforeFlush).toHaveBeenCalledTimes(1);
    expect(saveWorkspaceToApiMock).toHaveBeenCalledTimes(1);
  });

  it("保存中に追加編集が走るとそれが保存後の次サイクルで反映される", async () => {
    let resolveFirst: (value: { savedAt: string }) => void = () => {};
    saveWorkspaceToApiMock.mockImplementationOnce(() => new Promise((resolve) => {
      resolveFirst = resolve;
    }));

    startAutosave();

    useWorkspaceStore.getState().updateFile("src/Root.tsx", "// first");
    await vi.advanceTimersByTimeAsync(1500);
    expect(useWorkspaceStore.getState().remoteSaveState).toBe("saving");
    expect(saveWorkspaceToApiMock).toHaveBeenCalledTimes(1);

    // 保存中に追加編集
    useWorkspaceStore.getState().updateFile("src/Root.tsx", "// second");

    resolveFirst({ savedAt: "2026-05-08T10:00:00.000Z" });
    await vi.advanceTimersByTimeAsync(0); // microtask 排出

    // 1 回目の save 完了直後は dirty に戻り、後続の save がスケジュールされる
    expect(useWorkspaceStore.getState().remoteSaveState).toBe("dirty");

    await vi.advanceTimersByTimeAsync(1500);

    expect(saveWorkspaceToApiMock).toHaveBeenCalledTimes(2);
  });

  it("失敗時は指数バックオフで再試行され、上限到達で onGiveUp が呼ばれる", async () => {
    saveWorkspaceToApiMock.mockRejectedValue(new Error("boom"));
    const onGiveUp = vi.fn();
    startAutosave({ onGiveUp });

    useWorkspaceStore.getState().updateFile("src/Root.tsx", "// edit");
    await vi.advanceTimersByTimeAsync(1500);

    expect(saveWorkspaceToApiMock).toHaveBeenCalledTimes(1);
    expect(useWorkspaceStore.getState().remoteSaveState).toBe("error");

    // backoff (1s, 2s, 4s, 8s) で 4 回再試行 → 合計 5 回呼ばれて上限到達
    await vi.advanceTimersByTimeAsync(1000); // retry 2 回目
    expect(saveWorkspaceToApiMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(2000); // retry 3 回目
    expect(saveWorkspaceToApiMock).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(4000); // retry 4 回目
    expect(saveWorkspaceToApiMock).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(8000); // retry 5 回目
    expect(saveWorkspaceToApiMock).toHaveBeenCalledTimes(5);

    expect(onGiveUp).toHaveBeenCalledTimes(1);
    expect(onGiveUp).toHaveBeenCalledWith("boom");
  });

  it("flushNow は debounce を貫通して即座に保存する", async () => {
    startAutosave();

    useWorkspaceStore.getState().updateFile("src/Root.tsx", "// edit");
    expect(saveWorkspaceToApiMock).not.toHaveBeenCalled();

    const result = await flushNow({ trigger: "export-prep" });
    expect(result).toBe(true);
    expect(saveWorkspaceToApiMock).toHaveBeenCalledTimes(1);
    expect(saveWorkspaceToApiMock).toHaveBeenLastCalledWith(
      PROJECT,
      expect.any(Map),
      { trigger: "export-prep" },
    );
  });

  it("flushNow は in-flight save の完了を待ってから戻る", async () => {
    let resolveFirst: (value: { savedAt: string }) => void = () => {};
    saveWorkspaceToApiMock.mockImplementationOnce(() => new Promise((resolve) => {
      resolveFirst = resolve;
    }));

    startAutosave();

    // 編集 → 1.5s で auto-debounce 経由の保存が開始される
    useWorkspaceStore.getState().updateFile("src/Root.tsx", "// edit");
    await vi.advanceTimersByTimeAsync(1500);
    expect(saveWorkspaceToApiMock).toHaveBeenCalledTimes(1);
    expect(useWorkspaceStore.getState().remoteSaveState).toBe("saving");

    // export 経路から flushNow が呼ばれる: in-flight 中なのでまだ resolve しない
    const flushPromise = flushNow({ trigger: "export-prep" });
    let resolved = false;
    void flushPromise.then(() => {
      resolved = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(resolved).toBe(false);

    // in-flight が完了 → flushNow も解決する
    resolveFirst({ savedAt: "2026-05-08T10:00:00.000Z" });
    const result = await flushPromise;

    expect(result).toBe(true);
    // in-flight 後に files が変わっていないため再 save は走らず計 1 回のまま
    expect(saveWorkspaceToApiMock).toHaveBeenCalledTimes(1);
    expect(useWorkspaceStore.getState().remoteSaveState).toBe("success");
  });

  it("flushNow は in-flight 中に発生した追加編集も保存対象に含める", async () => {
    let resolveFirst: (value: { savedAt: string }) => void = () => {};
    saveWorkspaceToApiMock.mockImplementationOnce(() => new Promise((resolve) => {
      resolveFirst = resolve;
    }));

    startAutosave();

    useWorkspaceStore.getState().updateFile("src/Root.tsx", "// first");
    await vi.advanceTimersByTimeAsync(1500);
    expect(useWorkspaceStore.getState().remoteSaveState).toBe("saving");

    // in-flight 中に追加編集
    useWorkspaceStore.getState().updateFile("src/Root.tsx", "// second");

    const flushPromise = flushNow({ trigger: "export-prep" });
    resolveFirst({ savedAt: "2026-05-08T10:00:00.000Z" });
    const result = await flushPromise;

    expect(result).toBe(true);
    // in-flight (first) と flushNow の追加保存 (second) で 2 回呼ばれる
    expect(saveWorkspaceToApiMock).toHaveBeenCalledTimes(2);
    const lastCall = saveWorkspaceToApiMock.mock.calls.at(-1)!;
    const lastFiles = lastCall[1] as Map<string, { content: string }>;
    expect(lastFiles.get("src/Root.tsx")?.content).toBe("// second");
    expect(useWorkspaceStore.getState().remoteSaveState).toBe("success");
  });

  it("createDirectory は remoteSaveState を変更せず scheduler を起こさない", async () => {
    startAutosave();
    expect(useWorkspaceStore.getState().remoteSaveState).toBe("idle");

    useWorkspaceStore.getState().createDirectory("src/new-folder");

    expect(useWorkspaceStore.getState().directories.has("src/new-folder")).toBe(true);
    expect(useWorkspaceStore.getState().remoteSaveState).toBe("idle");

    await vi.advanceTimersByTimeAsync(1500);
    expect(saveWorkspaceToApiMock).not.toHaveBeenCalled();
  });

  it("error 状態でユーザー編集すると retry timer/count が破棄され通常 debounce で保存される", async () => {
    // 1 回目だけ失敗、以降は成功
    saveWorkspaceToApiMock.mockRejectedValueOnce(new Error("transient"));
    saveWorkspaceToApiMock.mockResolvedValue({ savedAt: "2026-05-08T10:00:00.000Z" });

    startAutosave();

    // 1.5s で 1 回目の保存 → 失敗 → retry timer (1s) がスケジュールされる
    useWorkspaceStore.getState().updateFile("src/Root.tsx", "// edit1");
    await vi.advanceTimersByTimeAsync(1500);
    expect(saveWorkspaceToApiMock).toHaveBeenCalledTimes(1);
    expect(useWorkspaceStore.getState().remoteSaveState).toBe("error");
    expect(useWorkspaceStore.getState().nextRetryAt).not.toBeNull();

    // ユーザー編集 → retry チェーンを破棄して 1.5s debounce に切り替わる
    useWorkspaceStore.getState().updateFile("src/Root.tsx", "// edit2");
    expect(useWorkspaceStore.getState().remoteSaveState).toBe("dirty");
    expect(useWorkspaceStore.getState().nextRetryAt).toBeNull();
    expect(useWorkspaceStore.getState().retryCount).toBe(0);

    // backoff 1s 経過しても retry は走らない (timer がクリアされたため)
    await vi.advanceTimersByTimeAsync(1000);
    expect(saveWorkspaceToApiMock).toHaveBeenCalledTimes(1);

    // debounce 1.5s 経過で 2 回目の保存が走る
    await vi.advanceTimersByTimeAsync(500);
    expect(saveWorkspaceToApiMock).toHaveBeenCalledTimes(2);
    expect(useWorkspaceStore.getState().remoteSaveState).toBe("success");
  });

  it("Undo 等で files が clean snapshot と一致した場合は debounce を取り消す", async () => {
    startAutosave();

    useWorkspaceStore.getState().updateFile("src/Root.tsx", "// dirty");
    expect(useWorkspaceStore.getState().remoteSaveState).toBe("dirty");

    // 1.5s 経過前に元に戻す
    useWorkspaceStore.getState().updateFile("src/Root.tsx", "// initial");

    await vi.advanceTimersByTimeAsync(1500);

    expect(saveWorkspaceToApiMock).not.toHaveBeenCalled();
    expect(useWorkspaceStore.getState().remoteSaveState).toBe("idle");
  });

  it("stopAutosave 後の編集ではスケジュールされない", async () => {
    startAutosave();
    stopAutosave();

    useWorkspaceStore.getState().updateFile("src/Root.tsx", "// edit");
    await vi.advanceTimersByTimeAsync(1500);

    expect(saveWorkspaceToApiMock).not.toHaveBeenCalled();
  });
});
