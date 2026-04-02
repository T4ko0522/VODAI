import type { ClipType } from "../../preview/utils/timeline-data-codegen";
import { GOOGLE_FONTS_URL } from "../../panels/constants/google-fonts";
import { generateCompositionFile } from "../../preview/utils/timeline-data-codegen";
import { TEMPLATE_ASSET_PATHS } from "./workspace-template-assets";

export type WorkspaceTemplateFile = {
  path: string
  content: string
  language: string
  readOnly?: boolean
  /** 埋め込み用 dataUrl（テンプレート定義時点で持つ場合） */
  dataUrl?: string
  mimeType?: string
  /** テンプレート適用時に fetch する静的アセットの公開URL。指定時は dataUrl の代わりにここから取得する */
  templateAssetPath?: string
};

/**
 * Per-clip-type component templates. Created once when the type first appears.
 */
export const CLIP_COMPONENT_TEMPLATES: Record<ClipType, { path: string, content: string }> = {
  video: {
    path: "src/components/VideoClip.tsx",
    content: `import { Freeze, OffthreadVideo } from "remotion";

export const VideoClip = ({ src, startFrom, speed = 1, scale = 100, volume = 1, freezeAt }) => {
  const scaleValue = scale / 100;
  const style = {
    width: "100%",
    height: "100%",
    objectFit: "cover",
    ...(scaleValue !== 1 && { transform: "scale(" + scaleValue + ")", transformOrigin: "center center" }),
  };
  const fps = 30;
  const video = (
    <OffthreadVideo
      src={src}
      startFrom={startFrom}
      playbackRate={speed}
      volume={volume}
      style={style}
    />
  );
  return (
    <div style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden" }}>
      {freezeAt != null
        ? <Freeze frame={Math.round(freezeAt * fps)}>{video}</Freeze>
        : video}
    </div>
  );
};
`,
  },
  image: {
    path: "src/components/ImageClip.tsx",
    content: `import { Img } from "remotion";

export const ImageClip = ({ src, scale = 100 }) => {
  const scaleValue = scale / 100;
  const style = {
    width: "100%",
    height: "100%",
    objectFit: "cover",
    ...(scaleValue !== 1 && { transform: "scale(" + scaleValue + ")", transformOrigin: "center center" }),
  };
  return (
    <div style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden" }}>
      <Img src={src} style={style} />
    </div>
  );
};
`,
  },
  audio: {
    path: "src/components/AudioClip.tsx",
    content: `import { Audio } from "remotion";

export const AudioClip = ({ src, startFrom, volume = 1 }) => {
  return <Audio src={src} startFrom={startFrom} volume={volume} />;
};
`,
  },
  text: {
    path: "src/components/TextClip.tsx",
    content: `export const TextClip = ({ overlay }) => {
  const pos = overlay.position ?? { x: 50, y: 50 };
  const rotation = overlay.rotation ?? 0;
  const strokes = overlay.strokes ?? [];
  const dropShadows = overlay.dropShadows ?? [];
  const hasDropShadows = dropShadows.length > 0;
  const filterValue = hasDropShadows
    ? dropShadows.map(s => "drop-shadow(" + (s.offsetX ?? 2) + "px " + (s.offsetY ?? 2) + "px " + (s.blur ?? 4) + "px " + (s.color ?? "rgba(0,0,0,0.5)") + ")").join(" ")
    : "none";
  const textShadowValue = hasDropShadows ? "none" : (overlay.textShadow || "none");

  return (
    <div
      data-vodai-text-overlay
      style={{
        position: "absolute",
        width: "100%",
        height: "100%",
      }}
    >
      <div
        style={{
          position: "absolute",
          left: pos.x + "%",
          top: pos.y + "%",
          transform: "translate(-50%, -50%)" + (rotation ? " rotate(" + rotation + "deg)" : ""),
          filter: filterValue,
        }}
      >
        <div style={{ position: "relative" }}>
          {strokes.map(function (stroke, i) {
            return (
              <span
                key={"stroke-" + i}
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  fontSize: overlay.fontSize,
                  fontFamily: overlay.fontFamily,
                  fontWeight: overlay.fontWeight,
                  color: "transparent",
                  WebkitTextStroke: stroke.width + "px " + stroke.color,
                  textAlign: overlay.textAlign,
                  padding: "0.25em 0.5em",
                  whiteSpace: "nowrap",
                  zIndex: i,
                }}
              >
                {overlay.text}
              </span>
            );
          })}
          <span
            style={{
              position: "relative",
              fontSize: overlay.fontSize,
              fontFamily: overlay.fontFamily,
              fontWeight: overlay.fontWeight,
              color: overlay.color,
              backgroundColor: overlay.backgroundOpacity > 0
                ? overlay.backgroundColor + Math.round(overlay.backgroundOpacity * 2.55).toString(16).padStart(2, "0")
                : "transparent",
              textAlign: overlay.textAlign,
              textShadow: textShadowValue,
              padding: "0.25em 0.5em",
              whiteSpace: "nowrap",
              zIndex: strokes.length,
            }}
          >
            {overlay.text}
          </span>
        </div>
      </div>
    </div>
  );
};
`,
  },
};

