import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeClip, makeMedia, makeTextOverlay, makeTrack } from "@/__test-utils__/editor-factories";
import { ClipSequence } from "../clip-sequence";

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
  interpolate: (frame: number, input: number[], output: number[]) => {
    if (frame <= input[0]!)
      return output[0];
    if (frame >= input[input.length - 1]!)
      return output[output.length - 1];
    return output[0];
  },
}));

const DEFAULT_FPS = 30;

afterEach(() => {
  cleanup();
});

describe("ClipSequence", () => {
  describe("OffthreadVideo", () => {
    it("speed が playbackRate に渡される", () => {
      const clip = makeClip({ speed: 2 });
      const media = makeMedia();
      const { getByTestId } = render(
        <ClipSequence
          clip={clip}
          track={makeTrack()}
          mediaMap={{ [media.id]: media }}
          fps={DEFAULT_FPS}
        />,
      );
      const video = getByTestId("offthread-video");
      expect(video.getAttribute("playbackRate")).toBe("2");
    });

    it("speed のデフォルト値 1 が playbackRate に渡される", () => {
      const clip = makeClip({ speed: 1 });
      const media = makeMedia();
      const { getByTestId } = render(
        <ClipSequence
          clip={clip}
          track={makeTrack()}
          mediaMap={{ [media.id]: media }}
          fps={DEFAULT_FPS}
        />,
      );
      const video = getByTestId("offthread-video");
      expect(video.getAttribute("playbackRate")).toBe("1");
    });

    it("volume が OffthreadVideo に渡される", () => {
      const clip = makeClip({ volume: 0.5 });
      const media = makeMedia();
      const { getByTestId } = render(
        <ClipSequence
          clip={clip}
          track={makeTrack()}
          mediaMap={{ [media.id]: media }}
          fps={DEFAULT_FPS}
        />,
      );
      const video = getByTestId("offthread-video");
      expect(video.getAttribute("volume")).toBe("0.5");
    });

    it("volume 未指定時はデフォルト値 1 が渡される", () => {
      const clip = makeClip({ volume: undefined });
      const media = makeMedia();
      const { getByTestId } = render(
        <ClipSequence
          clip={clip}
          track={makeTrack()}
          mediaMap={{ [media.id]: media }}
          fps={DEFAULT_FPS}
        />,
      );
      const video = getByTestId("offthread-video");
      expect(video.getAttribute("volume")).toBe("1");
    });

    it("トラックがミュートされている場合は OffthreadVideo の volume が 0 になる", () => {
      const clip = makeClip({ volume: 0.8 });
      const media = makeMedia();
      const { getByTestId } = render(
        <ClipSequence
          clip={clip}
          track={makeTrack({ isMuted: true })}
          mediaMap={{ [media.id]: media }}
          fps={DEFAULT_FPS}
        />,
      );

      expect(getByTestId("offthread-video").getAttribute("volume")).toBe("0");
    });
  });

  describe("Audio", () => {
    it("volume が Audio に渡される", () => {
      const clip = makeClip({ volume: 0.3 });
      const media = makeMedia({ type: "audio", url: "https://example.com/audio.mp3" });
      const { getByTestId } = render(
        <ClipSequence
          clip={clip}
          track={makeTrack()}
          mediaMap={{ [media.id]: media }}
          fps={DEFAULT_FPS}
        />,
      );
      const audio = getByTestId("audio");
      expect(audio.getAttribute("volume")).toBe("0.3");
    });

    it("volume 未指定時はデフォルト値 1 が Audio に渡される", () => {
      const clip = makeClip({ volume: undefined });
      const media = makeMedia({ type: "audio", url: "https://example.com/audio.mp3" });
      const { getByTestId } = render(
        <ClipSequence
          clip={clip}
          track={makeTrack()}
          mediaMap={{ [media.id]: media }}
          fps={DEFAULT_FPS}
        />,
      );
      const audio = getByTestId("audio");
      expect(audio.getAttribute("volume")).toBe("1");
    });

    it("トラックがミュートされている場合は Audio の volume が 0 になる", () => {
      const clip = makeClip({ volume: 0.6 });
      const media = makeMedia({ type: "audio", url: "https://example.com/audio.mp3" });
      const { getByTestId } = render(
        <ClipSequence
          clip={clip}
          track={makeTrack({ isMuted: true })}
          mediaMap={{ [media.id]: media }}
          fps={DEFAULT_FPS}
        />,
      );

      expect(getByTestId("audio").getAttribute("volume")).toBe("0");
    });
  });

  describe("Freeze", () => {
    it("freezeAt 未指定時は Freeze ラッパーなしで描画される", () => {
      const clip = makeClip();
      const media = makeMedia();
      const { container } = render(
        <ClipSequence clip={clip} track={makeTrack()} mediaMap={{ [media.id]: media }} fps={DEFAULT_FPS} />,
      );
      expect(container.querySelector("[data-testid='offthread-video']")).toBeTruthy();
      expect(container.querySelector("[data-testid='freeze']")).toBeNull();
    });

    it("freezeAt 指定時は Freeze でラップされる", () => {
      const clip = makeClip({ freezeAt: 2.5 });
      const media = makeMedia();
      const { container } = render(
        <ClipSequence clip={clip} track={makeTrack()} mediaMap={{ [media.id]: media }} fps={DEFAULT_FPS} />,
      );
      const freeze = container.querySelector("[data-testid='freeze']");
      expect(freeze).toBeTruthy();
      expect(freeze?.getAttribute("data-frame")).toBe("75"); // 2.5 * 30
      expect(freeze?.querySelector("[data-testid='offthread-video']")).toBeTruthy();
    });

    it("freezeAt が 0 でも Freeze でラップされる", () => {
      const clip = makeClip({ freezeAt: 0 });
      const media = makeMedia();
      const { container } = render(
        <ClipSequence clip={clip} track={makeTrack()} mediaMap={{ [media.id]: media }} fps={DEFAULT_FPS} />,
      );
      const freeze = container.querySelector("[data-testid='freeze']");
      expect(freeze).toBeTruthy();
      expect(freeze?.getAttribute("data-frame")).toBe("0");
    });
  });

  describe("TextOverlayRenderer", () => {
    it("strokes がある場合、ストロークレイヤーが描画される", () => {
      const overlay = makeTextOverlay({
        strokes: [
          { color: "#000000", width: 4 },
          { color: "#ff0000", width: 2 },
        ],
      });
      const clip = makeClip({
        mediaId: "",
        textOverlay: overlay,
      });
      const { container } = render(
        <ClipSequence
          clip={clip}
          track={makeTrack()}
          mediaMap={{}}
          fps={DEFAULT_FPS}
        />,
      );
      // ストローク span + テキスト本体 span = 3
      const spans = container.querySelectorAll("span");
      expect(spans.length).toBe(3);
    });

    it("dropShadows がある場合、filter に drop-shadow が設定される", () => {
      const overlay = makeTextOverlay({
        dropShadows: [
          { color: "#000000", offsetX: 2, offsetY: 2, blur: 4 },
        ],
      });
      const clip = makeClip({
        mediaId: "",
        textOverlay: overlay,
      });
      const { container } = render(
        <ClipSequence
          clip={clip}
          track={makeTrack()}
          mediaMap={{}}
          fps={DEFAULT_FPS}
        />,
      );
      const outerDiv = container.querySelector("[style*='filter']") as HTMLElement;
      expect(outerDiv).toBeTruthy();
      expect(outerDiv.style.filter).toContain("drop-shadow");
    });

    it("strokes も dropShadows も未定義の場合、テキスト本体のみ描画される", () => {
      const overlay = makeTextOverlay();
      const clip = makeClip({
        mediaId: "",
        textOverlay: overlay,
      });
      const { container } = render(
        <ClipSequence
          clip={clip}
          track={makeTrack()}
          mediaMap={{}}
          fps={DEFAULT_FPS}
        />,
      );
      // テキスト本体 span のみ
      const spans = container.querySelectorAll("span");
      expect(spans.length).toBe(1);
      expect(spans[0]!.textContent).toBe("テスト");
    });
  });
});
