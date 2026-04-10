import type { MediaItem, TimelineClip, Track } from "../../../types";

const DEFAULT_COMPOSITION = `// Generated from timeline
import { AbsoluteFill } from "remotion";

export const MainComposition = () => {
  return (
    <AbsoluteFill style={{ backgroundColor: "black" }} />
  );
};
`;

function escapeJsxString(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/"/g, "\\\"").replace(/\n/g, "\\n");
}

export function generateRemotionCode(
  clips: TimelineClip[],
  tracks: Track[],
  media: MediaItem[],
  fps: number,
): string {
  if (clips.length === 0) {
    return DEFAULT_COMPOSITION;
  }

  const mediaMap = new Map<string, MediaItem>();
  for (const m of media) {
    mediaMap.set(m.id, m);
  }

  const trackOrderMap = new Map<string, number>();
  for (const t of tracks) {
    trackOrderMap.set(t.id, t.order);
  }

  const sorted = [...clips].sort((a, b) => {
    const orderA = trackOrderMap.get(a.trackId) ?? 0;
    const orderB = trackOrderMap.get(b.trackId) ?? 0;
    // 内部プレビュー (main-composition.tsx) と同じ昇順ソート：低い order = 背景、高い order = 前面
    if (orderA !== orderB)
      return orderA - orderB;
    return a.start - b.start;
  });

  const usedComponents = new Set<string>();
  usedComponents.add("AbsoluteFill");
  usedComponents.add("Sequence");

  const sequenceLines: string[] = [];

  for (const clip of sorted) {
    const fromFrames = Math.round(clip.start * fps);
    const durationFrames = Math.max(1, Math.round(clip.duration * fps));

    if (clip.textOverlay) {
      const t = clip.textOverlay;
      const style = [
        "position: \"absolute\"",
        "width: \"100%\"",
        "height: \"100%\"",
        "display: \"flex\"",
        "alignItems: \"center\"",
        "justifyContent: \"center\"",
        `fontSize: ${t.fontSize}`,
        `fontFamily: "${escapeJsxString(t.fontFamily)}"`,
        `fontWeight: "${t.fontWeight}"`,
        `color: "${t.color}"`,
        `textAlign: "${t.textAlign}" as const`,
      ].join(", ");

      sequenceLines.push(
        `      <Sequence from={${fromFrames}} durationInFrames={${durationFrames}}>`,
        `        <div style={{ ${style} }}>${escapeJsxString(t.text)}</div>`,
        "      </Sequence>",
      );
      continue;
    }

    const mediaItem = mediaMap.get(clip.mediaId);
    if (!mediaItem)
      continue;

    const offsetFrames = Math.round(clip.offset * fps);
    const src = mediaItem.url;

    switch (mediaItem.type) {
      case "video": {
        usedComponents.add("OffthreadVideo");
        const startFromAttr = offsetFrames > 0 ? ` startFrom={${offsetFrames}}` : "";
        sequenceLines.push(
          `      <Sequence from={${fromFrames}} durationInFrames={${durationFrames}}>`,
          `        <OffthreadVideo src="${escapeJsxString(src)}"${startFromAttr} style={{ width: "100%", height: "100%", objectFit: "cover" }} />`,
          "      </Sequence>",
        );
        break;
      }
      case "image": {
        usedComponents.add("Img");
        sequenceLines.push(
          `      <Sequence from={${fromFrames}} durationInFrames={${durationFrames}}>`,
          `        <Img src="${escapeJsxString(src)}" style={{ width: "100%", height: "100%", objectFit: "cover" }} />`,
          "      </Sequence>",
        );
        break;
      }
      case "audio": {
        usedComponents.add("Audio");
        const startFromAttr = offsetFrames > 0 ? ` startFrom={${offsetFrames}}` : "";
        sequenceLines.push(
          `      <Sequence from={${fromFrames}} durationInFrames={${durationFrames}}>`,
          `        <Audio src="${escapeJsxString(src)}"${startFromAttr} />`,
          "      </Sequence>",
        );
        break;
      }
    }
  }

  const imports = Array.from(usedComponents).sort();
  const importLine = `import { ${imports.join(", ")} } from "remotion";`;

  return `// Generated from timeline
${importLine}

export const MainComposition = () => {
  return (
    <AbsoluteFill style={{ backgroundColor: "black" }}>
${sequenceLines.join("\n")}
    </AbsoluteFill>
  );
};
`;
}
