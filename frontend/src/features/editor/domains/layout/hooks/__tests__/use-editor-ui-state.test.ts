import type { ChatDonePayload, ChatFailedPayload, ChatMetaPayload } from "../../../workspace/services/chat-api";
import type { ChatCodeResponse } from "@/app/api/v1/chat/messages/schema";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyChatCodeChanges,
  createConversation,
  listConversationMessages,
  listConversations,
  sendChatMessage,
  streamChatMessage,
} from "../../../workspace/services/chat-api";
import { useWorkspaceStore } from "../../../workspace/state/workspace-store";
import { useEditorUiState } from "../use-editor-ui-state";

type StreamCallbacks = {
  onMeta?: (payload: ChatMetaPayload) => void
  onDone?: (payload: ChatDonePayload) => void
  onFailed?: (payload: ChatFailedPayload) => void
  onCode?: (code: ChatCodeResponse) => void
  onChunk?: (delta: string) => void
};

// streamChatMessage を mock し、テストから直接 callbacks を呼べるようにする。
// abort flag は handle 側に持たせ、テストから observable にする。
type CapturedStream = {
  callbacks: StreamCallbacks
  aborted: boolean
};

vi.mock("../../../workspace/services/chat-api", () => ({
  createConversation: vi.fn(),
  sendChatMessage: vi.fn(),
  applyChatCodeChanges: vi.fn(),
  streamChatMessage: vi.fn(),
  listConversations: vi.fn(),
  listConversationMessages: vi.fn(),
}));

vi.mock("../../../workspace/state/workspace-store", () => ({
  useWorkspaceStore: {
    getState: vi.fn(),
  },
}));

const createConversationMock = vi.mocked(createConversation);
const listConversationsMock = vi.mocked(listConversations);
const listConversationMessagesMock = vi.mocked(listConversationMessages);
const sendChatMessageMock = vi.mocked(sendChatMessage);
const applyChatCodeChangesMock = vi.mocked(applyChatCodeChanges);
const streamChatMessageMock = vi.mocked(streamChatMessage);
const getWorkspaceStateMock = vi.mocked(useWorkspaceStore.getState);

function captureStream(): CapturedStream {
  const captured: CapturedStream = { callbacks: {}, aborted: false };
  streamChatMessageMock.mockImplementationOnce((_id, cbs) => {
    captured.callbacks = cbs;
    return {
      abort: () => {
        captured.aborted = true;
      },
    };
  });
  return captured;
}

