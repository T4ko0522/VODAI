import type { WorkspaceFile } from "../../../workspace/state/workspace-store";

import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyChatCodeChanges,
  revertChatCodeChanges,
  sendChatFeedback,
  sendChatMessage,
  waitForCodegenResult,
} from "../../../workspace/services/chat-api";
import { useWorkspaceStore } from "../../../workspace/state/workspace-store";
import { useEditorUiState } from "../use-editor-ui-state";

vi.mock("../../../workspace/services/chat-api", () => ({
  sendChatMessage: vi.fn(),
  sendChatFeedback: vi.fn(),
  applyChatCodeChanges: vi.fn(),
  revertChatCodeChanges: vi.fn(),
  waitForCodegenResult: vi.fn(),
}));

vi.mock("../../../workspace/state/workspace-store", () => ({
  useWorkspaceStore: {
    getState: vi.fn(),
  },
}));

const sendChatMessageMock = vi.mocked(sendChatMessage);
const sendChatFeedbackMock = vi.mocked(sendChatFeedback);
const applyChatCodeChangesMock = vi.mocked(applyChatCodeChanges);
const revertChatCodeChangesMock = vi.mocked(revertChatCodeChanges);
const waitForCodegenResultMock = vi.mocked(waitForCodegenResult);
const getWorkspaceStateMock = vi.mocked(useWorkspaceStore.getState);

function makeStoreState(projectId: string = "proj-1"): ReturnType<typeof useWorkspaceStore.getState> {
  const state = {
    projectId,
    files: new Map(),
    directories: new Set(),
    activeFilePath: null,
    hydrationState: "idle",
    remoteSaveState: "idle",
    lastRemoteSavedAt: null,
    lastSavedManifestKey: "artifacts/proj-1/manifest.json",
    remoteSaveError: null,
    retryCount: 0,
    nextRetryAt: null,
    initFromTemplate: vi.fn(),
    hydrateWorkspace: vi.fn(),
    resetWorkspace: vi.fn(),
    createFile: vi.fn(),
    createBinaryFile: vi.fn(),
    updateFile: vi.fn(),
    deleteFile: vi.fn(),
    renameFile: vi.fn(),
    createDirectory: vi.fn(),
    deleteDirectory: vi.fn(),
    renameDirectory: vi.fn(),
    movePath: vi.fn(),
    setActiveFile: vi.fn(),
    getFile: vi.fn(),
    getFilesByDirectory: vi.fn(() => []),
    setPackageDependencies: vi.fn(),
    saveWorkspaceToServer: vi.fn(async () => true),
    onApplyToTimeline: null,
    setOnApplyToTimeline: vi.fn(),
  } satisfies ReturnType<typeof useWorkspaceStore.getState>;
  return state;
}

function makeParams(overrides: Record<string, unknown> = {}) {
  return {
    onSeek: vi.fn(),
    storageKey: "test-project",
    getTimelineClips: vi.fn(() => []),
    restoreTimelineClips: vi.fn(),
    onApplyWorkspaceToTimeline: vi.fn(),
    ...overrides,
  };
}

