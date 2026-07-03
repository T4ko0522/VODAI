import { describe, expect, it } from "vitest";
import { makeClip, makeMedia, makeTrack } from "@/__test-utils__/editor-factories";
import {
  getDefaultTextTrackId,
  getDefaultTrackIdForMediaItem,
  getVisibleTrackCount,
  getVisibleTracks,
} from "../timeline-tracks";

const tracks = Array.from({ length: 50 }, (_, index) =>
  makeTrack({ id: `v${index + 1}`, name: `Track ${index + 1}`, order: index }));

describe("getVisibleTrackCount", () => {
  it("クリップなしの場合は最低2行と末尾空行を表示する", () => {
    expect(getVisibleTrackCount([], tracks)).toBe(3);
  });

  it("飛び飛びのトラックにクリップがある場合は最後の使用行までと末尾空行を表示する", () => {
    const clips = [
      makeClip({ id: "c1", trackId: "v1" }),
      makeClip({ id: "c2", trackId: "v4" }),
    ];

    expect(getVisibleTrackCount(clips, tracks)).toBe(5);
    expect(getVisibleTracks(clips, tracks).map(track => track.id)).toEqual(["v1", "v2", "v3", "v4", "v5"]);
  });

  it("最終行が使用されている場合は上限を超えない", () => {
    const clips = [makeClip({ id: "c1", trackId: "v50" })];

    expect(getVisibleTrackCount(clips, tracks)).toBe(50);
  });
});

describe("default track placement", () => {
  it("テキストは先頭トラックを既定にする", () => {
    expect(getDefaultTextTrackId(tracks)).toBe("v1");
  });

  it("先頭トラックがロックされている場合、テキストは最初の未ロックトラックに置く", () => {
    expect(getDefaultTextTrackId([
      makeTrack({ id: "v1", order: 0, isLocked: true }),
      makeTrack({ id: "v2", order: 1 }),
    ])).toBe("v2");
  });

  it("メディアは種別にかかわらず2行目を既定にする", () => {
    expect(getDefaultTrackIdForMediaItem(makeMedia({ type: "video" }), tracks)).toBe("v2");
    expect(getDefaultTrackIdForMediaItem(makeMedia({ type: "image" }), tracks)).toBe("v2");
    expect(getDefaultTrackIdForMediaItem(makeMedia({ type: "audio" }), tracks)).toBe("v2");
  });
});
