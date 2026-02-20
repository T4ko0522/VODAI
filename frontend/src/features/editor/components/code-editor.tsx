"use client";

import type { Monaco } from "@monaco-editor/react";
// dynamic import されるので、ここで直接 @monaco-editor/react を使ってよい
import Editor from "@monaco-editor/react";
import { Lock } from "lucide-react";
import { memo, useCallback, useMemo } from "react";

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

const CSS_MODULES_DTS = `
declare module "*.module.css" {
  const classes: { readonly [key: string]: string };
  export default classes;
}
`;

function CodeEditorInner() {
  const activeFilePath = useWorkspaceStore(s => s.activeFilePath);
  const files = useWorkspaceStore(s => s.files);

  const file = activeFilePath ? files.get(activeFilePath) : undefined;
  const isReadOnly = file?.readOnly ?? false;

  const handleChange = useCallback(
    (value: string | undefined) => {
      if (activeFilePath && value !== undefined) {
        useWorkspaceStore.getState().updateFile(activeFilePath, value);
      }
    },
    [activeFilePath],
  );

  const editorOptions = useMemo(() => ({
    minimap: { enabled: false },
    fontSize: 13,
    lineNumbers: "on" as const,
    scrollBeyondLastLine: false,
    wordWrap: "on" as const,
    tabSize: 2,
    automaticLayout: true,
    padding: { top: 8 },
    readOnly: isReadOnly,
    domReadOnly: isReadOnly,
  }), [isReadOnly]);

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
    monaco.languages.typescript.typescriptDefaults.addExtraLib(
      CSS_MODULES_DTS,
      "file:///node_modules/@types/css-modules.d.ts",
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
      <div className="flex h-8 shrink-0 items-center gap-2 border-b border-neutral-800 px-3">
        <span className="truncate text-[11px] text-(--text-secondary)">
          {file.path}
        </span>
        {isReadOnly && (
          <span className="flex shrink-0 items-center gap-1 rounded-sm bg-neutral-700/60 px-1.5 py-0.5 text-[10px] text-neutral-400">
            <Lock className="size-3" />
            読み取り専用
          </span>
        )}
      </div>
      <div className="min-h-0 flex-1">
        <Editor
          path={`file:///${file.path.replace(/\\/g, "/")}`}
          value={file.content}
          language={file.language}
          theme="vs-dark"
          beforeMount={handleBeforeMount}
          onChange={handleChange}
          options={editorOptions}
        />
      </div>
    </div>
  );
}

export const CodeEditor = memo(CodeEditorInner);
