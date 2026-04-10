import type { MediaItem, TextOverlayStyle, TimelineClip, Track } from "../../../types";
import { AbsoluteFill, Audio, Freeze, Img, interpolate, OffthreadVideo, Sequence, useCurrentFrame } from "remotion";
import { buildDropShadowFilter, buildStrokeLayerStyle } from "../utils/text-overlay-styles";

type ClipSequenceProps = {
  clip: TimelineClip
  track: Track
  mediaMap: Record<string, MediaItem>
  fps: number
};

/** アニメーション遷移に使うフレーム数 (0.5s @30fps) */
const ANIM_FRAMES = 15;

function useTextAnimation(animation: TextOverlayStyle["animation"], durationInFrames: number) {
  const frame = useCurrentFrame();
  if (animation === "none")
    return { opacity: 1, translateY: 0 };
  if (animation === "fade-in") {
    return { opacity: interpolate(frame, [0, ANIM_FRAMES], [0, 1], { extrapolateRight: "clamp" }), translateY: 0 };
  }
  if (animation === "fade-out") {
    const fadeStart = Math.max(0, durationInFrames - ANIM_FRAMES);
    return { opacity: interpolate(frame, [fadeStart, durationInFrames], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }), translateY: 0 };
  }
  if (animation === "slide-up") {
    const p = interpolate(frame, [0, ANIM_FRAMES], [0, 1], { extrapolateRight: "clamp" });
    return { opacity: p, translateY: (1 - p) * 30 };
  }
  if (animation === "slide-down") {
    const p = interpolate(frame, [0, ANIM_FRAMES], [0, 1], { extrapolateRight: "clamp" });
    return { opacity: p, translateY: (1 - p) * -30 };
  }
  return { opacity: 1, translateY: 0 };
}

function useTypewriterText(text: string, animation: TextOverlayStyle["animation"], durationInFrames: number): string {
  const frame = useCurrentFrame();
  if (animation !== "typewriter")
    return text;
  const typingFrames = Math.max(1, Math.round(durationInFrames * 0.6));
  const chars = interpolate(frame, [0, typingFrames], [0, text.length], { extrapolateRight: "clamp" });
  return text.slice(0, Math.round(chars));
}

function TextOverlayRenderer({ overlay, durationInFrames }: { overlay: TextOverlayStyle, durationInFrames: number }) {
  const rotation = overlay.rotation ?? 0;
  const { opacity, translateY } = useTextAnimation(overlay.animation, durationInFrames);
  const displayText = useTypewriterText(overlay.text, overlay.animation, durationInFrames);

  const offsetY = translateY !== 0 ? ` translateY(${translateY}px)` : "";
  const transform = `translate(-50%, -50%)${rotation ? ` rotate(${rotation}deg)` : ""}${offsetY}`;

  const strokes = overlay.strokes ?? [];
  const dropShadows = overlay.dropShadows ?? [];

  const hasDropShadows = dropShadows.length > 0;
  const filterValue = hasDropShadows ? buildDropShadowFilter(dropShadows) : "none";
  const textShadowValue = hasDropShadows ? "none" : (overlay.textShadow ?? "none");

  return (
    <div
      style={{
        position: "absolute",
        left: `${overlay.position.x}%`,
        top: `${overlay.position.y}%`,
        transform,
        opacity,
        filter: filterValue,
      }}
    >
      <div style={{ position: "relative" }}>
        {strokes.map((stroke, i) => (
          <span
            key={`stroke-${stroke.color}-${stroke.width}-${i}`}
            style={buildStrokeLayerStyle(overlay, stroke, i)}
          >
            {displayText}
          </span>
        ))}
        <span
          style={{
            position: "relative",
            fontSize: overlay.fontSize,
            fontFamily: overlay.fontFamily,
            fontWeight: overlay.fontWeight,
            color: overlay.color,
            backgroundColor: overlay.backgroundOpacity > 0
              ? `${overlay.backgroundColor}${Math.round(overlay.backgroundOpacity * 2.55).toString(16).padStart(2, "0")}`
              : "transparent",
            textAlign: overlay.textAlign,
            textShadow: textShadowValue,
            padding: "0.25em 0.5em",
            whiteSpace: "pre-wrap",
            zIndex: strokes.length,
          }}
        >
          {displayText}
        </span>
      </div>
    </div>
  );
}

export const ClipSequence: React.FC<ClipSequenceProps> = ({ clip, track: _track, mediaMap, fps }) => {
  const fromFrame = Math.round(clip.start * fps);
  const durationFrames = Math.max(1, Math.round(clip.duration * fps));
  const offsetFrame = Math.max(0, Math.round(clip.offset * fps));
  const media = mediaMap[clip.mediaId];
  const freezeFrame = clip.freezeAt != null ? Math.round(clip.freezeAt * fps) : null;

  const scaleValue = (clip.scale ?? 100) / 100;
  const mediaStyle: React.CSSProperties = {
    width: "100%",
    height: "100%",
    objectFit: "cover",
    ...(scaleValue !== 1 && { transform: `scale(${scaleValue})`, transformOrigin: "center center" }),
  };

  return (
    <Sequence from={fromFrame} durationInFrames={durationFrames} layout="none">
      {media?.type === "video" && !clip.textOverlay && (
        <AbsoluteFill style={{ overflow: "hidden" }}>
          {freezeFrame != null
            ? (
                <Freeze frame={freezeFrame}>
                  <OffthreadVideo
                    src={media.url}
                    startFrom={offsetFrame}
                    playbackRate={clip.speed}
                    volume={clip.volume ?? 1}
                    style={mediaStyle}
                  />
                </Freeze>
              )
            : (
                <OffthreadVideo
                  src={media.url}
                  startFrom={offsetFrame}
                  playbackRate={clip.speed}
                  volume={clip.volume ?? 1}
                  style={mediaStyle}
                />
              )}
        </AbsoluteFill>
      )}
      {media?.type === "image" && !clip.textOverlay && (
        <AbsoluteFill style={{ overflow: "hidden" }}>
          <Img
            src={media.url}
            style={mediaStyle}
          />
        </AbsoluteFill>
      )}
      {media?.type === "audio" && !clip.textOverlay && (
        <Audio src={media.url} startFrom={offsetFrame} volume={clip.volume ?? 1} />
      )}
      {clip.textOverlay && (
        <AbsoluteFill data-vodai-text-overlay>
          <TextOverlayRenderer overlay={clip.textOverlay} durationInFrames={durationFrames} />
        </AbsoluteFill>
      )}
    </Sequence>
  );
};
