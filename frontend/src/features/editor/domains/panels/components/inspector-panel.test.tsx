// @vitest-environment jsdom
import type { MediaItem, TextOverlayStyle, TimelineClip } from "../../../types";
import { cleanup, fireEvent, render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeClip, makeMedia, makeTextOverlay, makeTrack } from "@/__test-utils__/editor-factories";
import { FONT_SIZE_LIMITS } from "../../../constants";
import { InspectorPanel } from "./inspector-panel";

afterEach(() => {
  cleanup();
});

const track = makeTrack();

const videoMedia: MediaItem = makeMedia({
  prompt: "test video",
  aspectRatio: "16:9",
  status: "ready",
});

function renderInspector(
  clipOverrides: Partial<TimelineClip> = {},
  props: {
    media?: MediaItem
    onUpdateClip?: (id: string, changes: Partial<TimelineClip>) => void
    currentTime?: number
  } = {},
) {
  const clip = makeClip({ start: 2, offset: 1, ...clipOverrides });
  const onUpdateClip = props.onUpdateClip ?? vi.fn<(id: string, changes: Partial<TimelineClip>) => void>();
  return {
    clip,
    onUpdateClip,
    ...render(
      <InspectorPanel
        selectedClipId="clip-1"
        clips={[clip]}
        mediaMap={{ "media-1": props.media ?? videoMedia }}
        tracks={[track]}
        onUpdateClip={onUpdateClip}
        currentTime={props.currentTime ?? 3}
      />,
    ),
  };
}

describe("InspectorPanel - Freeze Frame", () => {
  it("shows Freeze Frame section for video clips", () => {
    const { container } = renderInspector();
    const spans = container.querySelectorAll("span");
    const hasFreezeFrame = Array.from(spans).some(
      el => el.textContent?.trim() === "フリーズフレーム",
    );
    expect(hasFreezeFrame).toBe(true);
  });

  it("does not show Freeze Frame section for audio clips", () => {
    const audioMedia: MediaItem = { ...videoMedia, type: "audio" };
    const { container } = renderInspector({}, { media: audioMedia });
    const spans = container.querySelectorAll("span");
    const hasFreezeFrame = Array.from(spans).some(
      el => el.textContent?.trim() === "フリーズフレーム",
    );
    expect(hasFreezeFrame).toBe(false);
  });

  it("enables freeze when toggle is clicked", async () => {
    const user = userEvent.setup();
    const onUpdateClip = vi.fn();
    const { container } = renderInspector({}, { onUpdateClip });

    const toggle = container.querySelector("[aria-label='Toggle freeze frame']") as HTMLButtonElement;
    expect(toggle).toBeTruthy();
    await user.click(toggle);
    expect(onUpdateClip).toHaveBeenCalledWith("clip-1", { freezeAt: 1 }); // clip.offset
  });

  it("disables freeze when toggle is clicked while enabled", async () => {
    const user = userEvent.setup();
    const onUpdateClip = vi.fn();
    const { container } = renderInspector({ freezeAt: 3 }, { onUpdateClip });

    const toggle = container.querySelector("[aria-label='Toggle freeze frame']") as HTMLButtonElement;
    expect(toggle).toBeTruthy();
    await user.click(toggle);
    expect(onUpdateClip).toHaveBeenCalledWith("clip-1", { freezeAt: undefined });
  });

  it("shows capture button when freeze is enabled", () => {
    const { container } = renderInspector({ freezeAt: 2.5 });
    expect(container.textContent).toContain("再生位置でフリーズ");
  });

  it("captures freeze at playhead position", async () => {
    const user = userEvent.setup();
    const onUpdateClip = vi.fn();
    // clip.start=2, clip.offset=1, currentTime=4
    // freezeAt = currentTime - clip.start + clip.offset = 4 - 2 + 1 = 3
    const { container } = renderInspector({ freezeAt: 0 }, { onUpdateClip, currentTime: 4 });

    const buttons = container.querySelectorAll("button");
    const captureBtn = Array.from(buttons).find(
      btn => btn.textContent?.includes("再生位置でフリーズ"),
    );
    expect(captureBtn).toBeTruthy();
    await user.click(captureBtn!);
    expect(onUpdateClip).toHaveBeenCalledWith("clip-1", { freezeAt: 3 });
  });
});

const defaultTextOverlay: TextOverlayStyle = makeTextOverlay();

function renderTextInspector(
  textOverlay: TextOverlayStyle = defaultTextOverlay,
  onUpdateClip?: (id: string, changes: Partial<TimelineClip>) => void,
) {
  const clip = makeClip({
    start: 2,
    offset: 1,
    mediaId: "",
    textOverlay,
  });
  const updateFn = onUpdateClip ?? vi.fn<(id: string, changes: Partial<TimelineClip>) => void>();
  return {
    clip,
    onUpdateClip: updateFn,
    ...render(
      <InspectorPanel
        selectedClipId="clip-1"
        clips={[clip]}
        mediaMap={{}}
        tracks={[track]}
        onUpdateClip={updateFn}
      />,
    ),
  };
}

