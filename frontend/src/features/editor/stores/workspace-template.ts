export type WorkspaceTemplateFile = {
  path: string
  content: string
  language: string
  readOnly?: boolean
};

export const DEFAULT_TEMPLATE_FILES: WorkspaceTemplateFile[] = [
  {
    path: "package.json",
    content: `{
  "name": "vodai-workspace",
  "version": "1.0.0",
  "private": true,
  "dependencies": {
    "react": "^18.3.1",
    "react-dom": "^18.3.1",
    "remotion": "^4.0.0",
    "@remotion/player": "^4.0.0",
    "@remotion/three": "^4.0.0",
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
    path: "src/Composition.tsx",
    content: `import { AbsoluteFill } from "remotion";
import "./styles/global.css";

export const Composition = () => {
  return (
    <AbsoluteFill className="composition-root flex justify-center items-center">
      <h1 className="text-white text-6xl font-bold">Hello, Remotion!</h1>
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

:root {
  --bg: #0b1020;
  --bg-soft: #121a31;
  --surface: #182342;
  --text: #e8ecf8;
  --text-muted: #9ea8c7;
  --accent: #5ab8ff;
  --accent-2: #7cf7d4;
  --border: #253157;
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
    var(--bg);
  color: var(--text);
  font-family: Inter, ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif;
  line-height: 1.5;
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
}

a {
  color: var(--accent);
  text-decoration: none;
}

a:hover {
  text-decoration: underline;
}

.panel {
  border: 1px solid var(--border);
  border-radius: 12px;
  background: linear-gradient(180deg, var(--surface), var(--bg-soft));
  box-shadow: 0 8px 30px rgba(0, 0, 0, 0.28);
}

.muted {
  color: var(--text-muted);
}

.accent {
  color: var(--accent-2);
}

.composition-root {
  background: var(--bg);
}
`,
    language: "css",
  },
];