export const DEFAULT_TEMPLATE_FILES: WorkspaceTemplateFile[] = [
  {
    path: "package.json",
    readOnly: true,
    content: `{
  "name": "vodai-workspace",
  "version": "1.0.0",
  "private": true,
  "dependencies": {
    "react": "^18.3.1",
    "react-dom": "^18.3.1",
    "remotion": "^4.0.0",
    "@remotion/player": "^4.0.0",
    "@remotion/motion-blur": "^4.0.0",
    "@remotion/transitions": "^4.0.0",
    "@remotion/captions": "^4.0.0",
    "@remotion/media-utils": "^4.0.0",
    "@remotion/google-fonts": "^4.0.0",
    "@remotion/three": "^4.0.0",
    "typescript": "^5.5.0",
    "tailwindcss": "^4.0.0",
    "framer-motion": "^11.0.0",
    "gsap": "^3.12.0",
    "three": "^0.170.0"
  }
}
`,
    language: "json",
  },
  {
    path: "tsconfig.json",
    content: `{
  "compilerOptions": {
    "target": "ES2020",
    "module": "ESNext",
    "moduleResolution": "node",
    "jsx": "react-jsx",
    "strict": true,
    "esModuleInterop": true,
    "allowSyntheticDefaultImports": true,
    "resolveJsonModule": true,
    "skipLibCheck": true
  },
  "include": ["src/**/*"]
}
`,
    language: "json",
    readOnly: true,
  },
  {
    path: "src/index.tsx",
    content: `import { registerRoot } from "remotion";
import { Root } from "./Root";

registerRoot(Root);
`,
    language: "typescript",
  },
  {
    path: "src/Root.tsx",
    content: `import { Composition } from "remotion";
import { MainComposition } from "./Composition";

export const Root = () => {
  return (
    <Composition
      id="Main"
      component={MainComposition}
      durationInFrames={150}
      fps={30}
      width={1920}
      height={1080}
    />
  );
};
`,
    language: "typescript",
  },
  {
    path: "src/timeline-data.ts",
    content: `// Auto-generated from timeline — do not edit manually
/* TIMELINE_DATA_BEGIN */
export const timelineData = {
  "fps": 30,
  "media": [],
  "tracks": [
    { "id": "v1", "name": "Track 1", "volume": 1, "order": 0 },
    { "id": "a1", "name": "Track 2", "volume": 1, "order": 1 }
  ],
  "clips": []
};
/* TIMELINE_DATA_END */
`,
    language: "typescript",
  },
  // Empty Composition.tsx — overwritten by useTimelineToCodeSync when clips are added.
  {
    path: "src/Composition.tsx",
    content: generateCompositionFile(new Set<ClipType>()),
    language: "typescript",
  },
  {
    path: "src/Composition.module.css",
    content: `/* CSS Modules — Tailwind で足りない場合に使用 */
`,
    language: "css",
  },
  {
    path: "src/styles/global.css",
    content: `@import "tailwindcss";
@import url("${GOOGLE_FONTS_URL}");

@theme {
  --color-bg: #0b1020;
  --color-bg-soft: #121a31;
  --color-surface: #182342;
  --color-text: #e8ecf8;
  --color-text-muted: #9ea8c7;
  --color-accent: #5ab8ff;
  --color-accent-2: #7cf7d4;
  --color-border: #253157;
}

* {
  box-sizing: border-box;
}

html,
body,
#root {
  width: 100%;
  height: 100%;
}

body {
  margin: 0;
  background:
    radial-gradient(1200px 600px at 10% 0%, #1a2850 0%, transparent 60%),
    radial-gradient(900px 500px at 90% 10%, #102d47 0%, transparent 55%),
    var(--color-bg);
  color: var(--color-text);
  font-family: Inter, ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif;
  line-height: 1.5;
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
}

a {
  color: var(--color-accent);
  text-decoration: none;
}

a:hover {
  text-decoration: underline;
}

.panel {
  border: 1px solid var(--color-border);
  border-radius: 12px;
  background: linear-gradient(180deg, var(--color-surface), var(--color-bg-soft));
  box-shadow: 0 8px 30px rgba(0, 0, 0, 0.28);
}

.muted {
  color: var(--color-text-muted);
}

.accent {
  color: var(--color-accent-2);
}

.gradient-text {
  background: linear-gradient(135deg, var(--color-accent), var(--color-accent-2));
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-clip: text;
}
`,
    language: "css",
  },
  {
    path: "public/remotion.png",
    content: "",
    language: "binary",
    mimeType: "image/png",
    readOnly: true,
    templateAssetPath: TEMPLATE_ASSET_PATHS.remotionPng,
  },
  {
    path: "public/vodai.png",
    content: "",
    language: "binary",
    mimeType: "image/png",
    readOnly: true,
    templateAssetPath: TEMPLATE_ASSET_PATHS.vodaiPng,
  },
];
