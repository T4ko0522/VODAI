import type { Marker, MediaItem, TimelineClip, Track } from "../../../types";
import { z } from "zod";
import { encodeTextOverlay } from "../../../codecs/text-overlay-codec";
import { DEFAULT_PADDING_EM } from "../../../constants";
import { DEFAULT_TEXT_BOX_PADDING, TEXT_LAYER_TYPOGRAPHY } from "./text-overlay-styles";

export type ClipType = "video" | "image" | "audio" | "text";

const DATA_BEGIN = "/* TIMELINE_DATA_BEGIN */";
const DATA_END = "/* TIMELINE_DATA_END */";

export type TimelineDataPayload = {
  fps: number
  media: MediaItem[]
  tracks: Track[]
  clips: TimelineClip[]
  markers: Marker[]
};

const timelineDataSchema = z.object({
  fps: z.number(),
  media: z.array(z.object({
    id: z.string(),
    url: z.string(),
    type: z.enum(["video", "audio", "image"]),
    duration: z.number(),
  }).passthrough()),
  tracks: z.array(z.object({
    id: z.string(),
    name: z.string(),
  }).passthrough()),
  clips: z.array(z.object({
    id: z.string(),
    mediaId: z.string(),
    trackId: z.string(),
    start: z.number(),
    duration: z.number(),
    offset: z.number(),
  }).passthrough()),
  markers: z.array(z.object({
    id: z.string(),
    time: z.number(),
    label: z.string(),
    color: z.enum(["red", "orange", "yellow", "green", "blue", "purple", "pink"]),
  })).default([]),
});

/**
 * Sanitize media URLs: objectKey がある場合は url にも object_key そのものを埋めて
 * 解決層（Player 起動直前 / Render パイプライン）で signed URL を算出する前提にする。
 * objectKey がない場合（scratch モード等）は現在の URL をそのまま保持。
 */
function sanitizeMediaUrl(m: MediaItem): MediaItem {
  if (m.objectKey)
    return { ...m, url: m.objectKey };
  return m;
}

/**
 * Generate `src/timeline-data.ts` content.
 * The JSON is embedded between markers so it can be extracted losslessly.
 */
/**
 * timeline-data.ts に書き出すクリップは構造情報のみ。
 * プロパティ（speed, scale, volume, freezeAt, textOverlay 等）は per-clip ファイルで管理する。
 */
function toStructuralClip(c: TimelineClip) {
  return {
    id: c.id,
    mediaId: c.mediaId,
    trackId: c.trackId,
    start: c.start,
    duration: c.duration,
    offset: c.offset,
  };
}

export function generateTimelineDataFile(
  clips: TimelineClip[],
  tracks: Track[],
  media: MediaItem[],
  fps: number,
  markers: Marker[] = [],
): string {
  const sanitizedMedia = media.map(sanitizeMediaUrl);
  const usedTrackIds = new Set(clips.map(c => c.trackId));
  const usedTracks = tracks.filter(t => usedTrackIds.has(t.id));
  const structuralClips = clips.map(toStructuralClip);
  const payload = { fps, media: sanitizedMedia, tracks: usedTracks, clips: structuralClips, markers };
  const json = JSON.stringify(payload, null, 2);

  return [
    "// Auto-generated from timeline — do not edit manually",
    `${DATA_BEGIN}`,
    `export const timelineData = ${json};`,
    `${DATA_END}`,
    "",
  ].join("\n");
}

/**
 * Parse `src/timeline-data.ts` content back to timeline data.
 * Extracts JSON between the markers.
 */
export function parseTimelineDataFile(content: string): TimelineDataPayload | null {
  const beginIdx = content.indexOf(DATA_BEGIN);
  const endIdx = content.indexOf(DATA_END);
  if (beginIdx < 0 || endIdx < 0 || endIdx <= beginIdx)
    return null;

  const inner = content.slice(beginIdx + DATA_BEGIN.length, endIdx);

  // Extract the object literal after "= "
  const eqIdx = inner.indexOf("= ");
  if (eqIdx < 0)
    return null;

  // Remove trailing semicolon and whitespace
  let jsonStr = inner.slice(eqIdx + 2).trim();
  if (jsonStr.endsWith(";"))
    jsonStr = jsonStr.slice(0, -1).trim();

  try {
    const raw = JSON.parse(jsonStr);
    const result = timelineDataSchema.safeParse(raw);
    if (!result.success)
      return null;
    return result.data as TimelineDataPayload;
  }
  catch {
    return null;
  }
}

/**
 * Compute a signature for loop prevention.
 * Uses a stable JSON representation of the meaningful timeline state.
 */
