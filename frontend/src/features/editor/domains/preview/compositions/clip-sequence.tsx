import type { MediaItem, TextOverlayStyle, TimelineClip, Track } from "../../../types";
import { AbsoluteFill, Audio, Freeze, Img, interpolate, OffthreadVideo, Sequence, useCurrentFrame } from "remotion";
import { effectsToFilterString } from "../utils/clip-effects-css";
import { clampFadeFrames, computeFadeOpacity } from "../utils/clip-fade";
import { buildDropShadowFilter, buildStrokeLayerStyle } from "../utils/text-overlay-styles";

type ClipSequenceProps = {
  clip: TimelineClip
  track: Track
  mediaMap: Record<string, MediaItem>
  fps: number
};

function useTextAnimation(animation: TextOverlayStyle["animation"], durationInFrames: number, fps: number) {
  const frame = useCurrentFrame();
  const enterFrames = Math.round(animation.enterDuration * fps);
  const exitFrames = Math.round(animation.exitDuration * fps);

  // Enter
  let enterOpacity = 1;
  let enterTranslateY = 0;
  if (animation.enter === "fade-in") {
    enterOpacity = interpolate(frame, [0, enterFrames], [0, 1], { extrapolateRight: "clamp" });
  }
  else if (animation.enter === "slide-up") {
    const p = interpolate(frame, [0, enterFrames], [0, 1], { extrapolateRight: "clamp" });
    enterOpacity = p;
    enterTranslateY = (1 - p) * 30;
  }
  else if (animation.enter === "slide-down") {
    const p = interpolate(frame, [0, enterFrames], [0, 1], { extrapolateRight: "clamp" });
    enterOpacity = p;
    enterTranslateY = (1 - p) * -30;
  }

  // Exit
  let exitOpacity = 1;
  let exitTranslateY = 0;
  if (animation.exit !== "none") {
    const exitStart = Math.max(0, durationInFrames - exitFrames);
    if (animation.exit === "fade-out") {
      exitOpacity = interpolate(frame, [exitStart, durationInFrames], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
    }
    else if (animation.exit === "slide-up") {
      const p = interpolate(frame, [exitStart, durationInFrames], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
      exitOpacity = p;
      exitTranslateY = (1 - p) * -30;
    }
    else if (animation.exit === "slide-down") {
      const p = interpolate(frame, [exitStart, durationInFrames], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
      exitOpacity = p;
      exitTranslateY = (1 - p) * 30;
    }
  }

  return {
    opacity: Math.min(enterOpacity, exitOpacity),
    translateY: enterTranslateY + exitTranslateY,
  };
}

function useTypewriterText(text: string, animation: TextOverlayStyle["animation"], durationInFrames: number, fps: number): string {
  const frame = useCurrentFrame();
  if (animation.enter !== "typewriter")
    return text;
  const typingFrames = Math.max(1, Math.min(Math.round(animation.enterDuration * fps), Math.round(durationInFrames * 0.6)));
  const chars = interpolate(frame, [0, typingFrames], [0, text.length], { extrapolateRight: "clamp" });
  return text.slice(0, Math.round(chars));
}

function TextOverlayRenderer({ overlay, durationInFrames, fps }: { overlay: TextOverlayStyle, durationInFrames: number, fps: number }) {
  const rotation = overlay.rotation ?? 0;
  const { opacity, translateY } = useTextAnimation(overlay.animation, durationInFrames, fps);
  const displayText = useTypewriterText(overlay.text, overlay.animation, durationInFrames, fps);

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
            // eslint-disable-next-line react/no-array-index-key -- ストロークは同一 color/width が重複可能で、i が zIndex と直結する純粋表示レイヤー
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

type VideoClipBodyProps = {
  clip: TimelineClip
  media: MediaItem
  offsetFrame: number
  freezeFrame: number | null
  durationFrames: number
  fps: number
  mediaStyle: React.CSSProperties
  volume: number
};

function VideoClipBody({ clip, media, offsetFrame, freezeFrame, durationFrames, fps, mediaStyle, volume }: VideoClipBodyProps) {
  const frame = useCurrentFrame();
  const fadeInFrames = Math.round((clip.fadeIn ?? 0) * fps);
  const fadeOutFrames = Math.round((clip.fadeOut ?? 0) * fps);
  const { fadeIn: clampedIn, fadeOut: clampedOut } = clampFadeFrames(fadeInFrames, fadeOutFrames, durationFrames);
  const opacity = computeFadeOpacity(frame, durationFrames, clampedIn, clampedOut);

  const hasFade = clampedIn > 0 || clampedOut > 0;

  if (media.type === "video") {
    const el = freezeFrame != null
      ? (
          <Freeze frame={freezeFrame}>
            <OffthreadVideo
              src={media.url}
              startFrom={offsetFrame}
              playbackRate={clip.speed}
              volume={volume}
              style={mediaStyle}
            />
          </Freeze>
        )
      : (
          <OffthreadVideo
            src={media.url}
            startFrom={offsetFrame}
            playbackRate={clip.speed}
            volume={volume}
            style={mediaStyle}
          />
        );
    return (
      <AbsoluteFill style={{ overflow: "hidden", ...(hasFade && { opacity }) }}>
        {el}
      </AbsoluteFill>
    );
  }

  if (media.type === "image") {
    return (
      <AbsoluteFill style={{ overflow: "hidden", ...(hasFade && { opacity }) }}>
        <Img src={media.url} style={mediaStyle} />
      </AbsoluteFill>
    );
  }

  // audio
  return <Audio src={media.url} startFrom={offsetFrame} volume={volume} />;
}

export const ClipSequence: React.FC<ClipSequenceProps> = ({ clip, track, mediaMap, fps }) => {
  const fromFrame = Math.round(clip.start * fps);
  const durationFrames = Math.max(1, Math.round(clip.duration * fps));
  const offsetFrame = Math.max(0, Math.round(clip.offset * fps));
  const media = mediaMap[clip.mediaId];
  const freezeFrame = clip.freezeAt != null ? Math.round(clip.freezeAt * fps) : null;

  const scaleValue = (clip.scale ?? 100) / 100;
  const filterString = effectsToFilterString(clip.effects);
  const mediaStyle: React.CSSProperties = {
    width: "100%",
    height: "100%",
    objectFit: "cover",
    ...(scaleValue !== 1 && { transform: `scale(${scaleValue})`, transformOrigin: "center center" }),
    ...(filterString !== undefined && { filter: filterString }),
  };

  const volume = track.isMuted ? 0 : (clip.volume ?? 1);

  return (
    <Sequence from={fromFrame} durationInFrames={durationFrames} layout="none">
      {media && !clip.textOverlay && (
        <VideoClipBody
          clip={clip}
          media={media}
          offsetFrame={offsetFrame}
          freezeFrame={freezeFrame}
          durationFrames={durationFrames}
          fps={fps}
          mediaStyle={mediaStyle}
          volume={volume}
        />
      )}
      {clip.textOverlay && (
        <AbsoluteFill data-vodai-text-overlay>
          <TextOverlayRenderer overlay={clip.textOverlay} durationInFrames={durationFrames} fps={fps} />
        </AbsoluteFill>
      )}
    </Sequence>
  );
};
