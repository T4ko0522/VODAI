// @vitest-environment jsdom
import type { PlayerRef } from "@remotion/player";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { useImperativeHandle } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PreviewPlayer } from "./preview-player";

const playerApi = {
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
  isPlaying: vi.fn(() => false),
  play: vi.fn(),
  pause: vi.fn(),
  getCurrentFrame: vi.fn(() => 0),
  seekTo: vi.fn(),
  setVolume: vi.fn(),
  mute: vi.fn(),
  unmute: vi.fn(),
};
let latestPlayerProps: Record<string, unknown> | null = null;

vi.mock("@remotion/player", () => ({
  Player: React.forwardRef<PlayerRef>((props, ref) => {
    latestPlayerProps = props;
    useImperativeHandle(ref, () => playerApi as unknown as PlayerRef);
    return <div data-testid="remotion-player" />;
  }),
}));

vi.mock("../compositions/main-composition", () => ({
  MainComposition: () => null,
}));

vi.mock("./preview-overlay", () => ({
  PreviewOverlay: () => null,
}));

beforeEach(() => {
  localStorage.clear();
  latestPlayerProps = null;
  Object.values(playerApi).forEach(mock => mock.mockClear());
});

afterEach(() => {
  cleanup();
});

function renderPreviewPlayer(overrides: Partial<React.ComponentProps<typeof PreviewPlayer>> = {}) {
  return render(
    <PreviewPlayer
      isPlaying={false}
      currentTime={0}
      timelineClips={[]}
      tracks={[]}
      mediaMap={{}}
      playerZoom={1}
      isSafeGuidesVisible={false}
      compositionWidth={1920}
      compositionHeight={1080}
      fps={30}
      durationInFrames={30}
      onTimeChange={vi.fn()}
      onPlayStateChange={vi.fn()}
      onZoomReset={vi.fn()}
      onToggleSafeGuides={vi.fn()}
      onToggleCinemaMode={vi.fn()}
      {...overrides}
    />,
  );
}