/**
 * Determine which clip types are used in the current timeline.
 */
export function getUsedClipTypes(
  clips: TimelineClip[],
  media: MediaItem[],
): Set<ClipType> {
  const types = new Set<ClipType>();
  const mediaMap = new Map(media.map(m => [m.id, m]));

  for (const clip of clips) {
    if (clip.textOverlay) {
      types.add("text");
      continue;
    }
    const m = mediaMap.get(clip.mediaId);
    if (m) {
      types.add(m.type);
    }
  }

  return types;
}

// ---------------------------------------------------------------------------
// Per-clip file generation
// ---------------------------------------------------------------------------

const CLIP_PROPS_BEGIN = "/* CLIP_PROPS_BEGIN */";
const CLIP_PROPS_END = "/* CLIP_PROPS_END */";

export function clipFilePath(clipId: string): string {
  return `src/clips/${clipId}.tsx`;
}

/**
 * Generate per-clip file content for a video clip.
 *
 * clipProps.volume は clip 本来の音量のみを保持する (track mute はベイクしない)。
 * track mute は Composition.tsx が timelineData.tracks を実行時に参照して
 * volumeScale prop (muted なら 0) として渡し、最終音量に掛け合わせる。
 */
function generateVideoClipFile(clip: TimelineClip): string {
  const props = {
    speed: clip.speed ?? 1,
    scale: clip.scale ?? 100,
    volume: clip.volume ?? 1,
    freezeAt: clip.freezeAt ?? null,
  };
  return `// Clip: ${clip.id} | Type: video — LLM はこのファイルを編集できます
import { Freeze, OffthreadVideo } from "remotion";

${CLIP_PROPS_BEGIN}
export const clipProps = ${JSON.stringify(props, null, 2)};
${CLIP_PROPS_END}

export const ClipRenderer = ({ src, startFrom, fps, volumeScale }) => {
  const { speed, scale, volume, freezeAt } = clipProps;
  const scaleValue = scale / 100;
  const style = {
    width: "100%",
    height: "100%",
    objectFit: "cover",
    ...(scaleValue !== 1 ? { transform: "scale(" + scaleValue + ")", transformOrigin: "center center" } : {}),
  };
  const video = (
    <OffthreadVideo src={src} startFrom={startFrom} playbackRate={speed} volume={volume * (volumeScale ?? 1)} style={style} />
  );
  return (
    <div style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden" }}>
      {freezeAt != null ? <Freeze frame={Math.round(freezeAt * fps)}>{video}</Freeze> : video}
    </div>
  );
};
`;
}

/**
 * Generate per-clip file content for an image clip.
 */
function generateImageClipFile(clip: TimelineClip): string {
  const props = {
    scale: clip.scale ?? 100,
  };
  return `// Clip: ${clip.id} | Type: image — LLM はこのファイルを編集できます
import { Img } from "remotion";

${CLIP_PROPS_BEGIN}
export const clipProps = ${JSON.stringify(props, null, 2)};
${CLIP_PROPS_END}

export const ClipRenderer = ({ src }) => {
  const { scale } = clipProps;
  const scaleValue = scale / 100;
  const style = {
    width: "100%",
    height: "100%",
    objectFit: "cover",
    ...(scaleValue !== 1 ? { transform: "scale(" + scaleValue + ")", transformOrigin: "center center" } : {}),
  };
  return (
    <div style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden" }}>
      <Img src={src} style={style} />
    </div>
  );
};
`;
}

/**
 * Generate per-clip file content for an audio clip.
 *
 * clipProps.volume は clip 本来の音量のみを保持する (track mute はベイクしない)。
 * track mute は Composition.tsx から渡される volumeScale で実行時に掛ける。
 */
function generateAudioClipFile(clip: TimelineClip): string {
  const props = {
    volume: clip.volume ?? 1,
  };
  return `// Clip: ${clip.id} | Type: audio — LLM はこのファイルを編集できます
import { Audio } from "remotion";

${CLIP_PROPS_BEGIN}
export const clipProps = ${JSON.stringify(props, null, 2)};
${CLIP_PROPS_END}

export const ClipRenderer = ({ src, startFrom, volumeScale }) => {
  const { volume } = clipProps;
  return <Audio src={src} startFrom={startFrom} volume={volume * (volumeScale ?? 1)} />;
};
`;
}

/**
 * Generate per-clip file content for a text clip.
 */
