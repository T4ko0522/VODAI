"use client";

import type { Monaco } from "@monaco-editor/react";
// dynamic import されるので、ここで直接 @monaco-editor/react を使ってよい
import Editor from "@monaco-editor/react";
import { memo, useCallback } from "react";

import { useWorkspaceStore } from "../stores/workspace-store";

let monacoTypesInitialized = false;

const REMOTION_MODULE_DTS = `
declare module "remotion" {
  export const AbsoluteFill: any;
  export const Audio: any;
  export const Img: any;
  export const OffthreadVideo: any;
  export const Sequence: any;
  export function useVideoConfig(): any;
}
`;

const REMOTION_PLAYER_MODULE_DTS = `
declare module "@remotion/player" {
  export const Player: any;
  export type PlayerRef = any;
  export type CallbackListener<T = any> = (event: T) => void;
}
`;

const REACT_JSX_RUNTIME_MODULE_DTS = `
declare module "react/jsx-runtime" {
  export const Fragment: any;
  export function jsx(type: any, props: any, key?: any): any;
  export function jsxs(type: any, props: any, key?: any): any;
}
`;

const JSX_GLOBAL_DTS = `
declare global {
  namespace JSX {
    interface IntrinsicElements {
      [elemName: string]: any;
    }
  }
}
export {};
`;

function CodeEditorInner() {
  const activeFilePath = useWorkspaceStore(s => s.activeFilePath);
  const files = useWorkspaceStore(s => s.files);

  const file = activeFilePath ? files.get(activeFilePath) : undefined;

  const handleChange = useCallback(
    (value: string | undefined) => {
      if (activeFilePath && value !== undefined) {
        useWorkspaceStore.getState().updateFile(activeFilePath, value);
      }
    },
    [activeFilePath],
  );

  const handleBeforeMount = useCallback((monaco: Monaco) => {
    if (monacoTypesInitialized) {
      return;
    }

    monaco.languages.typescript.typescriptDefaults.setCompilerOptions({
      jsx: monaco.languages.typescript.JsxEmit.ReactJSX,
      module: monaco.languages.typescript.ModuleKind.ESNext,
      moduleResolution: monaco.languages.typescript.ModuleResolutionKind.NodeJs,
      target: monaco.languages.typescript.ScriptTarget.ES2020,
      allowSyntheticDefaultImports: true,
      esModuleInterop: true,
      allowJs: true,
      resolveJsonModule: true,
      strict: true,
      skipLibCheck: true,
    });

    monaco.languages.typescript.typescriptDefaults.addExtraLib(
      REMOTION_MODULE_DTS,
      "file:///node_modules/remotion/index.d.ts",
    );
    monaco.languages.typescript.typescriptDefaults.addExtraLib(
      REMOTION_PLAYER_MODULE_DTS,
      "file:///node_modules/@remotion/player/index.d.ts",
    );
    monaco.languages.typescript.typescriptDefaults.addExtraLib(
      REACT_JSX_RUNTIME_MODULE_DTS,
      "file:///node_modules/react/jsx-runtime.d.ts",
    );
    monaco.languages.typescript.typescriptDefaults.addExtraLib(
      JSX_GLOBAL_DTS,
      "file:///node_modules/@types/jsx-global.d.ts",
    );

    monacoTypesInitialized = true;
  }, []);

  if (!file) {
    return (
      <div className="flex flex-1 items-center justify-center bg-(--surface-1) text-(--text-muted)">
        <p className="text-sm">ファイルを選択してください</p>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col overflow-hidden bg-(--surface-1)">
      <div className="flex h-8 shrink-0 items-center border-b border-neutral-800 px-3">
        <span className="truncate text-[11px] text-(--text-secondary)">
          {file.path}
        </span>
      </div>
      <div className="min-h-0 flex-1">
        <Editor
          path={`file:///${file.path.replace(/\\/g, "/")}`}
          value={file.content}
          language={file.language}
          theme="vs-dark"
          beforeMount={handleBeforeMount}
          onChange={handleChange}
          options={{
            minimap: { enabled: false },
            fontSize: 13,
            lineNumbers: "on",
            scrollBeyondLastLine: false,
            wordWrap: "on",
            tabSize: 2,
            automaticLayout: true,
            padding: { top: 8 },
          }}
        />
      </div>
    </div>
  );
}

export const CodeEditor = memo(CodeEditorInner);