describe("PreviewPlayer transport controls", () => {
  it("プレビュー内に再生コントロールと現在時刻 / 全体尺を表示する", () => {
    renderPreviewPlayer({ currentTime: 1.5, fps: 30, durationInFrames: 90 });

    expect(screen.getByRole("button", { name: "再生" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "先頭に移動" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "前のフレーム" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "次のフレーム" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "末尾に移動" })).toBeTruthy();
    expect(screen.getByText("00:01:15")).toBeTruthy();
    expect(screen.getByText("00:03:00")).toBeTruthy();
  });

  it("浮動小数点誤差が出るフレーム位置でもタイムコードを正しく丸める", () => {
    // frame32@fps30 = 32/30 秒 → IEEE754 誤差により floor 実装だと 1 フレーム手前 (00:01:01) にずれる
    renderPreviewPlayer({ currentTime: 32 / 30, fps: 30, durationInFrames: 90 });
    expect(screen.getByText("00:01:02")).toBeTruthy();

    cleanup();
    // frame88@fps30 = 88/30 秒 → 同様に 00:02:27 にずれる
    renderPreviewPlayer({ currentTime: 88 / 30, fps: 30, durationInFrames: 90 });
    expect(screen.getByText("00:02:28")).toBeTruthy();
  });

  it("再生 / 一時停止ボタンで既存の再生状態コールバックを呼ぶ", () => {
    const onPlayStateChange = vi.fn();
    const { rerender } = renderPreviewPlayer({ isPlaying: false, onPlayStateChange });

    fireEvent.click(screen.getByRole("button", { name: "再生" }));
    expect(onPlayStateChange).toHaveBeenCalledWith(true);

    rerender(
      <PreviewPlayer
        isPlaying
        currentTime={0}
        timelineClips={[]}
        tracks={[]}
        mediaMap={{}}
        playerZoom={1}
        isSafeGuidesVisible={false}
        compositionWidth={1920}
        compositionHeight={1080}
        fps={30}
        durationInFrames={30}
        onTimeChange={vi.fn()}
        onPlayStateChange={onPlayStateChange}
        onZoomReset={vi.fn()}
        onToggleSafeGuides={vi.fn()}
        onToggleCinemaMode={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "一時停止" }));
    expect(onPlayStateChange).toHaveBeenCalledWith(false);
  });

  it("フレーム移動と先頭 / 末尾移動で Player と外部 currentTime を同期する", () => {
    const onTimeChange = vi.fn();
    playerApi.getCurrentFrame.mockReturnValue(15);
    renderPreviewPlayer({ currentTime: 0.5, fps: 30, durationInFrames: 90, onTimeChange });

    fireEvent.click(screen.getByRole("button", { name: "前のフレーム" }));
    expect(playerApi.seekTo).toHaveBeenLastCalledWith(14);
    expect(onTimeChange).toHaveBeenLastCalledWith(14 / 30);

    fireEvent.click(screen.getByRole("button", { name: "次のフレーム" }));
    expect(playerApi.seekTo).toHaveBeenLastCalledWith(16);
    expect(onTimeChange).toHaveBeenLastCalledWith(16 / 30);

    fireEvent.click(screen.getByRole("button", { name: "先頭に移動" }));
    expect(playerApi.seekTo).toHaveBeenLastCalledWith(0);
    expect(onTimeChange).toHaveBeenLastCalledWith(0);

    fireEvent.click(screen.getByRole("button", { name: "末尾に移動" }));
    expect(playerApi.seekTo).toHaveBeenLastCalledWith(89);
    expect(onTimeChange).toHaveBeenLastCalledWith(89 / 30);
  });

  it("既存の isPlaying / currentTime props 同期を維持する", () => {
    const { rerender } = renderPreviewPlayer({ isPlaying: false, currentTime: 0 });

    playerApi.isPlaying.mockReturnValue(false);
    rerender(
      <PreviewPlayer
        isPlaying
        currentTime={1}
        timelineClips={[]}
        tracks={[]}
        mediaMap={{}}
        playerZoom={1}
        isSafeGuidesVisible={false}
        compositionWidth={1920}
        compositionHeight={1080}
        fps={30}
        durationInFrames={60}
        onTimeChange={vi.fn()}
        onPlayStateChange={vi.fn()}
        onZoomReset={vi.fn()}
        onToggleSafeGuides={vi.fn()}
        onToggleCinemaMode={vi.fn()}
      />,
    );

    expect(playerApi.play).toHaveBeenCalled();
    expect(playerApi.seekTo).toHaveBeenCalledWith(30);
  });

  it("再生速度メニューで選択した速度を Player の playbackRate に反映する", () => {
    renderPreviewPlayer();

    expect(latestPlayerProps?.playbackRate).toBe(1);

    fireEvent.pointerDown(screen.getByRole("button", { name: "再生速度 1x" }));
    fireEvent.click(screen.getByRole("menuitemradio", { name: "1.5x" }));

    expect(latestPlayerProps?.playbackRate).toBe(1.5);
    expect(screen.getByRole("button", { name: "再生速度 1.5x" })).toBeTruthy();
  });

  it("フルスクリーンボタンでプレビュー領域の requestFullscreen を呼ぶ", () => {
    const requestFullscreen = vi.fn().mockResolvedValue(undefined);
    renderPreviewPlayer();
    const previewRegion = screen.getByRole("region", { name: "Video preview player" });
    Object.defineProperty(previewRegion, "requestFullscreen", {
      configurable: true,
      value: requestFullscreen,
    });

    fireEvent.click(screen.getByRole("button", { name: "フルスクリーンにする" }));

    expect(requestFullscreen).toHaveBeenCalledOnce();
  });

  it("requestFullscreen が reject してもエラーを送出せず UI が壊れない", async () => {
    const requestFullscreen = vi.fn().mockRejectedValue(new DOMException("denied"));
    renderPreviewPlayer();
    const previewRegion = screen.getByRole("region", { name: "Video preview player" });
    Object.defineProperty(previewRegion, "requestFullscreen", {
      configurable: true,
      value: requestFullscreen,
    });

    expect(() => {
      fireEvent.click(screen.getByRole("button", { name: "フルスクリーンにする" }));
    }).not.toThrow();

    expect(requestFullscreen).toHaveBeenCalledOnce();
    await Promise.resolve();
    expect(screen.getByRole("button", { name: "フルスクリーンにする" })).toBeTruthy();
  });

  it("exitFullscreen が reject してもエラーを送出せず UI が壊れない", async () => {
    const exitFullscreen = vi.fn().mockRejectedValue(new DOMException("denied"));
    renderPreviewPlayer();
    const previewRegion = screen.getByRole("region", { name: "Video preview player" });
    Object.defineProperty(document, "fullscreenElement", {
      configurable: true,
      value: previewRegion,
    });
    Object.defineProperty(document, "exitFullscreen", {
      configurable: true,
      value: exitFullscreen,
    });

    expect(() => {
      fireEvent.click(screen.getByRole("button", { name: "フルスクリーンにする" }));
    }).not.toThrow();

    expect(exitFullscreen).toHaveBeenCalledOnce();
    await Promise.resolve();
    expect(screen.getByRole("button", { name: "フルスクリーンにする" })).toBeTruthy();

    Reflect.deleteProperty(document, "exitFullscreen");
    Object.defineProperty(document, "fullscreenElement", {
      configurable: true,
      value: null,
    });
  });

  it("fullscreenchange でフルスクリーントグルの表示を切り替える", () => {
    renderPreviewPlayer();
    const previewRegion = screen.getByRole("region", { name: "Video preview player" });
    Object.defineProperty(document, "fullscreenElement", {
      configurable: true,
      value: previewRegion,
    });

    fireEvent(document, new Event("fullscreenchange"));

    expect(screen.getByRole("button", { name: "フルスクリーンを終了" })).toBeTruthy();
  });
});