function generateTextClipFile(clip: TimelineClip): string {
  const props = encodeTextOverlay(clip.textOverlay!);
  const typography = TEXT_LAYER_TYPOGRAPHY;
  return `// Clip: ${clip.id} | Type: text — LLM はこのファイルを編集できます

${CLIP_PROPS_BEGIN}
export const clipProps = ${JSON.stringify(props, null, 2)};
${CLIP_PROPS_END}

export const ClipRenderer = () => {
  const { text, fontSize, fontFamily, fontWeight, color, backgroundColor, backgroundOpacity, backgroundPaddingX, backgroundPaddingY, textAlign, position, rotation, strokes, dropShadows } = clipProps;
  const hasDropShadows = dropShadows.length > 0;
  const filterValue = hasDropShadows
    ? dropShadows.map(function (s) { return "drop-shadow(" + (s.offsetX ?? 2) + "px " + (s.offsetY ?? 2) + "px " + (s.blur ?? 2) + "px " + (s.color ?? "#000000") + ")"; }).join(" ")
    : "none";
  const bgColor = backgroundOpacity > 0
    ? backgroundColor + Math.round(backgroundOpacity * 2.55).toString(16).padStart(2, "0")
    : "transparent";
  const textBoxPadding = backgroundPaddingX == null && backgroundPaddingY == null
    ? ${JSON.stringify(DEFAULT_TEXT_BOX_PADDING)}
    : (backgroundPaddingY ?? fontSize * ${DEFAULT_PADDING_EM.Y}) + "px " + (backgroundPaddingX ?? fontSize * ${DEFAULT_PADDING_EM.X}) + "px";

  return (
    <div data-vodai-text-overlay style={{ position: "absolute", width: "100%", height: "100%" }}>
      <div style={{
        position: "absolute",
        left: position.x + "%",
        top: position.y + "%",
        transform: "translate(-50%, -50%)" + (rotation ? " rotate(" + rotation + "deg)" : ""),
        filter: filterValue,
      }}>
        <div style={{ position: "relative" }}>
          {strokes.map(function (stroke, i) {
            return (
              <span key={"stroke-" + i} style={{
                position: "absolute", top: 0, right: 0, bottom: 0, left: 0,
                display: ${JSON.stringify(typography.display)},
                fontSize, fontFamily, fontWeight, color: stroke.color,
                lineHeight: ${JSON.stringify(typography.lineHeight)},
                letterSpacing: ${JSON.stringify(typography.letterSpacing)},
                WebkitTextStroke: stroke.width + "px " + stroke.color,
                paintOrder: "stroke fill",
                textAlign,
                padding: textBoxPadding,
                whiteSpace: ${JSON.stringify(typography.whiteSpace)},
                zIndex: i,
              }}>{text}</span>
            );
          })}
          <span style={{
            position: "relative",
            display: ${JSON.stringify(typography.display)},
            fontSize, fontFamily, fontWeight, color,
            lineHeight: ${JSON.stringify(typography.lineHeight)},
            letterSpacing: ${JSON.stringify(typography.letterSpacing)},
            backgroundColor: bgColor, textAlign,
            padding: textBoxPadding,
            whiteSpace: ${JSON.stringify(typography.whiteSpace)},
            zIndex: strokes.length,
          }}>{text}</span>
        </div>
      </div>
    </div>
  );
};
`;
}

/**
 * Generate a per-clip file for any clip type.
 */
export function generateClipFile(
  clip: TimelineClip,
  media: MediaItem | undefined,
): string {
  if (clip.textOverlay)
    return generateTextClipFile(clip);
  if (!media)
    return generateVideoClipFile(clip); // fallback
  switch (media.type) {
    case "video": return generateVideoClipFile(clip);
    case "image": return generateImageClipFile(clip);
    case "audio": return generateAudioClipFile(clip);
    default: return generateVideoClipFile(clip);
  }
}

/**
 * Parse clipProps from a per-clip file.
 * Returns null if markers are missing or JSON is invalid.
 */
export function parseClipProps(content: string): Record<string, unknown> | null {
  const beginIdx = content.indexOf(CLIP_PROPS_BEGIN);
  const endIdx = content.indexOf(CLIP_PROPS_END);
  if (beginIdx < 0 || endIdx < 0 || endIdx <= beginIdx)
    return null;

  const inner = content.slice(beginIdx + CLIP_PROPS_BEGIN.length, endIdx);
  const eqIdx = inner.indexOf("= ");
  if (eqIdx < 0)
    return null;

  let jsonStr = inner.slice(eqIdx + 2).trim();
  if (jsonStr.endsWith(";"))
    jsonStr = jsonStr.slice(0, -1).trim();

  try {
    return JSON.parse(jsonStr) as Record<string, unknown>;
  }
  catch {
    return null;
  }
}