describe("InspectorPanel - Strokes", () => {
  it("shows Strokes section for text clips", () => {
    const { container } = renderTextInspector();
    expect(container.textContent).toContain("アウトライン（フチ）");
  });

  it("adds a stroke when add button is clicked", async () => {
    const user = userEvent.setup();
    const onUpdateClip = vi.fn();
    const { container } = renderTextInspector(defaultTextOverlay, onUpdateClip);

    const buttons = container.querySelectorAll("button");
    const addBtn = Array.from(buttons).find(
      btn => btn.textContent?.includes("フチを追加"),
    );
    expect(addBtn).toBeTruthy();
    await user.click(addBtn!);

    expect(onUpdateClip).toHaveBeenCalledWith("clip-1", {
      textOverlay: expect.objectContaining({
        strokes: [{ color: "#000000", width: 3 }],
      }),
    });
  });

  it("removes a stroke when delete button is clicked", async () => {
    const user = userEvent.setup();
    const onUpdateClip = vi.fn();
    const overlayWithStrokes: TextOverlayStyle = {
      ...defaultTextOverlay,
      strokes: [{ color: "#ff0000", width: 5 }],
    };
    const { container } = renderTextInspector(overlayWithStrokes, onUpdateClip);

    const deleteBtn = container.querySelector("[aria-label='フチ 1 を削除']") as HTMLButtonElement;
    expect(deleteBtn).toBeTruthy();
    await user.click(deleteBtn);

    expect(onUpdateClip).toHaveBeenCalledWith("clip-1", {
      textOverlay: expect.objectContaining({
        strokes: [],
      }),
    });
  });
});

describe("InspectorPanel - Font Size", () => {
  it("300px 超ではスライダーを無効化し、数値入力は 1000px まで保持する", () => {
    const overlay = makeTextOverlay({ fontSize: 500 });
    const { container } = renderTextInspector(overlay);

    const slider = container.querySelector(`input[type="range"][max="${FONT_SIZE_LIMITS.SLIDER_MAX}"]`) as HTMLInputElement;
    const numberInput = container.querySelector(`input[type="number"][max="${FONT_SIZE_LIMITS.MAX}"]`) as HTMLInputElement;

    expect(slider).toBeTruthy();
    expect(slider.value).toBe(String(FONT_SIZE_LIMITS.SLIDER_MAX));
    expect(slider.disabled).toBe(true);
    expect(container.textContent).toContain("300px 超は数値入力で調整");
    expect(numberInput).toBeTruthy();
    expect(numberInput.value).toBe("500");
  });

  it("数値入力は入力中に更新せず blur で 12..1000 にクランプする", () => {
    const onUpdateClip = vi.fn();
    const { container } = renderTextInspector(makeTextOverlay({ fontSize: 48 }), onUpdateClip);
    const numberInput = container.querySelector(`input[type="number"][max="${FONT_SIZE_LIMITS.MAX}"]`) as HTMLInputElement;

    fireEvent.change(numberInput, { target: { value: "1200" } });
    expect(onUpdateClip).not.toHaveBeenCalled();

    fireEvent.blur(numberInput);

    expect(onUpdateClip).toHaveBeenLastCalledWith("clip-1", {
      textOverlay: expect.objectContaining({ fontSize: FONT_SIZE_LIMITS.MAX }),
    });
  });

  it("数値入力は Enter でも 12..1000 にクランプする", () => {
    const onUpdateClip = vi.fn();
    const { container } = renderTextInspector(makeTextOverlay({ fontSize: 48 }), onUpdateClip);
    const numberInput = container.querySelector(`input[type="number"][max="${FONT_SIZE_LIMITS.MAX}"]`) as HTMLInputElement;

    fireEvent.change(numberInput, { target: { value: "8" } });
    fireEvent.keyDown(numberInput, { key: "Enter" });

    expect(onUpdateClip).toHaveBeenLastCalledWith("clip-1", {
      textOverlay: expect.objectContaining({ fontSize: FONT_SIZE_LIMITS.MIN }),
    });
  });
});

