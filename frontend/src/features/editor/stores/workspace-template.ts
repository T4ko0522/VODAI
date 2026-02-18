export type WorkspaceTemplateFile = {
  path: string
  content: string
  language: string
};

export const DEFAULT_TEMPLATE_FILES: WorkspaceTemplateFile[] = [
  {
    path: "src/Composition.tsx",
    content: `import { AbsoluteFill } from "remotion";

export const Composition = () => {
  return (
    <AbsoluteFill
      style={{
        backgroundColor: "#000",
        justifyContent: "center",
        alignItems: "center",
      }}
    >
      <h1 style={{ color: "#fff", fontSize: 60 }}>Hello, Remotion!</h1>
    </AbsoluteFill>
  );
};
`,
    language: "typescript",
  },
  {
    path: "styles/global.css",
    content: `/* Global styles */
`,
    language: "css",
  },
];
