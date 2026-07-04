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
      playbackRate={1}
      onTimeChange={vi.fn()}
      onPlayStateChange={vi.fn()}
      onZoomReset={vi.fn()}
      onToggleSafeGuides={vi.fn()}
      onToggleCinemaMode={vi.fn()}
      {...overrides}
    />,
  );
}

describe("PreviewPlayer playback", () => {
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
        playbackRate={1}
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

  it("playbackRate prop を Remotion Player に反映する", () => {
    renderPreviewPlayer({ playbackRate: 1.5 });
    expect(latestPlayerProps?.playbackRate).toBe(1.5);
  });

  it("fullscreenContainerRef がプレビュー領域のルート要素を参照する", () => {
    const containerRef: React.RefObject<HTMLDivElement | null> = { current: null };
    renderPreviewPlayer({ fullscreenContainerRef: containerRef });

    expect(containerRef.current).toBe(screen.getByRole("region", { name: "Video preview player" }));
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
