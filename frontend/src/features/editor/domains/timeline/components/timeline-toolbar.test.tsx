// @vitest-environment jsdom
import type * as React from "react";
import type { SnapConfig } from "../hooks/use-timeline-snap";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TimelineToolbar } from "./timeline-toolbar";

afterEach(() => {
  cleanup();
});

const defaultSnapConfig: SnapConfig = {
  enabled: true,
  toGrid: true,
  toClips: true,
  toPlayhead: true,
  gridInterval: 0.5,
};

function renderToolbar(overrides: Partial<React.ComponentProps<typeof TimelineToolbar>> = {}) {
  return render(
    <TimelineToolbar
      activeTab="timeline"
      onTabChange={vi.fn()}
      errorCount={0}
      currentTime={0}
      duration={10}
      isPlaying={false}
      isLooping={false}
      zoomLevel={50}
      selectedClipCount={0}
      historyCount={1}
      futureCount={1}
      snapConfig={defaultSnapConfig}
      onToggleSnapEnabled={vi.fn()}
      onToggleSnapOption={vi.fn()}
      onGridIntervalChange={vi.fn()}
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
        errorCount={0}
        currentTime={0}
        duration={10}
        isPlaying
        isLooping={false}
        zoomLevel={50}
        selectedClipCount={0}
        snapConfig={defaultSnapConfig}
        onToggleSnapEnabled={vi.fn()}
        onToggleSnapOption={vi.fn()}
        onGridIntervalChange={vi.fn()}
        onPlayPause={vi.fn()}
        onSeek={vi.fn()}
        onToggleLoop={vi.fn()}
        onZoomChange={vi.fn()}
        onZoomToFit={vi.fn()}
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

describe("timelineToolbar snap controls", () => {
  it("スナップトグルの accessible name が状態を反映する", () => {
    const { rerender } = renderToolbar();
    expect(screen.getByRole("button", { name: "スナップを無効化" })).toBeTruthy();

    rerender(
      <TimelineToolbar
        activeTab="timeline"
        onTabChange={vi.fn()}
        errorCount={0}
        currentTime={0}
        duration={10}
        isPlaying={false}
        isLooping={false}
        zoomLevel={50}
        selectedClipCount={0}
        snapConfig={{ ...defaultSnapConfig, enabled: false }}
        onToggleSnapEnabled={vi.fn()}
        onToggleSnapOption={vi.fn()}
        onGridIntervalChange={vi.fn()}
        onPlayPause={vi.fn()}
        onSeek={vi.fn()}
        onToggleLoop={vi.fn()}
        onZoomChange={vi.fn()}
        onZoomToFit={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "スナップを有効化" })).toBeTruthy();
  });

  it("スナップトグルのクリックで onToggleSnapEnabled が呼ばれる", () => {
    const onToggleSnapEnabled = vi.fn();
    renderToolbar({ onToggleSnapEnabled });
    fireEvent.click(screen.getByRole("button", { name: "スナップを無効化" }));
    expect(onToggleSnapEnabled).toHaveBeenCalledTimes(1);
  });

  it("スナップ設定メニューからスナップ種類のトグルとグリッド間隔の変更ができる", async () => {
    const user = userEvent.setup();
    const onToggleSnapOption = vi.fn();
    const onGridIntervalChange = vi.fn();
    renderToolbar({ onToggleSnapOption, onGridIntervalChange });

    await user.click(screen.getByRole("button", { name: "スナップ設定" }));

    await user.click(await screen.findByRole("menuitemcheckbox", { name: "クリップ端" }));
    expect(onToggleSnapOption).toHaveBeenCalledWith("toClips");

    await user.click(screen.getByRole("menuitemradio", { name: "1 秒" }));
    expect(onGridIntervalChange).toHaveBeenCalledWith(1);
  });
});

describe("timelineToolbar error badge", () => {
  it("errorCount が 1 以上のときバッジに実数を表示する", () => {
    renderToolbar({ errorCount: 3 });
    expect(screen.getByText("3")).toBeTruthy();
  });

  it("errorCount が 0 のときバッジを表示しない", () => {
    renderToolbar({ errorCount: 0 });
    expect(screen.queryByText("0")).toBeNull();
  });
});
