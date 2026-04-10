// @vitest-environment jsdom
import type { MediaItem, TimelineClip } from "../../../types";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ClipPropertyPopover } from "./clip-property-popover";

afterEach(() => {
  cleanup();
});

function makeClip(overrides: Partial<TimelineClip> = {}): TimelineClip {
  return {
    id: "clip-1",
    mediaId: "media-1",
    trackId: "track-1",
    start: 2,
    duration: 5,
    offset: 0,
    speed: 1,
    ...overrides,
  };
}

const videoMedia: MediaItem = {
  id: "media-1",
  url: "https://example.com/video.mp4",
  prompt: "test video",
  duration: 10,
  aspectRatio: "16:9",
  status: "ready",
  type: "video",
};

function createMockRefs() {
  // scrollContainer に data-clip-id 要素を入れる
  const scrollContainer = document.createElement("div");
  const clipEl = document.createElement("div");
  clipEl.setAttribute("data-clip-id", "clip-1");
  scrollContainer.appendChild(clipEl);
  document.body.appendChild(scrollContainer);

  const wrapper = document.createElement("div");
  document.body.appendChild(wrapper);

  // getBoundingClientRect のモック
  vi.spyOn(clipEl, "getBoundingClientRect").mockReturnValue({
    left: 100,
    top: 50,
    right: 300,
    bottom: 130,
    width: 200,
    height: 80,
    x: 100,
    y: 50,
    toJSON: () => {},
  });

  vi.spyOn(wrapper, "getBoundingClientRect").mockReturnValue({
    left: 0,
    top: 0,
    right: 800,
    bottom: 400,
    width: 800,
    height: 400,
    x: 0,
    y: 0,
    toJSON: () => {},
  });

  return {
    scrollContainerRef: { current: scrollContainer },
    wrapperRef: { current: wrapper },
    cleanup: () => {
      document.body.removeChild(scrollContainer);
      document.body.removeChild(wrapper);
    },
  };
}

function renderPopover(
  clipOverrides: Partial<TimelineClip> = {},
  mediaOverride?: MediaItem,
) {
  const clip = makeClip(clipOverrides);
  const refs = createMockRefs();
  const onUpdateClip = vi.fn();
  const onDeleteClip = vi.fn();
  const onDuplicateClip = vi.fn();
  const onSplitClip = vi.fn();
  const onOpenInspector = vi.fn();
  const onClose = vi.fn();

  const result = render(
    <ClipPropertyPopover
      clip={clip}
      media={mediaOverride ?? videoMedia}
      clipId={clip.id}
      anchorPoint={{ x: 200, y: 150 }}
      scrollContainerRef={refs.scrollContainerRef}
      wrapperRef={refs.wrapperRef}
      onUpdateClip={onUpdateClip}
      onDeleteClip={onDeleteClip}
      onDuplicateClip={onDuplicateClip}
      onSplitClip={onSplitClip}
      currentTime={5}
      onOpenInspector={onOpenInspector}
      onClose={onClose}
    />,
  );

  return {
    clip,
    onUpdateClip,
    onDeleteClip,
    onDuplicateClip,
    onSplitClip,
    onOpenInspector,
    onClose,
    refs,
    ...result,
    cleanup: () => {
      result.unmount();
      refs.cleanup();
    },
  };
}

