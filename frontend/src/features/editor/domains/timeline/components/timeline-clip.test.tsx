// @vitest-environment jsdom
import type { TimelineClip } from "../../../types";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeClip, makeMedia, makeTrack } from "@/__test-utils__/editor-factories";
import { TimelineClipItem } from "./timeline-clip";

vi.mock("../hooks/use-waveform-peaks", () => ({
  useWaveformPeaks: () => null,
}));

afterEach(() => {
  cleanup();
});

function renderClip({
  clipOverrides = {},
  isSelected = true,
  zoomLevel = 20,
  viewportScrollLeft,
}: {
  clipOverrides?: Partial<TimelineClip>
  isSelected?: boolean
  zoomLevel?: number
  viewportScrollLeft?: number
} = {}) {
  const clip = makeClip({ duration: 5, volume: 0.5, ...clipOverrides });
  const onClipUpdate = vi.fn<(clipId: string, changes: Partial<TimelineClip>) => void>();

  const view = render(
    <TimelineClipItem
      clip={clip}
      media={makeMedia({ type: "video", status: "ready", duration: 10 })}
      track={makeTrack()}
      zoomLevel={zoomLevel}
      isSelected={isSelected}
      tool="select"
      viewportScrollLeft={viewportScrollLeft}
      onMouseDown={vi.fn()}
      onClipUpdate={onClipUpdate}
    />,
  );

  return { clip, onClipUpdate, ...view };
}

describe("TimelineClipItem volume slider", () => {
  it("選択中の音声付きクリップだけ音量スライダーを表示する", () => {
    renderClip({ isSelected: true });
    expect(screen.getByRole("slider", { name: "クリップ音量" })).toBeTruthy();

    cleanup();

    renderClip({ isSelected: false });
    expect(screen.queryByRole("slider", { name: "クリップ音量" })).toBeNull();
  });

  it("クリップ幅が狭い場合は音量スライダーを表示しない", () => {
    renderClip({ zoomLevel: 10 });
    expect(screen.queryByRole("slider", { name: "クリップ音量" })).toBeNull();
  });

  it("props 経由の音量変更をスライダー表示値に反映する", () => {
    const { clip, onClipUpdate, rerender } = renderClip();
    const slider = screen.getByRole("slider", { name: "クリップ音量" });

    expect((slider as HTMLInputElement).value).toBe("0.5");

    rerender(
      <TimelineClipItem
        clip={{ ...clip, volume: 0.8 }}
        media={makeMedia({ type: "video", status: "ready", duration: 10 })}
        track={makeTrack()}
        zoomLevel={20}
        isSelected
        tool="select"
        onMouseDown={vi.fn()}
        onClipUpdate={onClipUpdate}
      />,
    );

    expect((screen.getByRole("slider", { name: "クリップ音量" }) as HTMLInputElement).value).toBe("0.8");
  });

  it("change だけでは commit せず pointerup で 1 回だけ onClipUpdate を呼ぶ", () => {
    const { onClipUpdate } = renderClip();
    const slider = screen.getByRole("slider", { name: "クリップ音量" });

    fireEvent.change(slider, { target: { value: "0.25" } });

    expect(onClipUpdate).not.toHaveBeenCalled();

    fireEvent.pointerUp(slider);

    expect(onClipUpdate).toHaveBeenCalledWith("clip-1", { volume: 0.25 });
    expect(onClipUpdate).toHaveBeenCalledTimes(1);
  });

  it("aria-label を slider 要素に付与する", () => {
    renderClip();

    expect(screen.getByRole("slider", { name: "クリップ音量" }).getAttribute("aria-label")).toBe("クリップ音量");
  });
});

describe("TimelineClipItem volume slider viewport clamp", () => {
  function getSliderContainer(): HTMLElement {
    return screen.getByRole("slider", { name: "クリップ音量" }).parentElement as HTMLElement;
  }

  it("スライダーはクリップ全幅ではなく固定幅で表示する", () => {
    // duration 5 × zoom 100 = 500px 幅のクリップ
    renderClip({ zoomLevel: 100 });
    const container = getSliderContainer();
    expect(container.style.width).toBe("160px");
    expect(container.style.left).toBe("8px");
  });

  it("可視域がクリップ途中まで進んでいる場合はスライダーを可視域左端へ寄せる", () => {
    // クリップは start 0 / 500px 幅。viewport 左端が 200px までスクロール済み
    renderClip({ zoomLevel: 100, viewportScrollLeft: 200 });
    const container = getSliderContainer();
    expect(container.style.left).toBe("208px");
  });

  it("クリップ右端を超えないようにクランプする", () => {
    // viewport 左端がクリップ末尾近くまで進んでいても右端 8px 内側で止まる
    renderClip({ zoomLevel: 100, viewportScrollLeft: 10_000 });
    const container = getSliderContainer();
    // 500 - 160 - 8 = 332px
    expect(container.style.left).toBe("332px");
  });

  it("クリップ幅が固定幅より狭い場合はクリップ内に収める", () => {
    // duration 5 × zoom 20 = 100px 幅 → スライダーは 100 - 16 = 84px
    renderClip({ zoomLevel: 20 });
    const container = getSliderContainer();
    expect(container.style.width).toBe("84px");
    expect(container.style.left).toBe("8px");
  });
});
