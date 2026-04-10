import type { MediaItem, TimelineClip, Track } from "../../../types";

export type ParsedTimeline = {
  media: MediaItem[]
  tracks: Track[]
  clips: TimelineClip[]
};

function inferMediaTypeFromUrl(url: string): MediaItem["type"] {
  const lower = url.toLowerCase();
  if (/\.(?:mp3|wav|ogg|m4a|aac)(?:\?|#|$)/.test(lower)) {
    return "audio";
  }
  if (/\.(?:png|jpg|jpeg|webp|gif|avif)(?:\?|#|$)/.test(lower)) {
    return "image";
  }
  return "video";
}

type SequenceBlock = {
  attrs: string
  body: string
};

function collectSequenceBlocks(code: string): SequenceBlock[] {
  const blocks: SequenceBlock[] = [];
  const openTag = "<Sequence";
  const closeTag = "</Sequence>";
  let cursor = 0;

  while (cursor < code.length) {
    const start = code.indexOf(openTag, cursor);
    if (start < 0)
      break;
    const attrsEnd = code.indexOf(">", start + openTag.length);
    if (attrsEnd < 0)
      break;
    const end = code.indexOf(closeTag, attrsEnd + 1);
    if (end < 0)
      break;

    blocks.push({
      attrs: code.slice(start + openTag.length, attrsEnd),
      body: code.slice(attrsEnd + 1, end),
    });
    cursor = end + closeTag.length;
  }

  return blocks;
}

function findSrcValue(block: string): string | null {
  const attrPatterns = [
    /src\s*=\s*"([^"]+)"/,
    /src\s*=\s*'([^']+)'/,
    /src\s*=\s*\{\s*"([^"]+)"\s*\}/,
    /src\s*=\s*\{\s*'([^']+)'\s*\}/,
  ];
  for (const pattern of attrPatterns) {
    const m = pattern.exec(block);
    if (m?.[1])
      return m[1];
  }
  return null;
}

function findNumericAttr(block: string, attr: string): number {
  const patterns = [
    new RegExp(`${attr}\\s*=\\s*\\{\\s*(\\d+)\\s*\\}`),
    new RegExp(`${attr}\\s*=\\s*(\\d+)`),
  ];
  for (const pattern of patterns) {
    const m = pattern.exec(block);
    if (m?.[1])
      return Number(m[1]);
  }
  return 0;
}

function stripJsxExpressions(text: string): string {
  return text
    .replace(/\{[^}]*\}/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&#39;/g, "'");
}

function getFontSizeByTag(tag: string): number {
  switch (tag) {
    case "h1": return 72;
    case "h2": return 60;
    case "h3": return 48;
    case "h4": return 36;
    case "h5": return 30;
    case "h6": return 24;
    default: return 28;
  }
}

function findTextElements(block: string): Array<{ tag: string, text: string }> {
  const tags = ["h1", "h2", "h3", "h4", "h5", "h6", "p", "span"];
  const result: Array<{ tag: string, text: string }> = [];
  for (const tag of tags) {
    const pattern = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, "gi");
    for (const match of block.matchAll(pattern)) {
      const raw = match[1] ?? "";
      const text = decodeHtmlEntities(stripJsxExpressions(raw));
      if (text) {
        result.push({ tag, text });
      }
    }
  }
  return result;
}

export function computeTimelineSignature(
  filePath: string,
  media: MediaItem[],
  clips: TimelineClip[],
): string {
  return JSON.stringify({
    file: filePath,
    media: media.map(m => `${m.type}:${m.url}:${m.duration}`),
    clips: clips.map(c => `${c.trackId}:${c.start}:${c.duration}:${c.offset}:${c.mediaId}`),
  });
}

export function parseRemotionCodeToTimeline(code: string, fps: number): ParsedTimeline | null {
  const clips: TimelineClip[] = [];
  const mediaByUrl = new Map<string, MediaItem>();
  const tracks: Track[] = [
    { id: "v1", name: "Track 1", volume: 1, order: 0 },
    { id: "a1", name: "Track 2", volume: 1, order: 1 },
  ];
  let hasTextClip = false;

  let clipCount = 0;
  const sequenceBlocks = collectSequenceBlocks(code);
  const hasSequence = sequenceBlocks.length > 0;
  const blocksToParse = hasSequence
    ? sequenceBlocks
    : [{ attrs: `from={0} durationInFrames={${Math.max(1, fps * 5)}}`, body: code }];

  for (const { attrs: seqAttrs, body: seqBody } of blocksToParse) {
    const fromFrames = findNumericAttr(seqAttrs, "from");
    const durationFrames = Math.max(1, findNumericAttr(seqAttrs, "durationInFrames"));
    const startSeconds = fromFrames / fps;
    const durationSeconds = durationFrames / fps;

    const mediaTagPatterns: Array<{ tag: "OffthreadVideo" | "Img" | "Audio", track: "video" | "audio" }> = [
      { tag: "OffthreadVideo", track: "video" },
      { tag: "Img", track: "video" },
      { tag: "Audio", track: "audio" },
    ];

    for (const { tag, track } of mediaTagPatterns) {
      const tagPattern = new RegExp(`<${tag}\\b([\\s\\S]*?)(?:\\/?>)`, "g");
      for (const tagMatch of seqBody.matchAll(tagPattern)) {
        const tagAttrs = tagMatch[1] ?? "";
        const src = findSrcValue(tagAttrs);
        if (!src)
          continue;

        const offsetFrames = findNumericAttr(tagAttrs, "startFrom");
        const media = mediaByUrl.get(src) ?? {
          id: `media-${mediaByUrl.size + 1}`,
          url: src,
          prompt: src.split("/").pop() || src,
          duration: Math.max(durationSeconds, 1),
          aspectRatio: "16:9",
          status: "ready",
          type: inferMediaTypeFromUrl(src),
        };
        media.duration = Math.max(media.duration, durationSeconds);
        mediaByUrl.set(src, media);

        clipCount++;
        clips.push({
          speed: 1,
          id: `clip-${clipCount}`,
          mediaId: media.id,
          trackId: track === "audio" ? "a1" : "v1",
          start: startSeconds,
          duration: durationSeconds,
          offset: offsetFrames / fps,
          volume: 1,
        });
      }
    }

    const textElements = findTextElements(seqBody);
    for (const t of textElements) {
      clipCount++;
      hasTextClip = true;
      clips.push({
        speed: 1,
        id: `clip-${clipCount}`,
        mediaId: "",
        trackId: "t1",
        start: startSeconds,
        duration: durationSeconds,
        offset: 0,
        volume: 1,
        textOverlay: {
          text: t.text,
          fontSize: getFontSizeByTag(t.tag),
          fontFamily: "Inter, sans-serif",
          fontWeight: t.tag.startsWith("h") ? "bold" : "normal",
          color: "#ffffff",
          backgroundColor: "#000000",
          backgroundOpacity: 0,
          textAlign: "center",
          position: { x: 50, y: 50 },
          animation: { enter: "none", enterDuration: 0.5, exit: "none", exitDuration: 0.5 },
        },
      });
    }
  }

  if (clips.length === 0) {
    return null;
  }

  if (hasTextClip) {
    tracks.push({ id: "t1", name: "Track 3", volume: 1, order: 2 });
  }

  return {
    media: Array.from(mediaByUrl.values()),
    tracks,
    clips,
  };
}
