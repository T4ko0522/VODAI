import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useEditorUiState } from "../use-editor-ui-state";

vi.mock("../../../workspace/services/chat-api", () => ({
  sendChatMessage: vi.fn(),
  applyChatCodeChanges: vi.fn(),
}));

vi.mock("../../../workspace/state/workspace-store", () => ({
  useWorkspaceStore: {
    getState: vi.fn(() => ({
      projectId: "proj-1",
      files: new Map(),
      createFile: vi.fn(),
      updateFile: vi.fn(),
      deleteFile: vi.fn(),
    })),
  },
}));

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
    vi.restoreAllMocks();
    localStorage.clear();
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
    expect(result.current.markers[0].label).toBe("A");
    expect(result.current.markers[0].time).toBe(2);
    expect(result.current.markers[1].label).toBe("B");
    expect(result.current.markers[1].time).toBe(10);
    expect(result.current.markers[2].label).toBe("C");
    expect(result.current.markers[2].time).toBe(20);
  });

  it("handleMarkerDelete: 指定 ID のマーカーを削除する", () => {
    const { result } = renderHook(() => useEditorUiState(makeParams()));

    act(() => {
      result.current.handleAddMarker({ time: 5, label: "M1", color: "red" });
    });
    act(() => {
      result.current.handleAddMarker({ time: 10, label: "M2", color: "blue" });
    });

    const markerId = result.current.markers[0].id;

    act(() => {
      result.current.handleMarkerDelete(markerId);
    });

    expect(result.current.markers).toHaveLength(1);
    expect(result.current.markers[0].label).toBe("M2");
  });

  it("handleMarkerClick: onSeek をマーカーの time で呼ぶ", () => {
    const params = makeParams();
    const { result } = renderHook(() => useEditorUiState(params));

    act(() => {
      result.current.handleAddMarker({ time: 7.5, label: "M", color: "orange" });
    });

    act(() => {
      result.current.handleMarkerClick(result.current.markers[0]);
    });

    expect(params.onSeek).toHaveBeenCalledWith(7.5);
  });
});
