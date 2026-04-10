import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useWorkspaceDiffStore } from "../workspace-diff-store";

// --- Mocks ---

const mockLoadWorkspaceFromApi = vi.fn();
const mockComputeWorkspaceDiff = vi.fn();
const mockWorkspaceState = {
  files: new Map<string, { content: string }>(),
  updateFile: vi.fn(),
  createFile: vi.fn(),
  createBinaryFile: vi.fn(),
  deleteFile: vi.fn(),
  hydrationState: "ready" as const,
};

vi.mock("../../services/workspace-api", () => ({
  loadWorkspaceFromApi: (...args: unknown[]) => mockLoadWorkspaceFromApi(...args),
}));

vi.mock("../../services/workspace-diff", () => ({
  computeWorkspaceDiff: (...args: unknown[]) => mockComputeWorkspaceDiff(...args),
}));

vi.mock("../workspace-store", () => ({
  useWorkspaceStore: Object.assign(
    () => mockWorkspaceState,
    {
      getState: () => mockWorkspaceState,
      subscribe: vi.fn(),
    },
  ),
}));

vi.mock("../clean-snapshot", () => ({
  hasCleanSnapshot: () => false,
  getCleanSnapshot: () => null,
}));

// --- Helpers ---

function resetStore() {
  useWorkspaceDiffStore.getState().clearDiff();
}

