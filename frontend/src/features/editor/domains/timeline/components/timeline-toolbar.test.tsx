// @vitest-environment jsdom
import type * as React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TimelineToolbar } from "./timeline-toolbar";

afterEach(() => {
  cleanup();
});

function renderToolbar(overrides: Partial<React.ComponentProps<typeof TimelineToolbar>> = {}) {
  return render(
    <TimelineToolbar
      activeTab="timeline"
      onTabChange={vi.fn()}
      hasErrors={false}
      currentTime={0}
      duration={10}
      isPlaying={false}
      isLooping={false}
      zoomLevel={50}
      selectedClipCount={0}
      historyCount={1}
      futureCount={1}
      onUndo={vi.fn()}
      onRedo={vi.fn()}
      onPlayPause={vi.fn()}
      onSeek={vi.fn()}
      onToggleLoop={vi.fn()}
      onZoomChange={vi.fn()}
      onZoomToFit={vi.fn()}
      {...overrides}
    />,
  );
}

describe("timelineToolbar accessibility", () => {
  it("exposes accessible names for undo/redo controls", () => {
    renderToolbar();
    expect(screen.getByRole("button", { name: "元に戻す (Ctrl+Z)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "やり直す (Ctrl+Shift+Z)" })).toBeTruthy();
  });

  it("exposes an accessible name for the play/pause control that reflects state", () => {
    const { rerender } = renderToolbar({ isPlaying: false });
    expect(screen.getByRole("button", { name: "再生" })).toBeTruthy();

    rerender(
      <TimelineToolbar
        activeTab="timeline"
        onTabChange={vi.fn()}
        hasErrors={false}
        currentTime={0}
        duration={10}
        isPlaying
        isLooping={false}
        zoomLevel={50}
        selectedClipCount={0}
        onPlayPause={vi.fn()}
        onSeek={vi.fn()}
        onToggleLoop={vi.fn()}
        onZoomChange={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "一時停止" })).toBeTruthy();
  });

  it("exposes accessible names for transport and zoom controls", () => {
    renderToolbar();
    expect(screen.getByRole("button", { name: "先頭に移動 (Home)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "末尾に移動 (End)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "前のフレーム (,)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "次のフレーム (.)" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "ズームアウト" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "ズームイン" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "タイムラインをフィット表示 (Shift+Z)" })).toBeTruthy();
  });

  it("exposes an accessible name for loop toggle that reflects state", () => {
    renderToolbar({ isLooping: false });
    expect(screen.getByRole("button", { name: "ループ再生を有効化" })).toBeTruthy();
  });
});
