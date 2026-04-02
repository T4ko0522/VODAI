import type { MediaItem, TimelineClip, Track } from "../../../types";
import { getStorageProxyUrl } from "../../../services/artifact-storage";

export type ClipType = "video" | "image" | "audio" | "text";

const DATA_BEGIN = "/* TIMELINE_DATA_BEGIN */";
const DATA_END = "/* TIMELINE_DATA_END */";

export type TimelineDataPayload = {
  fps: number
  media: MediaItem[]
  tracks: Track[]
  clips: TimelineClip[]
};

/**
 * Sanitize media URLs: objectKey がある場合は常に storage proxy URL を使う。
 * objectKey がない場合（scratch モード等）は現在の URL をそのまま保持。
 */
function sanitizeMediaUrl(m: MediaItem): MediaItem {
  if (m.objectKey)
    return { ...m, url: getStorageProxyUrl(m.objectKey) };
  return m;
}

/**
 * Generate `src/timeline-data.ts` content.
 * The JSON is embedded between markers so it can be extracted losslessly.
 */
export function generateTimelineDataFile(
  clips: TimelineClip[],
  tracks: Track[],
  media: MediaItem[],
  fps: number,
): string {
  const sanitizedMedia = media.map(sanitizeMediaUrl);
  const payload: TimelineDataPayload = { fps, media: sanitizedMedia, tracks, clips };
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
    const data = JSON.parse(jsonStr) as TimelineDataPayload;
    if (!Array.isArray(data.clips) || !Array.isArray(data.media))
      return null;
    return data;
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

const COMPONENT_IMPORTS: Record<ClipType, string> = {
  video: "import { VideoClip } from \"./components/VideoClip\";",
  image: "import { ImageClip } from \"./components/ImageClip\";",
  audio: "import { AudioClip } from \"./components/AudioClip\";",
  text: "import { TextClip } from \"./components/TextClip\";",
};

/**
 * Generate `src/Composition.tsx` with imports matching the used clip types.
 */
export function generateCompositionFile(usedTypes: Set<ClipType>): string {
  const sorted: ClipType[] = ["audio", "image", "text", "video"];
  const imports = sorted
    .filter(t => usedTypes.has(t))
    .map(t => COMPONENT_IMPORTS[t]);

  const renderCases: string[] = [];

  if (usedTypes.has("text")) {
    renderCases.push(`        if (clip.textOverlay) {
          return (
            <Sequence key={clip.id} from={from} durationInFrames={dur}>
              <TextClip overlay={clip.textOverlay} />
            </Sequence>
          );
        }`);
  }

  // Media-based clips need mediaMap lookup
  const hasMediaTypes = usedTypes.has("video") || usedTypes.has("image") || usedTypes.has("audio");
  if (hasMediaTypes) {
    const mediaCases: string[] = [];
    if (usedTypes.has("video")) {
      mediaCases.push("            {m.type === \"video\" && <VideoClip src={m.url} startFrom={startFrom} speed={clip.speed ?? 1} scale={clip.scale ?? 100} volume={clip.volume ?? 1} freezeAt={clip.freezeAt} />}");
    }
    if (usedTypes.has("image")) {
      mediaCases.push("            {m.type === \"image\" && <ImageClip src={m.url} scale={clip.scale ?? 100} />}");
    }
    if (usedTypes.has("audio")) {
      mediaCases.push("            {m.type === \"audio\" && <AudioClip src={m.url} startFrom={startFrom} volume={clip.volume ?? 1} />}");
    }

    renderCases.push(`        const m = mediaMap.get(clip.mediaId);
        if (!m) return null;
        const startFrom = Math.round((clip.offset ?? 0) * fps);

        return (
          <Sequence key={clip.id} from={from} durationInFrames={dur}>
${mediaCases.join("\n")}
          </Sequence>
        );`);
  }

  // If only text type, add a fallback return null
  if (!hasMediaTypes) {
    renderCases.push("        return null;");
  }

  return `// Auto-generated from timeline — do not edit manually
import { AbsoluteFill, Sequence } from "remotion";
import "./styles/global.css";
import { timelineData } from "./timeline-data";
${imports.join("\n")}

export const MainComposition = () => {
  const { clips, tracks, media, fps } = timelineData;
  const mediaMap = new Map(media.map((m) => [m.id, m]));

  // Sort clips by track order descending: lower tracks (higher order) render first (background).
  const trackOrder = new Map(tracks.map((t) => [t.id, t.order ?? 0]));
  const sorted = [...clips].sort((a, b) => (trackOrder.get(b.trackId) ?? 0) - (trackOrder.get(a.trackId) ?? 0));

  return (
    <AbsoluteFill style={{ backgroundColor: "black" }}>
      {sorted.map((clip) => {
        const from = Math.round(clip.start * fps);
        const dur = Math.max(1, Math.round(clip.duration * fps));

${renderCases.join("\n\n")}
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
      speed: c.speed,
      scale: c.scale,
      volume: c.volume,
      freezeAt: c.freezeAt,
      fadeIn: c.fadeIn,
      fadeOut: c.fadeOut,
      isLocked: c.isLocked,
      isAudioDetached: c.isAudioDetached,
      textOverlay: c.textOverlay,
    })),
  });
}