function makeStoreState(projectId: string = "proj-1"): ReturnType<typeof useWorkspaceStore.getState> {
  const state = {
    projectId,
    files: new Map(),
    directories: new Set(),
    activeFilePath: null,
    hydrationState: "idle",
    remoteSaveState: "idle",
    lastRemoteSavedAt: null,
    remoteSaveError: null,
    retryCount: 0,
    nextRetryAt: null,
    initFromTemplate: vi.fn(),
    hydrateWorkspace: vi.fn(),
    resetWorkspace: vi.fn(),
    createFile: vi.fn(),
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
    snapshotFiles: vi.fn(() => ({ files: new Map(), directories: new Set<string>() })),
    restoreFiles: vi.fn(),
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

describe("useEditorUiState", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    getWorkspaceStateMock.mockReturnValue(makeStoreState("proj-1"));
    // デフォルト: 会話作成は常に成功し、固定の ID を返す
    createConversationMock.mockResolvedValue("conv-default");
    listConversationsMock.mockResolvedValue([]);
    listConversationMessagesMock.mockResolvedValue([]);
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

  it("送信時に timeline と workspace の snapshot を user メッセージへ保持する", async () => {
    const workspaceSnapshot = { files: new Map(), directories: new Set<string>(["src"]) };
    const store = makeStoreState("proj-1");
    store.snapshotFiles = vi.fn(() => workspaceSnapshot);
    getWorkspaceStateMock.mockReturnValue(store);
    sendChatMessageMock.mockResolvedValueOnce({
      conversation_id: "conv-snapshot",
      user_message_id: "user-snapshot",
      assistant_message_id: "asst-snapshot",
      job_id: "job-snapshot",
    } as Awaited<ReturnType<typeof sendChatMessage>>);
    captureStream();
    const timelineSnapshot = [{ id: "clip-1" }] as never;
    const { result } = renderHook(() => useEditorUiState(makeParams({
      getTimelineClips: vi.fn(() => timelineSnapshot),
    })));

    await act(async () => {
      result.current.handleSendChatMessage("変更して");
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(store.snapshotFiles).toHaveBeenCalledTimes(1);
    expect(result.current.chatMessages[0]).toMatchObject({
      role: "user",
      content: "変更して",
      timelineSnapshot,
      workspaceSnapshot,
    });
  });

  it("handleRestoreSnapshot は workspace 復元、timeline 復元、workspace→timeline 反映の順で実行する", () => {
    const calls: string[] = [];
    const workspaceSnapshot = { files: new Map(), directories: new Set<string>(["src"]) };
    const timelineSnapshot = [{ id: "clip-restore" }] as never;
    const store = makeStoreState("proj-1");
    store.restoreFiles = vi.fn(() => calls.push("workspace"));
    getWorkspaceStateMock.mockReturnValue(store);
    const restoreTimelineClips = vi.fn(() => calls.push("timeline"));
    const onApplyWorkspaceToTimeline = vi.fn(() => calls.push("apply"));
    const { result } = renderHook(() => useEditorUiState(makeParams({
      restoreTimelineClips,
      onApplyWorkspaceToTimeline,
    })));

    act(() => {
      result.current.handleRestoreSnapshot({
        timelineSnapshot,
        workspaceSnapshot,
      });
    });

    expect(store.restoreFiles).toHaveBeenCalledWith(workspaceSnapshot);
    expect(restoreTimelineClips).toHaveBeenCalledWith(timelineSnapshot);
    expect(onApplyWorkspaceToTimeline).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(["workspace", "timeline", "apply"]);
  });

  describe("chat_reply / onerror ハンドリング", () => {
    it("onDone(chat_reply) で assistant メッセージが chatMessages に追加される (MUST-3)", async () => {
      sendChatMessageMock.mockResolvedValueOnce({
        conversation_id: "conv-cr1",
        user_message_id: "user-cr1",
        assistant_message_id: "asst-cr1",
        job_id: "job-cr1",
      } as Awaited<ReturnType<typeof sendChatMessage>>);

      const captured = captureStream();
      const { result } = renderHook(() => useEditorUiState(makeParams()));

      await act(async () => {
        result.current.handleSendChatMessage("どうすればいいですか？");
        await Promise.resolve();
      });

      await act(async () => {
        captured.callbacks.onDone?.({
          phase: "chat_done",
          response_type: "chat_reply",
          content: "こうすれば良いです。",
        });
        await Promise.resolve();
      });

      const messages = result.current.chatMessages;
      const assistantMsg = messages.find(m => m.role === "assistant" && m.content === "こうすれば良いです。");
      expect(assistantMsg).toBeDefined();
      expect(result.current.isChatLoading).toBe(false);
    });

    it("onDone(codegen_done) では code 取得完了まで loading を維持する", async () => {
      sendChatMessageMock.mockResolvedValueOnce({
        conversation_id: "conv-cd1",
        user_message_id: "user-cd1",
        assistant_message_id: "asst-cd1",
        job_id: "job-cd1",
      } as Awaited<ReturnType<typeof sendChatMessage>>);

      const captured = captureStream();
      const { result } = renderHook(() => useEditorUiState(makeParams()));

      await act(async () => {
        result.current.handleSendChatMessage("コードを変えてください");
        await Promise.resolve();
      });

      await act(async () => {
        captured.callbacks.onDone?.({
          phase: "codegen_done",
          codegen_job_id: "cg-cd1",
        });
        await Promise.resolve();
      });

      // onCode が呼ばれていないので system メッセージは追加されない
      // user メッセージのみ存在する
      const assistantMsgs = result.current.chatMessages.filter(m => m.role === "assistant");
      expect(assistantMsgs).toHaveLength(0);
      expect(result.current.isChatLoading).toBe(true);

      await act(async () => {
        captured.callbacks.onCode?.({
          files: [{ action: "update", path: "src/x.tsx", content: "// changed" }],
          explanation: "",
        });
        await Promise.resolve();
      });

      expect(result.current.isChatLoading).toBe(false);
    });
  });

  describe("codegen SSE ストリームの projectId 隔離", () => {
    it("onCode では即適用せず proposal を assistant メッセージに保持する", async () => {
      const store = makeStoreState("proj-1");
      store.files = new Map([
        ["src/x.tsx", { path: "src/x.tsx", content: "const a = 1;\n", language: "typescript" }],
      ]);
      getWorkspaceStateMock.mockReturnValue(store);
      sendChatMessageMock.mockResolvedValueOnce({
        conversation_id: "conv-proposal",
        user_message_id: "user-proposal",
        assistant_message_id: "asst-proposal",
        job_id: "job-proposal",
      } as Awaited<ReturnType<typeof sendChatMessage>>);

      const captured = captureStream();
      const { result } = renderHook(() => useEditorUiState(makeParams()));

      await act(async () => {
        result.current.handleSendChatMessage("change something");
        await Promise.resolve();
        await Promise.resolve();
      });

      await act(async () => {
        captured.callbacks.onCode?.({
          files: [{ action: "update", path: "src/x.tsx", content: "const a = 2;\n" }],
          explanation: "値を変更します",
        });
        await Promise.resolve();
      });

      expect(applyChatCodeChangesMock).not.toHaveBeenCalled();
      const proposalMessage = result.current.chatMessages.find(m => m.role === "assistant" && m.proposal);
      expect(proposalMessage?.proposal).toMatchObject({
        explanation: "値を変更します",
        status: "pending",
        files: [
          {
            path: "src/x.tsx",
            action: "update",
            content: "const a = 2;\n",
            addedLines: 1,
            removedLines: 1,
          },
        ],
      });
      expect(result.current.isChatLoading).toBe(false);
    });

    it("accept で applyChatCodeChanges と onApplyWorkspaceToTimeline を呼ぶ", async () => {
      const store = makeStoreState("proj-1");
      getWorkspaceStateMock.mockReturnValue(store);
      applyChatCodeChangesMock.mockReturnValueOnce(1);
      sendChatMessageMock.mockResolvedValueOnce({
        conversation_id: "conv-accept",
        user_message_id: "user-accept",
        assistant_message_id: "asst-accept",
        job_id: "job-accept",
      } as Awaited<ReturnType<typeof sendChatMessage>>);

      const onApplyWorkspaceToTimeline = vi.fn();
      const captured = captureStream();
      const { result } = renderHook(() => useEditorUiState(makeParams({ onApplyWorkspaceToTimeline })));

      await act(async () => {
        result.current.handleSendChatMessage("change something");
        await Promise.resolve();
        await Promise.resolve();
      });
      await act(async () => {
        captured.callbacks.onCode?.({
          files: [{ action: "update", path: "src/x.tsx", content: "// changed" }],
          explanation: "変更案",
        });
        await Promise.resolve();
      });

      const proposalMessage = result.current.chatMessages.find(m => m.proposal)!;
      act(() => {
        result.current.handleAcceptProposal(proposalMessage.id);
      });

      expect(applyChatCodeChangesMock).toHaveBeenCalledTimes(1);
      expect(applyChatCodeChangesMock).toHaveBeenCalledWith(
        {
          files: [{ action: "update", path: "src/x.tsx", content: "// changed" }],
          explanation: "変更案",
        },
        {
          createFile: store.createFile,
          updateFile: store.updateFile,
          deleteFile: store.deleteFile,
        },
      );
      expect(onApplyWorkspaceToTimeline).toHaveBeenCalledTimes(1);
      expect(result.current.chatMessages.find(m => m.id === proposalMessage.id)?.proposal?.status).toBe("accepted");
    });

    it("reject では applyChatCodeChanges を呼ばず rejected にする", async () => {
      getWorkspaceStateMock.mockReturnValue(makeStoreState("proj-1"));
      sendChatMessageMock.mockResolvedValueOnce({
        conversation_id: "conv-reject",
        user_message_id: "user-reject",
        assistant_message_id: "asst-reject",
        job_id: "job-reject",
      } as Awaited<ReturnType<typeof sendChatMessage>>);

      const captured = captureStream();
      const { result } = renderHook(() => useEditorUiState(makeParams()));

      await act(async () => {
        result.current.handleSendChatMessage("change something");
        await Promise.resolve();
        await Promise.resolve();
      });
      await act(async () => {
        captured.callbacks.onCode?.({
          files: [{ action: "update", path: "src/x.tsx", content: "// changed" }],
          explanation: "変更案",
        });
        await Promise.resolve();
      });

      const proposalMessage = result.current.chatMessages.find(m => m.proposal)!;
      act(() => {
        result.current.handleRejectProposal(proposalMessage.id);
      });

      expect(applyChatCodeChangesMock).not.toHaveBeenCalled();
      expect(result.current.chatMessages.find(m => m.id === proposalMessage.id)?.proposal?.status).toBe("rejected");
    });

    it("accept 決定後、proposalProjectIdsRef から該当 messageId のエントリが削除される", async () => {
      const store = makeStoreState("proj-1");
      getWorkspaceStateMock.mockReturnValue(store);
      applyChatCodeChangesMock.mockReturnValueOnce(1);
      sendChatMessageMock.mockResolvedValueOnce({
        conversation_id: "conv-accept-delete",
        user_message_id: "user-accept-delete",
        assistant_message_id: "asst-accept-delete",
        job_id: "job-accept-delete",
      } as Awaited<ReturnType<typeof sendChatMessage>>);

      const captured = captureStream();
      const { result } = renderHook(() => useEditorUiState(makeParams()));

      await act(async () => {
        result.current.handleSendChatMessage("change something");
        await Promise.resolve();
        await Promise.resolve();
      });
      await act(async () => {
        captured.callbacks.onCode?.({
          files: [{ action: "update", path: "src/x.tsx", content: "// changed" }],
          explanation: "変更案",
        });
        await Promise.resolve();
      });

      const proposalMessage = result.current.chatMessages.find(m => m.proposal)!;
      const deleteSpy = vi.spyOn(Map.prototype, "delete");

      act(() => {
        result.current.handleAcceptProposal(proposalMessage.id);
      });

      expect(deleteSpy).toHaveBeenCalledWith(proposalMessage.id);
      deleteSpy.mockRestore();
    });

    it("reject 決定後、proposalProjectIdsRef から該当 messageId のエントリが削除される", async () => {
      getWorkspaceStateMock.mockReturnValue(makeStoreState("proj-1"));
      sendChatMessageMock.mockResolvedValueOnce({
        conversation_id: "conv-reject-delete",
        user_message_id: "user-reject-delete",
        assistant_message_id: "asst-reject-delete",
        job_id: "job-reject-delete",
      } as Awaited<ReturnType<typeof sendChatMessage>>);

      const captured = captureStream();
      const { result } = renderHook(() => useEditorUiState(makeParams()));

      await act(async () => {
        result.current.handleSendChatMessage("change something");
        await Promise.resolve();
        await Promise.resolve();
      });
      await act(async () => {
        captured.callbacks.onCode?.({
          files: [{ action: "update", path: "src/x.tsx", content: "// changed" }],
          explanation: "変更案",
        });
        await Promise.resolve();
      });

      const proposalMessage = result.current.chatMessages.find(m => m.proposal)!;
      const deleteSpy = vi.spyOn(Map.prototype, "delete");

      act(() => {
        result.current.handleRejectProposal(proposalMessage.id);
      });

      expect(deleteSpy).toHaveBeenCalledWith(proposalMessage.id);
      deleteSpy.mockRestore();
    });

    it("storageKey 変更（プロジェクト切替）後は保留 proposal の accept ガードエントリがクリアされ、accept が無効になる", async () => {
      sendChatMessageMock.mockResolvedValueOnce({
        conversation_id: "conv-clear-guard",
        user_message_id: "user-clear-guard",
        assistant_message_id: "asst-clear-guard",
        job_id: "job-clear-guard",
      } as Awaited<ReturnType<typeof sendChatMessage>>);

      const captured = captureStream();
      const { result, rerender } = renderHook(
        (p: ReturnType<typeof makeParams>) => useEditorUiState(p),
        { initialProps: makeParams() },
      );

      await act(async () => {
        result.current.handleSendChatMessage("change something");
        await Promise.resolve();
        await Promise.resolve();
      });
      await act(async () => {
        captured.callbacks.onCode?.({
          files: [{ action: "update", path: "src/x.tsx", content: "// changed" }],
          explanation: "変更案",
        });
        await Promise.resolve();
      });

      const proposalMessage = result.current.chatMessages.find(m => m.proposal)!;

      // storageKey が変わりプロジェクト切替が発生。workspace store 側の
      // projectId 自体はモック上 proj-1 のままだが、切替ガード用 Map が
      // clear() されるため、切替前に作られた proposal の accept は
      // 「proposalProjectId 不明」として無効化されるべき。また、旧プロジェクト
      // の chatMessages 自体もクリアされるため、対象メッセージはもう存在しない。
      rerender(makeParams({ storageKey: "test-project-other" }));

      expect(result.current.chatMessages).toEqual([]);

      act(() => {
        result.current.handleAcceptProposal(proposalMessage.id);
      });

      expect(applyChatCodeChangesMock).not.toHaveBeenCalled();
      expect(result.current.chatMessages).toEqual([]);
    });

    it("storageKey 変更（プロジェクト切替）で旧プロジェクトの chatMessages がクリアされ、ガードに阻害されず新プロジェクトの履歴復元が実行される", async () => {
      listConversationsMock
        .mockResolvedValueOnce([
          {
            id: "conv-a",
            user_id: "11111111-1111-4111-8111-111111111111",
            project_id: "proj-A",
            title: "",
            message_count: 1,
            last_message_at: "2026-07-04T00:00:01.000Z",
            created_at: "2026-07-04T00:00:00.000Z",
            updated_at: "2026-07-04T00:00:01.000Z",
          },
        ])
        .mockResolvedValueOnce([
          {
            id: "conv-b",
            user_id: "11111111-1111-4111-8111-111111111111",
            project_id: "proj-B",
            title: "",
            message_count: 1,
            last_message_at: "2026-07-04T00:00:02.000Z",
            created_at: "2026-07-04T00:00:00.000Z",
            updated_at: "2026-07-04T00:00:02.000Z",
          },
        ]);
      listConversationMessagesMock
        .mockResolvedValueOnce([
          {
            id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
            role: "assistant",
            status: "completed",
            content: "proj-A の履歴",
            created_at: "2026-07-04T00:00:00.500Z",
          },
        ])
        .mockResolvedValueOnce([
          {
            id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
            role: "assistant",
            status: "completed",
            content: "proj-B の履歴",
            created_at: "2026-07-04T00:00:01.500Z",
          },
        ]);

      getWorkspaceStateMock.mockReturnValue(makeStoreState("proj-A"));

      const { result, rerender } = renderHook(
        (p: ReturnType<typeof makeParams>) => useEditorUiState(p),
        { initialProps: makeParams({ storageKey: "proj-A" }) },
      );

      // proj-A の履歴復元が完了し、chatMessages に proj-A のメッセージが残っている
      await vi.waitFor(() => {
        expect(result.current.chatMessages).toEqual([
          { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", role: "assistant", content: "proj-A の履歴" },
        ]);
      });

      // /editor/proj-A → /editor/proj-B への in-place 遷移を模する
      // （Editor 自体は再マウントされず、storageKey と store.projectId だけが変わる）
      getWorkspaceStateMock.mockReturnValue(makeStoreState("proj-B"));
      rerender(makeParams({ storageKey: "proj-B" }));

      // 切替直後、旧プロジェクト (proj-A) のチャットは残らずクリアされる
      expect(result.current.chatMessages).toEqual([]);

      // chatMessagesRef が旧メッセージで埋まったままだと復元ガードで
      // スキップされてしまうが、クリアされているため proj-B の履歴復元が実行される
      await vi.waitFor(() => {
        expect(result.current.chatMessages).toEqual([
          { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", role: "assistant", content: "proj-B の履歴" },
        ]);
      });
    });

    it("プロジェクト切替後の accept は無効で applyChatCodeChanges を呼ばない", async () => {
      getWorkspaceStateMock.mockReturnValue(makeStoreState("proj-1"));
      sendChatMessageMock.mockResolvedValueOnce({
        conversation_id: "conv-guard",
        user_message_id: "user-guard",
        assistant_message_id: "asst-guard",
        job_id: "job-guard",
      } as Awaited<ReturnType<typeof sendChatMessage>>);

      const captured = captureStream();
      const { result } = renderHook(() => useEditorUiState(makeParams()));

      await act(async () => {
        result.current.handleSendChatMessage("change something");
        await Promise.resolve();
        await Promise.resolve();
      });
      await act(async () => {
        captured.callbacks.onCode?.({
          files: [{ action: "update", path: "src/x.tsx", content: "// changed" }],
          explanation: "変更案",
        });
        await Promise.resolve();
      });

      const proposalMessage = result.current.chatMessages.find(m => m.proposal)!;
      getWorkspaceStateMock.mockReturnValue(makeStoreState("proj-2"));

      act(() => {
        result.current.handleAcceptProposal(proposalMessage.id);
      });

      expect(applyChatCodeChangesMock).not.toHaveBeenCalled();
      expect(result.current.chatMessages.find(m => m.id === proposalMessage.id)?.proposal?.status).toBe("pending");
    });

    it("受信中にプロジェクトが切り替わったら onCode 内で applyChatCodeChanges を呼ばない", async () => {
      sendChatMessageMock.mockResolvedValueOnce({
        conversation_id: "conv-1",
        user_message_id: "user-1",
        assistant_message_id: "asst-1",
        job_id: "job-1",
      } as Awaited<ReturnType<typeof sendChatMessage>>);

      const captured = captureStream();

      const { result } = renderHook(() => useEditorUiState(makeParams()));

      await act(async () => {
        result.current.handleSendChatMessage("change something");
        await Promise.resolve();
      });

      // SSE 受信中にプロジェクト切替が発生
      getWorkspaceStateMock.mockReturnValue(makeStoreState("proj-2"));

      await act(async () => {
        captured.callbacks.onCode?.({
          files: [{ action: "update", path: "src/x.tsx", content: "// changed" }],
          explanation: "",
        });
        await Promise.resolve();
      });

      expect(applyChatCodeChangesMock).not.toHaveBeenCalled();
    });

    it("storageKey 変更で in-flight SSE ハンドルが abort される", async () => {
      sendChatMessageMock.mockResolvedValueOnce({
        conversation_id: "conv-2",
        user_message_id: "user-2",
        assistant_message_id: "asst-2",
        job_id: "job-2",
      } as Awaited<ReturnType<typeof sendChatMessage>>);

      const captured = captureStream();

      const initialParams = makeParams();
      const { result, rerender } = renderHook(
        (p: ReturnType<typeof makeParams>) => useEditorUiState(p),
        { initialProps: initialParams },
      );

      await act(async () => {
        result.current.handleSendChatMessage("test");
        await Promise.resolve();
      });

      expect(captured.aborted).toBe(false);

      rerender(makeParams({ storageKey: "test-project-other" }));

      expect(captured.aborted).toBe(true);
      expect(result.current.isChatLoading).toBe(false);
    });

    it("codegen_done 後の code 取得中も storageKey 変更で abort される", async () => {
      sendChatMessageMock.mockResolvedValueOnce({
        conversation_id: "conv-after-done",
        user_message_id: "user-after-done",
        assistant_message_id: "asst-after-done",
        job_id: "job-after-done",
      } as Awaited<ReturnType<typeof sendChatMessage>>);

      const captured = captureStream();

      const { result, rerender } = renderHook(
        (p: ReturnType<typeof makeParams>) => useEditorUiState(p),
        { initialProps: makeParams() },
      );

      await act(async () => {
        result.current.handleSendChatMessage("test");
        await Promise.resolve();
      });

      await act(async () => {
        captured.callbacks.onDone?.({
          phase: "codegen_done",
          codegen_job_id: "cg-after-done",
        });
        await Promise.resolve();
      });

      expect(result.current.isChatLoading).toBe(true);

      rerender(makeParams({ storageKey: "test-project-other" }));

      expect(captured.aborted).toBe(true);
      expect(result.current.isChatLoading).toBe(false);
    });

    it("同じ storageKey での再 render では in-flight が abort されない (Strict Mode 互換)", async () => {
      sendChatMessageMock.mockResolvedValueOnce({
        conversation_id: "conv-strict",
        user_message_id: "user-strict",
        assistant_message_id: "asst-strict",
        job_id: "job-strict",
      } as Awaited<ReturnType<typeof sendChatMessage>>);

      const captured = captureStream();

      const params = makeParams();
      const { result, rerender } = renderHook(
        (p: ReturnType<typeof makeParams>) => useEditorUiState(p),
        { initialProps: params },
      );

      await act(async () => {
        result.current.handleSendChatMessage("test");
        await Promise.resolve();
      });
      expect(captured.aborted).toBe(false);

      // 同じ storageKey で複数回 rerender。Strict Mode 開発環境を擬似する。
      rerender(makeParams());
      rerender(makeParams());
      rerender(makeParams());

      expect(captured.aborted).toBe(false);
    });

    it("unmount で in-flight SSE ハンドルが abort される", async () => {
      sendChatMessageMock.mockResolvedValueOnce({
        conversation_id: "conv-3",
        user_message_id: "user-3",
        assistant_message_id: "asst-3",
        job_id: "job-3",
      } as Awaited<ReturnType<typeof sendChatMessage>>);

      const captured = captureStream();

      const { result, unmount } = renderHook(() => useEditorUiState(makeParams()));

      await act(async () => {
        result.current.handleSendChatMessage("test");
        await Promise.resolve();
      });

      expect(captured.aborted).toBe(false);
      unmount();
      expect(captured.aborted).toBe(true);
    });
  });

  describe("conversation_id 管理", () => {
    it("mount 時に最新会話の completed メッセージを復元し、その conversation_id を次回送信で再利用する", async () => {
      const convId = "72e5f82b-2dd0-4d1e-a5b8-7ce95eb601b6";
      listConversationsMock.mockResolvedValueOnce([
        {
          id: convId,
          user_id: "11111111-1111-4111-8111-111111111111",
          project_id: "proj-1",
          title: "",
          message_count: 2,
          last_message_at: "2026-07-04T00:00:02.000Z",
          created_at: "2026-07-04T00:00:00.000Z",
          updated_at: "2026-07-04T00:00:02.000Z",
        },
      ]);
      listConversationMessagesMock.mockResolvedValueOnce([
        {
          id: "22222222-2222-4222-8222-222222222222",
          role: "user",
          status: "completed",
          content: "前の指示",
          created_at: "2026-07-04T00:00:01.000Z",
        },
        {
          id: "33333333-3333-4333-8333-333333333333",
          role: "assistant",
          status: "completed",
          content: "前の返答",
          created_at: "2026-07-04T00:00:02.000Z",
        },
        {
          id: "44444444-4444-4444-8444-444444444444",
          role: "assistant",
          status: "streaming",
          content: "未完了",
          created_at: "2026-07-04T00:00:03.000Z",
        },
      ]);
      sendChatMessageMock.mockResolvedValueOnce({
        conversation_id: convId,
        user_message_id: "user-after-restore",
        assistant_message_id: "asst-after-restore",
        job_id: "job-after-restore",
      } as Awaited<ReturnType<typeof sendChatMessage>>);
      captureStream();

      const { result } = renderHook(() => useEditorUiState(makeParams({ storageKey: "proj-1" })));

      await vi.waitFor(() => {
        expect(result.current.chatMessages).toEqual([
          { id: "22222222-2222-4222-8222-222222222222", role: "user", content: "前の指示" },
          { id: "33333333-3333-4333-8333-333333333333", role: "assistant", content: "前の返答" },
        ]);
      });
      expect(result.current.isChatLoading).toBe(false);

      await act(async () => {
        result.current.handleSendChatMessage("続き");
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(createConversationMock).not.toHaveBeenCalled();
      expect(sendChatMessageMock).toHaveBeenCalledWith("proj-1", convId, "続き", expect.anything());
    });

    it("mount 時に会話がない場合は何もしない", async () => {
      listConversationsMock.mockResolvedValueOnce([]);

      const { result } = renderHook(() => useEditorUiState(makeParams({ storageKey: "proj-1" })));

      await vi.waitFor(() => {
        expect(listConversationsMock).toHaveBeenCalledWith("proj-1");
      });
      await vi.waitFor(() => {
        expect(result.current.isChatLoading).toBe(false);
      });
      expect(listConversationMessagesMock).not.toHaveBeenCalled();
      expect(result.current.chatMessages).toEqual([]);
    });

    it("初回送信時に createConversation が呼ばれ、conversation_id が sendChatMessage に渡される", async () => {
      const convId = "conv-new-123";
      createConversationMock.mockResolvedValueOnce(convId);
      sendChatMessageMock.mockResolvedValueOnce({
        conversation_id: convId,
        user_message_id: "user-x",
        assistant_message_id: "asst-x",
        job_id: "job-x",
      } as Awaited<ReturnType<typeof sendChatMessage>>);

      captureStream();
      const { result } = renderHook(() => useEditorUiState(makeParams()));

      await act(async () => {
        result.current.handleSendChatMessage("テストメッセージ");
        // createConversation → sendChatMessage のチェーンが flush されるまで待つ
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(createConversationMock).toHaveBeenCalledTimes(1);
      expect(createConversationMock).toHaveBeenCalledWith("proj-1");
      // sendChatMessage の第 2 引数が conversation_id であることを確認
      expect(sendChatMessageMock).toHaveBeenCalledWith(
        "proj-1",
        convId,
        "テストメッセージ",
        expect.anything(),
      );
    });

    it("2回目の送信では createConversation が呼ばれず、同じ conversation_id が再利用される", async () => {
      const convId = "conv-reuse-456";
      createConversationMock.mockResolvedValueOnce(convId);
      sendChatMessageMock.mockResolvedValue({
        conversation_id: convId,
        user_message_id: "user-y",
        assistant_message_id: "asst-y",
        job_id: "job-y",
      } as Awaited<ReturnType<typeof sendChatMessage>>);
      streamChatMessageMock.mockImplementation((_id, cbs) => {
        // done を即座に呼んで loading を false にする
        queueMicrotask(() => cbs.onDone?.({ phase: "chat_done", content: "ok" }));
        return { abort: () => {} };
      });

      const { result } = renderHook(() => useEditorUiState(makeParams()));

      // 1回目
      await act(async () => {
        result.current.handleSendChatMessage("1回目");
        await Promise.resolve();
        await Promise.resolve();
      });
      // loading が false になるまで待つ
      await vi.waitFor(() => {
        expect(result.current.isChatLoading).toBe(false);
      });

      // 2回目
      await act(async () => {
        result.current.handleSendChatMessage("2回目");
        await Promise.resolve();
        await Promise.resolve();
      });

      // createConversation は1回だけ
      expect(createConversationMock).toHaveBeenCalledTimes(1);
      // sendChatMessage は2回とも同じ conversation_id で呼ばれる
      expect(sendChatMessageMock).toHaveBeenNthCalledWith(
        2,
        "proj-1",
        convId,
        "2回目",
        expect.anything(),
      );
    });
  });
});
