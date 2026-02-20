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
    "typescript": "^5.5.0"
  }
}
`,
    language: "json",
    readOnly: true,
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
import styles from "./Composition.module.css";

export const Composition = () => {
  return (
    <AbsoluteFill className={styles.container}>
      <h1 className={styles.title}>Hello, Remああああotion!</h1>
    </AbsoluteFill>
  );
};
`,
    language: "typescript",
  },
  {
    path: "src/Composition.module.css",
    content: `.container {
  background-color: #000;
  display: flex;
  justify-content: center;
  align-items: center;
}

.title {
  color: #fff;
  font-size: 60px;
}
`,
    language: "css",
  },
  {
    path: "src/styles/global.css",
    content: `/* Global styles */
`,
    language: "css",
  },
];
