"use client";

import type { Monaco } from "@monaco-editor/react";
// dynamic import されるので、ここで直接 @monaco-editor/react を使ってよい
import type { WorkspaceFile } from "../state/workspace-store";

import Editor from "@monaco-editor/react";
import { Image, Lock, Music, Type, Video } from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useGutterDecorations } from "../hooks/use-gutter-decorations";
import { useWorkspaceStore } from "../state/workspace-store";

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

const EXTENSION_MIME_MAP: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  bmp: "image/bmp",
  ico: "image/x-icon",
  avif: "image/avif",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  avi: "video/x-msvideo",
  mkv: "video/x-matroska",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
  flac: "audio/flac",
  aac: "audio/aac",
  m4a: "audio/mp4",
  ttf: "font/ttf",
  otf: "font/otf",
  woff: "font/woff",
  woff2: "font/woff2",
  eot: "application/vnd.ms-fontobject",
};

function inferMimeType(path: string): string {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  return EXTENSION_MIME_MAP[ext] ?? "";
}

function BinaryPreview({ file }: { file: WorkspaceFile }) {
  const fontStyleRef = useRef<HTMLStyleElement | null>(null);
  const mime = file.mimeType || inferMimeType(file.path);
  const ext = file.path.split(".").pop()?.toUpperCase() ?? "BIN";
  const fileName = file.path.split("/").pop() ?? file.path;

  const isFont = mime.startsWith("font/") || mime === "application/font-woff" || mime === "application/font-woff2"
    || /\.(?:ttf|otf|woff2?)$/i.test(file.path);

  useEffect(() => {
    if (!isFont || !file.dataUrl)
      return;
    const style = document.createElement("style");
    const familyName = `preview-${fileName.replace(/[^a-z0-9]/gi, "-")}`;
    style.textContent = `@font-face{font-family:"${familyName}";src:url("${file.dataUrl}");}`;
    document.head.appendChild(style);
    fontStyleRef.current = style;
    return () => {
      if (fontStyleRef.current) {
        document.head.removeChild(fontStyleRef.current);
        fontStyleRef.current = null;
      }
    };
  }, [isFont, file.dataUrl, fileName]);

  const fontFamily = isFont ? `"preview-${fileName.replace(/[^a-z0-9]/gi, "-")}", sans-serif` : undefined;

  let Icon = Image;
  if (mime.startsWith("video/"))
    Icon = Video;
  else if (mime.startsWith("audio/"))
    Icon = Music;
  else if (isFont)
    Icon = Type;

  return (
    <div className="flex flex-1 flex-col overflow-hidden bg-(--surface-1)">
      <div className="flex h-8 shrink-0 items-center gap-2 border-b border-neutral-800 px-3">
        <span className="truncate text-[11px] text-(--text-secondary)">
          {file.path}
        </span>
        <span className="shrink-0 rounded-sm bg-neutral-700/60 px-1.5 py-0.5 text-[10px] text-neutral-400">
          {ext}
        </span>
      </div>
      <div className="flex flex-1 flex-col items-center justify-center gap-4 overflow-auto p-6">
        {mime.startsWith("image/") && file.dataUrl && (
          // eslint-disable-next-line next/no-img-element
          <img
            src={file.dataUrl}
            alt={fileName}
            className="max-h-[60%] max-w-full rounded-lg object-contain shadow-lg"
          />
        )}
        {mime.startsWith("video/") && file.dataUrl && (
          <video
            src={file.dataUrl}
            controls
            className="max-h-[60%] max-w-full rounded-lg shadow-lg"
          />
        )}
        {mime.startsWith("audio/") && file.dataUrl && (
          <audio src={file.dataUrl} controls className="w-full max-w-md" />
        )}
        {isFont && (
          <div className="flex flex-col items-center gap-3">
            <p
              className="text-4xl text-(--text-primary)"
              style={{ fontFamily }}
            >
              The quick brown fox jumps over the lazy dog
            </p>
            <p
              className="text-2xl text-(--text-secondary)"
              style={{ fontFamily }}
            >
              あいうえお 漢字 0123456789
            </p>
          </div>
        )}
        {!file.dataUrl && (mime.startsWith("image/") || mime.startsWith("video/") || mime.startsWith("audio/")) && (
          <>
            <Icon className="size-12 text-(--text-muted)" />
            <p className="text-xs text-(--text-muted)">プレビューデータがありません</p>
          </>
        )}
        {!mime.startsWith("image/") && !mime.startsWith("video/") && !mime.startsWith("audio/") && !isFont && (
          <Icon className="size-12 text-(--text-muted)" />
        )}
        <p className="text-sm text-(--text-muted)">{fileName}</p>
      </div>
    </div>
  );
}

function CodeEditorInner() {
  const activeFilePath = useWorkspaceStore(s => s.activeFilePath);
  const files = useWorkspaceStore(s => s.files);
  const [editorInstance, setEditorInstance] = useState<unknown>(null);

  const file = activeFilePath ? files.get(activeFilePath) : undefined;
  const isReadOnly = file?.readOnly ?? false;

  useGutterDecorations(editorInstance, activeFilePath, file?.content);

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

  const handleMount = useCallback((editor: unknown) => {
    setEditorInstance(editor);
  }, []);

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

  if (file.language === "binary") {
    return <BinaryPreview file={file} />;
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
          onMount={handleMount}
          onChange={handleChange}
          options={editorOptions}
        />
      </div>
    </div>
  );
}

export const CodeEditor = memo(CodeEditorInner);