/**
 * 既存のクリップファイル内容に対し、CLIP_PROPS ブロックのみを最新の
 * テンプレート出力で差し替える。レンダラ本体（LLM 編集や手書きカスタム）は
 * そのまま保持する。
 *
 * - 既存にマーカが無い → null を返す（呼び出し側でファイルをそのまま保持する判断）
 * - 新生成側にマーカが無い → null を返す（差し替え不可）
 * - 既存と新生成のレンダラ本体が同一の場合は new content をそのまま返す
 *   （等価な内容なので変更なし扱い）
 */
export function patchClipPropsBlock(
  existingContent: string,
  newGeneratedContent: string,
): string | null {
  const newBegin = newGeneratedContent.indexOf(CLIP_PROPS_BEGIN);
  const newEnd = newGeneratedContent.indexOf(CLIP_PROPS_END);
  if (newBegin < 0 || newEnd < 0 || newEnd <= newBegin)
    return null;
  const newPropsBlock = newGeneratedContent.slice(newBegin, newEnd + CLIP_PROPS_END.length);

  const existingBegin = existingContent.indexOf(CLIP_PROPS_BEGIN);
  const existingEnd = existingContent.indexOf(CLIP_PROPS_END);
  if (existingBegin < 0 || existingEnd < 0 || existingEnd <= existingBegin)
    return null;

  return existingContent.slice(0, existingBegin)
    + newPropsBlock
    + existingContent.slice(existingEnd + CLIP_PROPS_END.length);
}

/**
 * CLIP_PROPS ブロックを取り除いた「レンダラ本体側」のテキストを返す。
 * マーカが欠けている場合は null (フルカスタムファイル扱い)。
 */
function stripClipPropsBlock(content: string): string | null {
  const begin = content.indexOf(CLIP_PROPS_BEGIN);
  const end = content.indexOf(CLIP_PROPS_END);
  if (begin < 0 || end < 0 || end <= begin)
    return null;
  return content.slice(0, begin) + content.slice(end + CLIP_PROPS_END.length);
}

/**
 * volumeScale 導入前の既定テンプレートで生成されたクリップファイルを
 * 最新テンプレートへ移行する。
 *
 * 旧テンプレートのレンダラは volumeScale prop を受け取らないため、
 * Composition から volumeScale={0} を渡しても track mute が効かない。
 * 既存ファイルの CLIP_PROPS 外側が「最新テンプレートから volumeScale を
 * 取り除いた形 (= 旧テンプレート)」と完全一致する場合のみ未カスタムと
 * みなし、newGeneratedContent (最新テンプレート全体) を返す。
 * 一致しない場合はユーザー / LLM のカスタムありとみなして null を返し、
 * 呼び出し側は従来どおり CLIP_PROPS のみのパッチへフォールバックする。
 */
export function migrateLegacyClipFile(
  existingContent: string,
  newGeneratedContent: string,
): string | null {
  const existingRenderer = stripClipPropsBlock(existingContent);
  const newRenderer = stripClipPropsBlock(newGeneratedContent);
  if (existingRenderer === null || newRenderer === null)
    return null;

  const legacyRenderer = newRenderer
    .replace("({ src, startFrom, fps, volumeScale })", "({ src, startFrom, fps })")
    .replace("({ src, startFrom, volumeScale })", "({ src, startFrom })")
    .replace("volume={volume * (volumeScale ?? 1)}", "volume={volume}");
  // volumeScale を含まないテンプレート (image / text) は移行対象外
  if (legacyRenderer === newRenderer)
    return null;

  return existingRenderer === legacyRenderer ? newGeneratedContent : null;
}

// ---------------------------------------------------------------------------
// Composition.tsx generation (per-clip import style)
// ---------------------------------------------------------------------------

/**
 * Generate `src/Composition.tsx` that imports per-clip components.
 */
