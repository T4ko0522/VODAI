import type { MediaItem, TextOverlayStyle, TimelineClip, Track } from "../../../types";
import { AbsoluteFill, Audio, Freeze, Img, OffthreadVideo, Sequence } from "remotion";

type ClipSequenceProps = {
  clip: TimelineClip
  track: Track
  mediaMap: Record<string, MediaItem>
  fps: number
};

function TextOverlayRenderer({ overlay }: { overlay: TextOverlayStyle }) {
  const rotation = overlay.rotation ?? 0;
  const transform = `translate(-50%, -50%)${rotation ? ` rotate(${rotation}deg)` : ""}`;
  return (
    <div
      style={{
        position: "absolute",
        left: `${overlay.position.x}%`,
        top: `${overlay.position.y}%`,
        transform,
        fontSize: overlay.fontSize,
        fontFamily: overlay.fontFamily,
        fontWeight: overlay.fontWeight,
        color: overlay.color,
        backgroundColor: overlay.backgroundOpacity > 0
          ? `${overlay.backgroundColor}${Math.round(overlay.backgroundOpacity * 2.55).toString(16).padStart(2, "0")}`
          : "transparent",
        textAlign: overlay.textAlign,
        textShadow: overlay.textShadow ?? "none",
        padding: "0.25em 0.5em",
        whiteSpace: "pre-wrap",
      }}
    >
      {overlay.text}
    </div>
  );
}

export const ClipSequence: React.FC<ClipSequenceProps> = ({ clip, track: _track, mediaMap, fps }) => {
  const fromFrame = Math.round(clip.start * fps);
  const durationFrames = Math.max(1, Math.round(clip.duration * fps));
  const offsetFrame = Math.max(0, Math.round(clip.offset * fps));
  const media = mediaMap[clip.mediaId];
  const freezeFrame = clip.freezeAt != null ? Math.round(clip.freezeAt * fps) : null;

  return (
    <Sequence from={fromFrame} durationInFrames={durationFrames} layout="none">
      {media?.type === "video" && !clip.textOverlay && (
        <AbsoluteFill>
          {freezeFrame != null
            ? (
                <Freeze frame={freezeFrame}>
                  <OffthreadVideo
                    src={media.url}
                    startFrom={offsetFrame}
                    playbackRate={clip.speed}
                    volume={clip.volume ?? 1}
                    style={{ width: "100%", height: "100%", objectFit: "cover" }}
                  />
                </Freeze>
              )
            : (
                <OffthreadVideo
                  src={media.url}
                  startFrom={offsetFrame}
                  playbackRate={clip.speed}
                  volume={clip.volume ?? 1}
                  style={{ width: "100%", height: "100%", objectFit: "cover" }}
                />
              )}
        </AbsoluteFill>
      )}
      {media?.type === "image" && !clip.textOverlay && (
        <AbsoluteFill>
          <Img
            src={media.url}
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
          />
        </AbsoluteFill>
      )}
      {media?.type === "audio" && !clip.textOverlay && (
        <Audio src={media.url} startFrom={offsetFrame} volume={clip.volume ?? 1} />
      )}
      {clip.textOverlay && (
        <AbsoluteFill>
          <TextOverlayRenderer overlay={clip.textOverlay} />
        </AbsoluteFill>
      )}
    </Sequence>
  );
};