describe("ClipPropertyPopover", () => {
  it("クリップ名を表示する", () => {
    const { cleanup: cleanupAll } = renderPopover();
    expect(screen.getByText("test video")).toBeTruthy();
    cleanupAll();
  });

  it("テキストクリップの場合テキストを表示する", () => {
    const { cleanup: cleanupAll } = renderPopover({
      textOverlay: {
        text: "Hello World",
        fontSize: 48,
        fontFamily: "sans-serif",
        fontWeight: 600,
        color: "#ffffff",
        backgroundColor: "#000000",
        backgroundOpacity: 0,
        textAlign: "center",
        position: { x: 50, y: 50 },
        animation: "none",
      },
    });
    expect(screen.getByText("Hello World")).toBeTruthy();
    cleanupAll();
  });

  it("テキストクリップでは速度/音量コントロールを非表示にする", () => {
    const { cleanup: cleanupAll } = renderPopover({
      textOverlay: {
        text: "テスト",
        fontSize: 48,
        fontFamily: "sans-serif",
        fontWeight: 600,
        color: "#ffffff",
        backgroundColor: "#000000",
        backgroundOpacity: 0,
        textAlign: "center",
        position: { x: 50, y: 50 },
        animation: "none",
      },
    });
    expect(screen.queryByText("速度")).toBeNull();
    expect(screen.queryByText("音量")).toBeNull();
    cleanupAll();
  });

  it("速度プリセットボタンをクリックすると onUpdateClip が呼ばれる", async () => {
    const user = userEvent.setup();
    const { onUpdateClip, cleanup: cleanupAll } = renderPopover();

    const btn2x = screen.getByText("2x");
    await user.click(btn2x);
    expect(onUpdateClip).toHaveBeenCalledWith("clip-1", { speed: 2 });
    cleanupAll();
  });

  it("ミュートボタンをクリックすると volume: 0 に設定される", async () => {
    const user = userEvent.setup();
    const { onUpdateClip, cleanup: cleanupAll } = renderPopover({ volume: 1 });

    const muteBtn = screen.getByLabelText("ミュート");
    await user.click(muteBtn);
    expect(onUpdateClip).toHaveBeenCalledWith("clip-1", { volume: 0 });
    cleanupAll();
  });

  it("ミュート状態でクリックすると volume: 1 に復帰する", async () => {
    const user = userEvent.setup();
    const { onUpdateClip, cleanup: cleanupAll } = renderPopover({ volume: 0 });

    const unmuteBtn = screen.getByLabelText("ミュート解除");
    await user.click(unmuteBtn);
    expect(onUpdateClip).toHaveBeenCalledWith("clip-1", { volume: 1 });
    cleanupAll();
  });

  it("カットボタンをクリックすると再生位置で onSplitClip が呼ばれる", async () => {
    const user = userEvent.setup();
    const { onSplitClip, cleanup: cleanupAll } = renderPopover();

    await user.click(screen.getByLabelText("再生位置でカット"));
    // currentTime=5, clip.start=2, clip.end=7 → 再生位置がクリップ内なのでカット可能
    expect(onSplitClip).toHaveBeenCalledWith("clip-1", 5);
    cleanupAll();
  });

  it("複製ボタンをクリックすると onDuplicateClip が呼ばれる", async () => {
    const user = userEvent.setup();
    const { onDuplicateClip, cleanup: cleanupAll } = renderPopover();

    await user.click(screen.getByLabelText("クリップを複製"));
    expect(onDuplicateClip).toHaveBeenCalledWith(["clip-1"]);
    cleanupAll();
  });

  it("削除ボタンをクリックすると onDeleteClip が呼ばれる", async () => {
    const user = userEvent.setup();
    const { onDeleteClip, cleanup: cleanupAll } = renderPopover();

    await user.click(screen.getByLabelText("クリップを削除"));
    expect(onDeleteClip).toHaveBeenCalledWith(["clip-1"]);
    cleanupAll();
  });

  it("ロックボタンをクリックすると isLocked が切り替わる", async () => {
    const user = userEvent.setup();
    const { onUpdateClip, cleanup: cleanupAll } = renderPopover();

    await user.click(screen.getByLabelText("ロック"));
    expect(onUpdateClip).toHaveBeenCalledWith("clip-1", { isLocked: true });
    cleanupAll();
  });

  it("詳細ボタンをクリックすると onOpenInspector が呼ばれる", async () => {
    const user = userEvent.setup();
    const { onOpenInspector, cleanup: cleanupAll } = renderPopover();

    await user.click(screen.getByText("詳細"));
    expect(onOpenInspector).toHaveBeenCalled();
    cleanupAll();
  });

  it("ロック中のクリップでは分割・削除ボタンが無効化される", () => {
    const { cleanup: cleanupAll } = renderPopover({ isLocked: true });

    const splitBtn = screen.getByLabelText("再生位置でカット");
    const deleteBtn = screen.getByLabelText("クリップを削除");
    expect(splitBtn).toBeInstanceOf(HTMLButtonElement);
    expect((splitBtn as HTMLButtonElement).disabled).toBe(true);
    expect((deleteBtn as HTMLButtonElement).disabled).toBe(true);
    cleanupAll();
  });

  it("Escape キーで onClose が呼ばれる", async () => {
    const user = userEvent.setup();
    const { onClose, cleanup: cleanupAll } = renderPopover();

    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalled();
    cleanupAll();
  });
});