describe("PreviewPlayer master volume", () => {
  it("マウント時に保存済みモニタリング音量を Player に適用する", () => {
    localStorage.setItem("vodai:editor:master-volume", JSON.stringify({ volume: 0.4, muted: false }));

    renderPreviewPlayer();

    expect(playerApi.setVolume).toHaveBeenCalledWith(0.4);
    expect(playerApi.unmute).toHaveBeenCalled();
  });

  it("マウント時に保存済みミュート状態を Player に適用する", () => {
    localStorage.setItem("vodai:editor:master-volume", JSON.stringify({ volume: 0.4, muted: true }));

    renderPreviewPlayer();

    expect(playerApi.setVolume).toHaveBeenCalledWith(0.4);
    expect(playerApi.mute).toHaveBeenCalled();
    expect(playerApi.unmute).not.toHaveBeenCalled();
  });

  it("初期マウントだけでは master volume を localStorage に書き込まない", () => {
    renderPreviewPlayer();

    expect(localStorage.getItem("vodai:editor:master-volume")).toBeNull();
  });

  it("スライダー変更で setVolume を呼ぶ", () => {
    renderPreviewPlayer();

    fireEvent.change(screen.getByLabelText("Preview monitoring volume"), { target: { value: "25" } });

    expect(playerApi.setVolume).toHaveBeenLastCalledWith(0.25);
    expect(localStorage.getItem("vodai:editor:master-volume")).toContain("\"volume\":0.25");
  });

  it("アイコンボタンでミュートを切り替える", () => {
    renderPreviewPlayer();

    fireEvent.click(screen.getByLabelText("Mute preview audio"));

    expect(playerApi.mute).toHaveBeenCalled();
  });

  it("masterVolume が 0 のときミュート解除の aria-label を表示する", () => {
    localStorage.setItem("vodai:editor:master-volume", JSON.stringify({ volume: 0, muted: false }));

    renderPreviewPlayer();

    expect(screen.getByLabelText("Unmute preview audio")).toBeTruthy();
  });
});
