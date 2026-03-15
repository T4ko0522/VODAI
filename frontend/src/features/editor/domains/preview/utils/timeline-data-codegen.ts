import type { MediaItem, TimelineClip, Track } from "../../../types";

const DATA_BEGIN = "/* TIMELINE_DATA_BEGIN */";
const DATA_END = "/* TIMELINE_DATA_END */";

export type TimelineDataPayload = {
  fps: number
  media: MediaItem[]
  tracks: Track[]
  clips: TimelineClip[]
};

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
  const payload: TimelineDataPayload = { fps, media, tracks, clips };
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
export function computeDataSignature(
  media: MediaItem[],
  clips: TimelineClip[],
): string {
  return JSON.stringify({
    media: media.map(m => ({ id: m.id, url: m.url, type: m.type, duration: m.duration })),
    clips: clips.map(c => ({
      id: c.id,
      mediaId: c.mediaId,
      trackId: c.trackId,
      start: c.start,
      duration: c.duration,
      offset: c.offset,
      textOverlay: c.textOverlay,
    })),
  });
}