describe("InspectorPanel - Background Padding", () => {
  it("backgroundPaddingX/Y 未指定時は fontSize 由来のデフォルト (fontSize*0.5 / fontSize*0.25) をスライダーに表示する", () => {
    // defaultTextOverlay.fontSize = 48 → X = 24, Y = 12
    const { container } = renderTextInspector();

    const xSlider = container.querySelector("input[aria-label=\"背景の横パディング\"]") as HTMLInputElement;
    const ySlider = container.querySelector("input[aria-label=\"背景の縦パディング\"]") as HTMLInputElement;

    expect(xSlider.value).toBe("24");
    expect(ySlider.value).toBe("12");
  });

  it("fontSize が異なる場合はデフォルト表示値も追従する", () => {
    const { container } = renderTextInspector(makeTextOverlay({ fontSize: 100 }));

    const xSlider = container.querySelector("input[aria-label=\"背景の横パディング\"]") as HTMLInputElement;
    const ySlider = container.querySelector("input[aria-label=\"背景の縦パディング\"]") as HTMLInputElement;

    expect(xSlider.value).toBe("50");
    expect(ySlider.value).toBe("25");
  });

  it("横パディングを変更すると backgroundPaddingX のみ書き込む (Y は未指定のまま)", () => {
    const onUpdateClip = vi.fn();
    const { container } = renderTextInspector(defaultTextOverlay, onUpdateClip);
    const xSlider = container.querySelector("input[aria-label=\"背景の横パディング\"]") as HTMLInputElement;

    fireEvent.change(xSlider, { target: { value: "48" } });

    expect(onUpdateClip).toHaveBeenLastCalledWith("clip-1", {
      textOverlay: expect.objectContaining({ backgroundPaddingX: 48 }),
    });
    const updated = (onUpdateClip.mock.lastCall![1] as { textOverlay: TextOverlayStyle }).textOverlay;
    expect(updated.backgroundPaddingY).toBeUndefined();
  });

  it("縦パディングを変更すると backgroundPaddingY のみ書き込む (X は未指定のまま)", () => {
    const onUpdateClip = vi.fn();
    const { container } = renderTextInspector(defaultTextOverlay, onUpdateClip);
    const ySlider = container.querySelector("input[aria-label=\"背景の縦パディング\"]") as HTMLInputElement;

    fireEvent.change(ySlider, { target: { value: "30" } });

    expect(onUpdateClip).toHaveBeenLastCalledWith("clip-1", {
      textOverlay: expect.objectContaining({ backgroundPaddingY: 30 }),
    });
    const updated = (onUpdateClip.mock.lastCall![1] as { textOverlay: TextOverlayStyle }).textOverlay;
    expect(updated.backgroundPaddingX).toBeUndefined();
  });

  it("既存の backgroundPaddingX/Y をスライダーに反映する", () => {
    const overlay: TextOverlayStyle = { ...defaultTextOverlay, backgroundPaddingX: 100, backgroundPaddingY: 60 };
    const { container } = renderTextInspector(overlay);

    const xSlider = container.querySelector("input[aria-label=\"背景の横パディング\"]") as HTMLInputElement;
    const ySlider = container.querySelector("input[aria-label=\"背景の縦パディング\"]") as HTMLInputElement;

    expect(xSlider.value).toBe("100");
    expect(ySlider.value).toBe("60");
  });
});

describe("InspectorPanel - Drop Shadows", () => {
  it("shows Drop Shadows section for text clips", () => {
    const { container } = renderTextInspector();
    expect(container.textContent).toContain("ドロップシャドウ");
  });

  it("adds a shadow when add button is clicked", async () => {
    const user = userEvent.setup();
    const onUpdateClip = vi.fn();
    const { container } = renderTextInspector(defaultTextOverlay, onUpdateClip);

    const buttons = container.querySelectorAll("button");
    const addBtn = Array.from(buttons).find(
      btn => btn.textContent?.includes("シャドウを追加"),
    );
    expect(addBtn).toBeTruthy();
    await user.click(addBtn!);

    expect(onUpdateClip).toHaveBeenCalledWith("clip-1", {
      textOverlay: expect.objectContaining({
        dropShadows: [{ color: "#000000", offsetX: 2, offsetY: 2, blur: 2 }],
      }),
    });
  });

  it("removes a shadow when delete button is clicked", async () => {
    const user = userEvent.setup();
    const onUpdateClip = vi.fn();
    const overlayWithShadows: TextOverlayStyle = {
      ...defaultTextOverlay,
      dropShadows: [{ color: "#000000", offsetX: 2, offsetY: 2, blur: 4 }],
    };
    const { container } = renderTextInspector(overlayWithShadows, onUpdateClip);

    const deleteBtn = container.querySelector("[aria-label='シャドウ 1 を削除']") as HTMLButtonElement;
    expect(deleteBtn).toBeTruthy();
    await user.click(deleteBtn);

    expect(onUpdateClip).toHaveBeenCalledWith("clip-1", {
      textOverlay: expect.objectContaining({
        dropShadows: [],
      }),
    });
  });
});
