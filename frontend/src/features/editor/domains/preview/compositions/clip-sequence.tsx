import type { MediaItem, TextOverlayStyle, TimelineClip, Track } from "../../../types";
import { AbsoluteFill, Audio, Freeze, Img, OffthreadVideo, Sequence } from "remotion";
import { buildDropShadowFilter, buildStrokeLayerStyle } from "../utils/text-overlay-styles";

type ClipSequenceProps = {
  clip: TimelineClip
  track: Track
  mediaMap: Record<string, MediaItem>
  fps: number
};

function TextOverlayRenderer({ overlay }: { overlay: TextOverlayStyle }) {
  const rotation = overlay.rotation ?? 0;
  const transform = `translate(-50%, -50%)${rotation ? ` rotate(${rotation}deg)` : ""}`;

  const strokes = overlay.strokes ?? [];
  const dropShadows = overlay.dropShadows ?? [];

  // dropShadows が定義されていればそちらを使い、なければ legacy textShadow をフォールバック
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
        filter: filterValue,
      }}
    >
      {/* フチ（ストローク）レイヤー: 外側から内側へ描画（配列先頭 = 最外側 = 最背面） */}
      <div style={{ position: "relative" }}>
        {strokes.map((stroke, i) => (
          <span
            key={`stroke-${stroke.color}-${stroke.width}-${i}`}
            style={buildStrokeLayerStyle(overlay, stroke, i)}
          >
            {overlay.text}
          </span>
        ))}
        {/* テキスト本体（最前面） */}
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
          {overlay.text}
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
          <TextOverlayRenderer overlay={clip.textOverlay} />
        </AbsoluteFill>
      )}
    </Sequence>
  );
};
