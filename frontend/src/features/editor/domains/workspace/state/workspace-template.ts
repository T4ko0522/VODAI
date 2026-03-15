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
    "typescript": "^5.5.0",
    "tailwindcss": "^4.0.0"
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
  "tracks": [],
  "clips": []
};
/* TIMELINE_DATA_END */
`,
    language: "typescript",
  },
  {
    path: "src/components/VideoClip.tsx",
    content: `import { OffthreadVideo } from "remotion";

export const VideoClip = ({ src, startFrom }) => {
  return (
    <OffthreadVideo
      src={src}
      startFrom={startFrom}
      style={{ width: "100%", height: "100%", objectFit: "cover" }}
    />
  );
};
`,
    language: "typescript",
  },
  {
    path: "src/components/ImageClip.tsx",
    content: `import { Img } from "remotion";

export const ImageClip = ({ src }) => {
  return (
    <Img
      src={src}
      style={{ width: "100%", height: "100%", objectFit: "cover" }}
    />
  );
};
`,
    language: "typescript",
  },
  {
    path: "src/components/AudioClip.tsx",
    content: `import { Audio } from "remotion";

export const AudioClip = ({ src, startFrom }) => {
  return <Audio src={src} startFrom={startFrom} />;
};
`,
    language: "typescript",
  },
  {
    path: "src/components/TextClip.tsx",
    content: `export const TextClip = ({ overlay }) => {
  return (
    <div
      style={{
        position: "absolute",
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontSize: overlay.fontSize,
        fontFamily: overlay.fontFamily,
        fontWeight: overlay.fontWeight,
        color: overlay.color,
        textAlign: overlay.textAlign,
      }}
    >
      {overlay.text}
    </div>
  );
};
`,
    language: "typescript",
  },
  {
    path: "src/Composition.tsx",
    content: `import { AbsoluteFill, Sequence } from "remotion";
import "./styles/global.css";
import { timelineData } from "./timeline-data";
import { AudioClip } from "./components/AudioClip";
import { ImageClip } from "./components/ImageClip";
import { TextClip } from "./components/TextClip";
import { VideoClip } from "./components/VideoClip";

export const MainComposition = () => {
  const { clips, media, fps } = timelineData;
  const mediaMap = new Map(media.map((m) => [m.id, m]));

  if (clips.length === 0) {
    return (
      <AbsoluteFill className="flex justify-center items-center bg-bg">
        <h1 className="gradient-text text-6xl font-bold">Hello, Remotion!</h1>
      </AbsoluteFill>
    );
  }

  return (
    <AbsoluteFill style={{ backgroundColor: "black" }}>
      {clips.map((clip) => {
        const from = Math.round(clip.start * fps);
        const dur = Math.max(1, Math.round(clip.duration * fps));

        if (clip.textOverlay) {
          return (
            <Sequence key={clip.id} from={from} durationInFrames={dur}>
              <TextClip overlay={clip.textOverlay} />
            </Sequence>
          );
        }

        const m = mediaMap.get(clip.mediaId);
        if (!m) return null;
        const startFrom = Math.round((clip.offset ?? 0) * fps);

        return (
          <Sequence key={clip.id} from={from} durationInFrames={dur}>
            {m.type === "video" && <VideoClip src={m.url} startFrom={startFrom} />}
            {m.type === "image" && <ImageClip src={m.url} />}
            {m.type === "audio" && <AudioClip src={m.url} startFrom={startFrom} />}
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
};
`,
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