async function flushPromises(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe("useEditorUiState", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    getWorkspaceStateMock.mockReturnValue(makeStoreState("proj-1"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("初期状態: isPanelOpen=true, activeView='media'", () => {
    const { result } = renderHook(() => useEditorUiState(makeParams()));

    expect(result.current.isPanelOpen).toBe(true);
    expect(result.current.activeView).toBe("media");
  });

  it("handleViewChange: activeView を変更し、isPanelOpen を true にする", () => {
    const { result } = renderHook(() => useEditorUiState(makeParams()));

    // まずパネルを閉じる
    act(() => {
      result.current.handleTogglePanel();
    });
    expect(result.current.isPanelOpen).toBe(false);

    // ビュー変更するとパネルが開く
    act(() => {
      result.current.handleViewChange("text");
    });
    expect(result.current.activeView).toBe("text");
    expect(result.current.isPanelOpen).toBe(true);
  });

  it("handleTogglePanel: isPanelOpen をトグルする", () => {
    const { result } = renderHook(() => useEditorUiState(makeParams()));

    expect(result.current.isPanelOpen).toBe(true);

    act(() => {
      result.current.handleTogglePanel();
    });
    expect(result.current.isPanelOpen).toBe(false);

    act(() => {
      result.current.handleTogglePanel();
    });
    expect(result.current.isPanelOpen).toBe(true);
  });

  it("toggleFavoriteMedia: お気に入りの追加/削除と localStorage 永続化", () => {
    const params = makeParams();
    const { result } = renderHook(() => useEditorUiState(params));

    expect(result.current.favoriteMediaIds).toEqual([]);

    // 追加
    act(() => {
      result.current.toggleFavoriteMedia("media-1");
    });
    expect(result.current.favoriteMediaIds).toEqual(["media-1"]);

    // localStorage に永続化されている
    const stored = JSON.parse(localStorage.getItem("vodai-editor-favorites-test-project")!);
    expect(stored).toEqual(["media-1"]);

    // もう一つ追加
    act(() => {
      result.current.toggleFavoriteMedia("media-2");
    });
    expect(result.current.favoriteMediaIds).toEqual(["media-1", "media-2"]);

    // 削除
    act(() => {
      result.current.toggleFavoriteMedia("media-1");
    });
    expect(result.current.favoriteMediaIds).toEqual(["media-2"]);
  });

  it("handleAddMarker: マーカーを追加し、time 順にソートする", () => {
    const { result } = renderHook(() => useEditorUiState(makeParams()));

    expect(result.current.markers).toEqual([]);

    act(() => {
      result.current.handleAddMarker({ time: 10, label: "B", color: "blue" });
    });
    act(() => {
      result.current.handleAddMarker({ time: 2, label: "A", color: "red" });
    });
    act(() => {
      result.current.handleAddMarker({ time: 20, label: "C", color: "green" });
    });

    expect(result.current.markers).toHaveLength(3);
    expect(result.current.markers[0]!.label).toBe("A");
    expect(result.current.markers[0]!.time).toBe(2);
    expect(result.current.markers[1]!.label).toBe("B");
    expect(result.current.markers[1]!.time).toBe(10);
    expect(result.current.markers[2]!.label).toBe("C");
    expect(result.current.markers[2]!.time).toBe(20);
  });

  it("handleMarkerDelete: 指定 ID のマーカーを削除する", () => {
    const { result } = renderHook(() => useEditorUiState(makeParams()));

    act(() => {
      result.current.handleAddMarker({ time: 5, label: "M1", color: "red" });
    });
    act(() => {
      result.current.handleAddMarker({ time: 10, label: "M2", color: "blue" });
    });

    const markerId = result.current.markers[0]!.id;

    act(() => {
      result.current.handleMarkerDelete(markerId);
    });

    expect(result.current.markers).toHaveLength(1);
    expect(result.current.markers[0]!.label).toBe("M2");
  });

  it("handleMarkerClick: onSeek をマーカーの time で呼ぶ", () => {
    const params = makeParams();
    const { result } = renderHook(() => useEditorUiState(params));

    act(() => {
      result.current.handleAddMarker({ time: 7.5, label: "M", color: "orange" });
    });

    act(() => {
      result.current.handleMarkerClick(result.current.markers[0]!);
    });

    expect(params.onSeek).toHaveBeenCalledWith(7.5);
  });

  describe("codegen ポーリングの projectId 隔離", () => {
    it("ポーリング中にプロジェクトが切り替わったら applyChatCodeChanges を呼ばない", async () => {
      sendChatMessageMock.mockResolvedValueOnce({
        conversation_id: "conv-1",
        user_message_id: "user-1",
        assistant_message_id: "asst-1",
        job_id: "job-1",
      } as Awaited<ReturnType<typeof sendChatMessage>>);

      let resolveWait: (value: Awaited<ReturnType<typeof waitForCodegenResult>>) => void = () => {};
      waitForCodegenResultMock.mockImplementationOnce(
        () => new Promise((resolve) => { resolveWait = resolve; }),
      );

      const { result } = renderHook(() => useEditorUiState(makeParams()));

      await act(async () => {
        result.current.handleSendChatMessage("change something");
        await Promise.resolve();
      });

      // ポーリング中にプロジェクト切替が発生
      getWorkspaceStateMock.mockReturnValue(makeStoreState("proj-2"));

      await act(async () => {
        resolveWait({
          files: [{ action: "update", path: "src/x.tsx", content: "// changed" }],
          explanation: "",
        } as Awaited<ReturnType<typeof waitForCodegenResult>>);
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(applyChatCodeChangesMock).not.toHaveBeenCalled();
    });

    it("storageKey 変更で in-flight ポーリングが abort される", async () => {
      sendChatMessageMock.mockResolvedValueOnce({
        conversation_id: "conv-2",
        user_message_id: "user-2",
        assistant_message_id: "asst-2",
        job_id: "job-2",
      } as Awaited<ReturnType<typeof sendChatMessage>>);

      let capturedSignal: AbortSignal | undefined;
      waitForCodegenResultMock.mockImplementationOnce((_jobId, options) => {
        capturedSignal = options?.signal;
        return new Promise(() => {});
      });

      const initialParams = makeParams();
      const { result, rerender } = renderHook(
        (p: ReturnType<typeof makeParams>) => useEditorUiState(p),
        { initialProps: initialParams },
      );

      await act(async () => {
        result.current.handleSendChatMessage("test");
        await Promise.resolve();
      });

      expect(capturedSignal?.aborted).toBe(false);

      rerender(makeParams({ storageKey: "test-project-other" }));

      expect(capturedSignal?.aborted).toBe(true);
    });

    it("同じ storageKey での再 render では in-flight が abort されない (Strict Mode 互換)", async () => {
      sendChatMessageMock.mockResolvedValueOnce({
        conversation_id: "conv-strict",
        user_message_id: "user-strict",
        assistant_message_id: "asst-strict",
        job_id: "job-strict",
      } as Awaited<ReturnType<typeof sendChatMessage>>);

      let capturedSignal: AbortSignal | undefined;
      waitForCodegenResultMock.mockImplementationOnce((_jobId, options) => {
        capturedSignal = options?.signal;
        return new Promise(() => {});
      });

      const params = makeParams();
      const { result, rerender } = renderHook(
        (p: ReturnType<typeof makeParams>) => useEditorUiState(p),
        { initialProps: params },
      );

      await act(async () => {
        result.current.handleSendChatMessage("test");
        await Promise.resolve();
      });
      expect(capturedSignal?.aborted).toBe(false);

      // 同じ storageKey で複数回 rerender。Strict Mode 開発環境を擬似する。
      rerender(makeParams());
      rerender(makeParams());
      rerender(makeParams());

      expect(capturedSignal?.aborted).toBe(false);
    });

    it("unmount で in-flight ポーリングが abort される", async () => {
      sendChatMessageMock.mockResolvedValueOnce({
        conversation_id: "conv-3",
        user_message_id: "user-3",
        assistant_message_id: "asst-3",
        job_id: "job-3",
      } as Awaited<ReturnType<typeof sendChatMessage>>);

      let capturedSignal: AbortSignal | undefined;
      waitForCodegenResultMock.mockImplementationOnce((_jobId, options) => {
        capturedSignal = options?.signal;
        return new Promise(() => {});
      });

      const { result, unmount } = renderHook(() => useEditorUiState(makeParams()));

      await act(async () => {
        result.current.handleSendChatMessage("test");
        await Promise.resolve();
      });

      expect(capturedSignal?.aborted).toBe(false);
      unmount();
      expect(capturedSignal?.aborted).toBe(true);
    });
  });

  describe("チャット codegen 採否フィードバック", () => {
    beforeEach(() => {
      vi.useFakeTimers();
      sendChatFeedbackMock.mockResolvedValue({
        decision: "accept",
        updated_keys: [],
      });
    });

    function arrangeAppliedCodegen() {
      const preApplyFiles = new Map<string, WorkspaceFile>([
        ["src/app.tsx", { path: "src/app.tsx", content: "before", language: "typescript" }],
        ["src/keep.ts", { path: "src/keep.ts", content: "same", language: "typescript" }],
      ]);
      const store = makeStoreState("proj-1");
      store.files = preApplyFiles;
      getWorkspaceStateMock.mockReturnValue(store);
      sendChatMessageMock.mockResolvedValueOnce({
        conversation_id: "conv-feedback",
        user_message_id: "user-feedback",
        assistant_message_id: "asst-feedback",
        job_id: "job-feedback",
      } as Awaited<ReturnType<typeof sendChatMessage>>);
      waitForCodegenResultMock.mockResolvedValueOnce({
        files: [{ action: "update", path: "src/app.tsx", content: "after" }],
        explanation: "見た目を調整しました",
      } as Awaited<ReturnType<typeof waitForCodegenResult>>);
      applyChatCodeChangesMock.mockReturnValueOnce(1);

      return { store, preApplyFiles };
    }

    it("採用すると適用を維持し、accept feedback と 10 秒だけ Undo 表示を設定する", async () => {
      arrangeAppliedCodegen();
      const params = makeParams();
      const { result } = renderHook(() => useEditorUiState(params));

      await act(async () => {
        result.current.handleSendChatMessage("色を変えて");
        await flushPromises();
      });

      const assistant = result.current.chatMessages.find(msg => msg.role === "assistant");
      expect(assistant).toMatchObject({
        assistantMessageId: "asst-feedback",
        codegenJobId: "job-feedback",
        feedbackDecision: undefined,
      });

      act(() => {
        result.current.handleAcceptChatMessage(assistant!);
      });

      expect(sendChatFeedbackMock).toHaveBeenCalledWith("asst-feedback", "accept", ["src/app.tsx"], "artifacts/proj-1/manifest.json");
      expect(revertChatCodeChangesMock).not.toHaveBeenCalled();
      expect(result.current.chatMessages.at(-1)).toMatchObject({
        feedbackDecision: "accept",
        isUndoAvailable: true,
      });

      act(() => {
        vi.advanceTimersByTime(10_000);
      });

      expect(sendChatFeedbackMock).toHaveBeenCalledTimes(1);
      expect(result.current.chatMessages.at(-1)).toMatchObject({
        feedbackDecision: "accept",
        isUndoAvailable: false,
      });
    });

    it("却下すると適用前 snapshot へ戻し、reject feedback を送る", async () => {
      const { preApplyFiles } = arrangeAppliedCodegen();
      const params = makeParams();
      const { result } = renderHook(() => useEditorUiState(params));

      await act(async () => {
        result.current.handleSendChatMessage("色を変えて");
        await flushPromises();
      });

      const assistant = result.current.chatMessages.find(msg => msg.role === "assistant");

      act(() => {
        result.current.handleRejectChatMessage(assistant!);
      });

      expect(revertChatCodeChangesMock).toHaveBeenCalledTimes(1);
      expect(revertChatCodeChangesMock.mock.calls[0]![0]).toEqual(preApplyFiles);
      expect(params.onApplyWorkspaceToTimeline).toHaveBeenCalledTimes(2);
      expect(sendChatFeedbackMock).toHaveBeenCalledWith("asst-feedback", "reject", ["src/app.tsx"], "artifacts/proj-1/manifest.json");
      expect(result.current.chatMessages.at(-1)).toMatchObject({
        feedbackDecision: "reject",
        isUndoAvailable: false,
      });
    });

    it("採用後 10 秒以内に取り消すと snapshot へ戻し、implicit_reject feedback を送る", async () => {
      arrangeAppliedCodegen();
      const params = makeParams();
      const { result } = renderHook(() => useEditorUiState(params));

      await act(async () => {
        result.current.handleSendChatMessage("色を変えて");
        await flushPromises();
      });

      const assistant = result.current.chatMessages.find(msg => msg.role === "assistant");

      act(() => {
        result.current.handleAcceptChatMessage(assistant!);
      });

      const accepted = result.current.chatMessages.find(msg => msg.assistantMessageId === "asst-feedback");

      act(() => {
        result.current.handleUndoChatMessage(accepted!);
      });

      expect(revertChatCodeChangesMock).toHaveBeenCalledTimes(1);
      expect(params.onApplyWorkspaceToTimeline).toHaveBeenCalledTimes(2);
      expect(sendChatFeedbackMock).toHaveBeenNthCalledWith(1, "asst-feedback", "accept", ["src/app.tsx"], "artifacts/proj-1/manifest.json");
      expect(sendChatFeedbackMock).toHaveBeenNthCalledWith(2, "asst-feedback", "implicit_reject", ["src/app.tsx"], "artifacts/proj-1/manifest.json");
      expect(result.current.chatMessages.at(-1)).toMatchObject({
        feedbackDecision: "implicit_reject",
        isUndoAvailable: false,
      });

      act(() => {
        vi.advanceTimersByTime(10_000);
      });

      expect(sendChatFeedbackMock).toHaveBeenCalledTimes(2);
    });

    it("採用後に 10 秒無操作で経過しても implicit_reject は送らず、採用を維持する", async () => {
      arrangeAppliedCodegen();
      const { result } = renderHook(() => useEditorUiState(makeParams()));

      await act(async () => {
        result.current.handleSendChatMessage("色を変えて");
        await flushPromises();
      });

      const assistant = result.current.chatMessages.find(msg => msg.role === "assistant");

      act(() => {
        result.current.handleAcceptChatMessage(assistant!);
      });
      act(() => {
        vi.advanceTimersByTime(10_000);
      });

      expect(revertChatCodeChangesMock).not.toHaveBeenCalled();
      expect(sendChatFeedbackMock).toHaveBeenCalledTimes(1);
      expect(sendChatFeedbackMock).toHaveBeenCalledWith("asst-feedback", "accept", ["src/app.tsx"], "artifacts/proj-1/manifest.json");
      expect(result.current.chatMessages.at(-1)).toMatchObject({
        feedbackDecision: "accept",
        isUndoAvailable: false,
      });
    });
  });
});