export function generateCompositionFile(clips: TimelineClip[], media: MediaItem[]): string {
  const mediaMap = new Map(media.map(m => [m.id, m]));

  const imports = clips.map((clip) => {
    const safeName = clip.id.replace(/[^a-z0-9]/gi, "_");
    return `import { ClipRenderer as Clip_${safeName} } from "./clips/${clip.id}";`;
  });

  const mapEntries = clips.map((clip) => {
    const safeName = clip.id.replace(/[^a-z0-9]/gi, "_");
    return `  "${clip.id}": Clip_${safeName},`;
  });

  // Determine if we need text overlay check (for data-vodai-text-overlay)
  const hasText = clips.some(c => !!c.textOverlay);
  const hasMedia = clips.some(c => !c.textOverlay && mediaMap.has(c.mediaId));

  // track mute は clipProps へベイクせず、timelineData.tracks の isMuted を
  // 実行時に参照して volumeScale (muted なら 0) として ClipRenderer に渡す。
  let renderBody = "";
  if (hasMedia && hasText) {
    renderBody = `        const Comp = clipComponents[clip.id];
        if (!Comp) return null;
        if (clip.textOverlay) {
          return (
            <Sequence key={clip.id} from={from} durationInFrames={dur}>
              <Comp />
            </Sequence>
          );
        }
        const m = mediaMap.get(clip.mediaId);
        if (!m) return null;
        const startFrom = Math.round((clip.offset ?? 0) * fps);
        return (
          <Sequence key={clip.id} from={from} durationInFrames={dur}>
            <Comp src={m.url} startFrom={startFrom} fps={fps} volumeScale={mutedTrackIds.has(clip.trackId) ? 0 : 1} />
          </Sequence>
        );`;
  }
  else if (hasText) {
    renderBody = `        const Comp = clipComponents[clip.id];
        if (!Comp) return null;
        return (
          <Sequence key={clip.id} from={from} durationInFrames={dur}>
            <Comp />
          </Sequence>
        );`;
  }
  else {
    renderBody = `        const Comp = clipComponents[clip.id];
        if (!Comp) return null;
        const m = mediaMap.get(clip.mediaId);
        if (!m) return null;
        const startFrom = Math.round((clip.offset ?? 0) * fps);
        return (
          <Sequence key={clip.id} from={from} durationInFrames={dur}>
            <Comp src={m.url} startFrom={startFrom} fps={fps} volumeScale={mutedTrackIds.has(clip.trackId) ? 0 : 1} />
          </Sequence>
        );`;
  }

  return `// Auto-generated from timeline — do not edit manually
import { AbsoluteFill, Sequence } from "remotion";
import "./styles/global.css";
import { timelineData } from "./timeline-data";
${imports.join("\n")}

const clipComponents = {
${mapEntries.join("\n")}
};

export const MainComposition = () => {
  const { clips, tracks, media, fps } = timelineData;
  const mediaMap = new Map(media.map((m) => [m.id, m]));
  const mutedTrackIds = new Set(tracks.filter((t) => t.isMuted === true).map((t) => t.id));

  const trackOrder = new Map(tracks.map((t) => [t.id, t.order ?? 0]));
  const sorted = [...clips].sort((a, b) => (trackOrder.get(a.trackId) ?? 0) - (trackOrder.get(b.trackId) ?? 0));

  return (
    <AbsoluteFill style={{ backgroundColor: "black" }}>
      {sorted.map((clip) => {
        const from = Math.round(clip.start * fps);
        const dur = Math.max(1, Math.round(clip.duration * fps));

${renderBody}
      })}
    </AbsoluteFill>
  );
};
`;
}

/**
 * Compute a signature for loop prevention.
 * Uses a stable JSON representation of the meaningful timeline state.
 */
/**
 * Compute a signature for loop prevention.
 * timeline-data.ts の構造情報のみを対象とする。
 * プロパティ（speed, scale, textOverlay 等）は per-clip ファイルの署名でカバーする。
 */
export function computeDataSignature(
  media: MediaItem[],
  clips: TimelineClip[],
): string {
  return JSON.stringify({
    // objectKey があれば URL の代わりに使う（署名付き URL はセッションごとに変わるためループ防止）
    media: media.map(m => ({ id: m.id, url: m.objectKey ?? m.url, type: m.type, duration: m.duration })),
    clips: clips.map(c => ({
      id: c.id,
      mediaId: c.mediaId,
      trackId: c.trackId,
      start: c.start,
      duration: c.duration,
      offset: c.offset,
    })),
  });
}

/**
 * Compute a signature for timeline -> code writes.
 * apply 側のループ防止 signature とは意図的に非対称:
 * markers / track mute・lock・order は timeline-data.ts へ保存する必要があるが、
 * workspace -> timeline apply の再入判定に含めると marker 復元だけで相互発火し得る。
 */
export function computeTimelineWriteSignature(
  media: MediaItem[],
  clips: TimelineClip[],
  tracks: Track[],
  markers: Marker[],
): string {
  const usedTrackIds = new Set(clips.map(c => c.trackId));
  return JSON.stringify({
    base: JSON.parse(computeDataSignature(media, clips)) as unknown,
    tracks: tracks
      .filter(t => usedTrackIds.has(t.id))
      .map(t => ({
        id: t.id,
        order: t.order,
        isMuted: t.isMuted === true,
        isLocked: t.isLocked === true,
      })),
    markers: markers.map(m => ({
      id: m.id,
      time: m.time,
      label: m.label,
      color: m.color,
    })),
  });
}