beforeEach(() => {
  resetStore();
  mockWorkspaceState.files = new Map();
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

// --- Tests ---

describe("useWorkspaceDiffStore", () => {
  describe("初期状態", () => {
    it("idle、null 値", () => {
      const s = useWorkspaceDiffStore.getState();
      expect(s.diffComputeState).toBe("idle");
      expect(s.remoteSnapshot).toBeNull();
      expect(s.diffResult).toBeNull();
      expect(s.diffError).toBeNull();
      expect(s.selectedDiffPath).toBeNull();
    });
  });

  describe("fetchRemoteAndCompute", () => {
    it("成功 → remoteSnapshot + diffResult + ready", async () => {
      const remoteFiles = [
        { path: "src/a.ts", content: "remote-a", language: "typescript" },
      ];
      mockLoadWorkspaceFromApi.mockResolvedValueOnce({ files: remoteFiles });
      mockComputeWorkspaceDiff.mockReturnValueOnce({ changes: [], stats: {} });

      await useWorkspaceDiffStore.getState().fetchRemoteAndCompute("proj-1");

      const s = useWorkspaceDiffStore.getState();
      expect(s.diffComputeState).toBe("ready");
      expect(s.remoteSnapshot?.size).toBe(1);
      expect(s.remoteSnapshot?.get("src/a.ts")?.content).toBe("remote-a");
      expect(s.diffResult).toEqual({ changes: [], stats: {} });
    });

    it("API エラー → error 状態", async () => {
      mockLoadWorkspaceFromApi.mockRejectedValueOnce(new Error("Network failure"));

      await useWorkspaceDiffStore.getState().fetchRemoteAndCompute("proj-1");

      const s = useWorkspaceDiffStore.getState();
      expect(s.diffComputeState).toBe("error");
      expect(s.diffError).toBe("Network failure");
    });

    it("remote が null → 空ファイルリストで計算", async () => {
      mockLoadWorkspaceFromApi.mockResolvedValueOnce(null);
      mockComputeWorkspaceDiff.mockReturnValueOnce({ changes: [] });

      await useWorkspaceDiffStore.getState().fetchRemoteAndCompute("proj-1");

      expect(mockComputeWorkspaceDiff).toHaveBeenCalledWith(
        mockWorkspaceState.files,
        [],
      );
    });
  });

  describe("clearDiff", () => {
    it("全状態をリセットする", async () => {
      mockLoadWorkspaceFromApi.mockResolvedValueOnce({ files: [] });
      mockComputeWorkspaceDiff.mockReturnValueOnce({ changes: [] });
      await useWorkspaceDiffStore.getState().fetchRemoteAndCompute("proj-1");

      useWorkspaceDiffStore.getState().clearDiff();

      const s = useWorkspaceDiffStore.getState();
      expect(s.diffComputeState).toBe("idle");
      expect(s.remoteSnapshot).toBeNull();
    });
  });

  describe("setSelectedDiffPath", () => {
    it("パスを設定・解除できる", () => {
      useWorkspaceDiffStore.getState().setSelectedDiffPath("src/a.ts");
      expect(useWorkspaceDiffStore.getState().selectedDiffPath).toBe("src/a.ts");

      useWorkspaceDiffStore.getState().setSelectedDiffPath(null);
      expect(useWorkspaceDiffStore.getState().selectedDiffPath).toBeNull();
    });
  });

  describe("revertFile", () => {
    beforeEach(() => {
      // remoteSnapshot を設定
      useWorkspaceDiffStore.setState({
        remoteSnapshot: new Map([
          ["src/a.ts", { path: "src/a.ts", content: "remote-content", language: "typescript" }],
        ]),
        diffResult: { changes: [], addedCount: 0, modifiedCount: 0, deletedCount: 0 },
        diffComputeState: "ready",
      });
      mockComputeWorkspaceDiff.mockReturnValue({ changes: [], addedCount: 0, modifiedCount: 0, deletedCount: 0 });
    });

    it("modified → updateFile でリモート版に戻す", () => {
      mockWorkspaceState.files = new Map([
        ["src/a.ts", { content: "local-content" }],
      ]);

      useWorkspaceDiffStore.getState().revertFile("src/a.ts");

      expect(mockWorkspaceState.updateFile).toHaveBeenCalledWith("src/a.ts", "remote-content");
    });

    it("deleted → createFile で復元", () => {
      mockWorkspaceState.files = new Map(); // ローカルにはない

      useWorkspaceDiffStore.getState().revertFile("src/a.ts");

      expect(mockWorkspaceState.createFile).toHaveBeenCalledWith("src/a.ts", "remote-content");
    });

    it("added → deleteFile でローカルを削除", () => {
      mockWorkspaceState.files = new Map([
        ["src/new.ts", { content: "new-content" }],
      ]);
      // remoteSnapshot に src/new.ts は存在しない
      useWorkspaceDiffStore.getState().revertFile("src/new.ts");

      expect(mockWorkspaceState.deleteFile).toHaveBeenCalledWith("src/new.ts");
    });

    it("remoteSnapshot 未取得時は何もしない（warn のみ）", () => {
      useWorkspaceDiffStore.setState({ remoteSnapshot: null });
      const spy = vi.spyOn(console, "warn").mockImplementation(() => {});

      useWorkspaceDiffStore.getState().revertFile("src/a.ts");

      expect(spy).toHaveBeenCalled();
      expect(mockWorkspaceState.updateFile).not.toHaveBeenCalled();
    });

    it("binary ファイルは deleteFile + createBinaryFile で復元", () => {
      useWorkspaceDiffStore.setState({
        remoteSnapshot: new Map([
          ["media/img.png", {
            path: "media/img.png",
            content: "",
            language: "binary",
            data_url: "data:image/png;base64,abc",
            mime_type: "image/png",
          }],
        ]),
      });
      mockWorkspaceState.files = new Map([
        ["media/img.png", { content: "" }],
      ]);

      useWorkspaceDiffStore.getState().revertFile("media/img.png");

      expect(mockWorkspaceState.deleteFile).toHaveBeenCalledWith("media/img.png");
      expect(mockWorkspaceState.createBinaryFile).toHaveBeenCalledWith("media/img.png", "data:image/png;base64,abc", "image/png");
    });
  });

  describe("revertAllFiles", () => {
    it("全変更を一括 revert する", () => {
      useWorkspaceDiffStore.setState({
        remoteSnapshot: new Map([
          ["src/a.ts", { path: "src/a.ts", content: "remote-a", language: "typescript" }],
          ["src/b.ts", { path: "src/b.ts", content: "remote-b", language: "typescript" }],
        ]),
        diffResult: {
          changes: [
            { path: "src/a.ts", status: "modified", isBinary: false },
            { path: "src/b.ts", status: "deleted", isBinary: false },
            { path: "src/c.ts", status: "added", isBinary: false },
          ],
          addedCount: 1,
          modifiedCount: 1,
          deletedCount: 1,
        },
        diffComputeState: "ready",
      });
      mockWorkspaceState.files = new Map([
        ["src/a.ts", { content: "local-a" }],
        ["src/c.ts", { content: "new-c" }],
      ]);
      mockComputeWorkspaceDiff.mockReturnValue({ changes: [], addedCount: 0, modifiedCount: 0, deletedCount: 0 });

      useWorkspaceDiffStore.getState().revertAllFiles();

      expect(mockWorkspaceState.updateFile).toHaveBeenCalledWith("src/a.ts", "remote-a");
      expect(mockWorkspaceState.createFile).toHaveBeenCalledWith("src/b.ts", "remote-b");
      expect(mockWorkspaceState.deleteFile).toHaveBeenCalledWith("src/c.ts");
    });

    it("diffResult が null なら何もしない", () => {
      useWorkspaceDiffStore.setState({ diffResult: null });
      useWorkspaceDiffStore.getState().revertAllFiles();
      expect(mockWorkspaceState.updateFile).not.toHaveBeenCalled();
    });
  });
});
