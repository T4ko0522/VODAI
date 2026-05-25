/**
 * F-A-02: トラック単位 ロック / ソロ / ミュート — main-composition solo フィルタ
 * SSoT: docs/plans/2026-05-25-m2-p0-implementation/2_plan.md §1 F-A-02
 * AC: 0_acceptance.md AC-3
 *
 * Solo フィルタ仕様 (2_plan.md §1 F-A-02 コントラクト):
 *   const hasSolo = sortedTracks.some(t => t.isSolo);
 *   const visibleTracks = hasSolo ? sortedTracks.filter(t => t.isSolo) : sortedTracks;
 */

import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeClip, makeMedia, makeTrack } from "@/__test-utils__/editor-factories";
import { MainComposition } from "../main-composition";

vi.mock("remotion", () => ({
  AbsoluteFill: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="absolute-fill">{children}</div>
  ),
  Audio: (props: Record<string, unknown>) => (
    <div data-testid="audio" {...props} />
  ),
  Img: (props: Record<string, unknown>) => (
    <div data-testid="img" {...props} />
  ),
  OffthreadVideo: (props: Record<string, unknown>) => (
    <div data-testid="offthread-video" {...props} />
  ),
  Sequence: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="sequence">{children}</div>
  ),
  Freeze: ({ frame, children }: { frame: number, children: React.ReactNode }) => (
    <div data-testid="freeze" data-frame={frame}>{children}</div>
  ),
  useCurrentFrame: () => 0,
  useVideoConfig: () => ({ fps: 30, durationInFrames: 300, width: 1920, height: 1080, id: "main" }),
  interpolate: (frame: number, input: number[], output: number[]) => {
    if (frame <= input[0]!)
      return output[0];
    if (frame >= input[input.length - 1]!)
      return output[output.length - 1];
    return output[0];
  },
}));

afterEach(() => {
  cleanup();
});

describe("MainComposition — Solo フィルタ", () => {
  const media = makeMedia({ id: "media-1" });
  const mediaMap = { "media-1": media };

  it("Solo がゼロの場合は全トラックのクリップが描画される", () => {
    const track1 = makeTrack({ id: "v1", order: 0, isSolo: false });
    const track2 = makeTrack({ id: "v2", order: 1, isSolo: false });
    const clip1 = makeClip({ id: "c1", trackId: "v1", mediaId: "media-1" });
    const clip2 = makeClip({ id: "c2", trackId: "v2", mediaId: "media-1" });

    const { getAllByTestId } = render(
      <MainComposition
        clips={[clip1, clip2]}
        tracks={[track1, track2]}
        mediaMap={mediaMap}
      />,
    );

    // 2 クリップ = 2 つの OffthreadVideo が描画される
    expect(getAllByTestId("offthread-video")).toHaveLength(2);
  });

  it("1 件以上 Solo の場合は Solo トラックのクリップのみ描画される", () => {
    const track1 = makeTrack({ id: "v1", order: 0, isSolo: true });
    const track2 = makeTrack({ id: "v2", order: 1, isSolo: false });
    const clip1 = makeClip({ id: "c1", trackId: "v1", mediaId: "media-1" });
    const clip2 = makeClip({ id: "c2", trackId: "v2", mediaId: "media-1" });

    const { getAllByTestId } = render(
      <MainComposition
        clips={[clip1, clip2]}
        tracks={[track1, track2]}
        mediaMap={mediaMap}
      />,
    );

    // Solo トラック v1 のクリップのみ → 1 件
    expect(getAllByTestId("offthread-video")).toHaveLength(1);
  });

  it("Solo が複数の場合は Solo トラックすべてのクリップが描画される (OR 結合)", () => {
    const track1 = makeTrack({ id: "v1", order: 0, isSolo: true });
    const track2 = makeTrack({ id: "v2", order: 1, isSolo: true });
    const track3 = makeTrack({ id: "v3", order: 2, isSolo: false });
    const clip1 = makeClip({ id: "c1", trackId: "v1", mediaId: "media-1" });
    const clip2 = makeClip({ id: "c2", trackId: "v2", mediaId: "media-1" });
    const clip3 = makeClip({ id: "c3", trackId: "v3", mediaId: "media-1" });

    const { getAllByTestId } = render(
      <MainComposition
        clips={[clip1, clip2, clip3]}
        tracks={[track1, track2, track3]}
        mediaMap={mediaMap}
      />,
    );

    // v1 + v2 (Solo) → 2 件。v3 は非 Solo → スキップ
    expect(getAllByTestId("offthread-video")).toHaveLength(2);
  });

  it("Solo を全 OFF にすると全クリップが再び描画される", () => {
    const track1 = makeTrack({ id: "v1", order: 0, isSolo: false });
    const track2 = makeTrack({ id: "v2", order: 1, isSolo: false });
    const clip1 = makeClip({ id: "c1", trackId: "v1", mediaId: "media-1" });
    const clip2 = makeClip({ id: "c2", trackId: "v2", mediaId: "media-1" });

    const { getAllByTestId } = render(
      <MainComposition
        clips={[clip1, clip2]}
        tracks={[track1, track2]}
        mediaMap={mediaMap}
      />,
    );

    expect(getAllByTestId("offthread-video")).toHaveLength(2);
  });
});
