"use client";

import type { Monaco } from "@monaco-editor/react";
// dynamic import されるので、ここで直接 @monaco-editor/react を使ってよい
import type { WorkspaceFile } from "../state/workspace-store";

import Editor from "@monaco-editor/react";
import { Image, Lock, Music, Play, Type, Video } from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useGutterDecorations } from "../hooks/use-gutter-decorations";
import { useWorkspaceStore } from "../state/workspace-store";

let monacoTypesInitialized = false;

const REMOTION_MODULE_DTS = `
declare module "remotion" {
  import * as React from "react";
  type CSSProperties = React.CSSProperties;

  export const AbsoluteFill: React.FC<React.HTMLAttributes<HTMLDivElement> & { style?: CSSProperties }>;

  export const Audio: React.FC<{
    src: string;
    volume?: number | ((frame: number) => number);
    startFrom?: number;
    endAt?: number;
    playbackRate?: number;
  }>;

  export const Img: React.FC<{
    src: string;
    style?: CSSProperties;
    className?: string;
  }>;

  export const OffthreadVideo: React.FC<{
    src: string;
    style?: CSSProperties;
    startFrom?: number;
    endAt?: number;
    volume?: number | ((frame: number) => number);
    playbackRate?: number;
    muted?: boolean;
  }>;

  export const Sequence: React.FC<{
    from?: number;
    durationInFrames?: number;
    name?: string;
    children: React.ReactNode;
  }>;

  export const Freeze: React.FC<{
    frame: number;
    children: React.ReactNode;
  }>;

  export const Composition: React.FC<{
    id: string;
    component: React.ComponentType<any>;
    durationInFrames: number;
    fps: number;
    width: number;
    height: number;
    defaultProps?: Record<string, unknown>;
  }>;

  export function registerRoot(component: React.ComponentType): void;

  export function useVideoConfig(): {
    fps: number;
    width: number;
    height: number;
    durationInFrames: number;
  };

  export function useCurrentFrame(): number;

  export function interpolate(
    input: number,
    inputRange: readonly number[],
    outputRange: readonly number[],
    options?: {
      extrapolateLeft?: "clamp" | "extend";
      extrapolateRight?: "clamp" | "extend";
    },
  ): number;
}
`;

const REMOTION_PLAYER_MODULE_DTS = `
declare module "@remotion/player" {
  import * as React from "react";

  export interface PlayerRef {
    play(): void;
    pause(): void;
    seekTo(frame: number): void;
    getCurrentFrame(): number;
    isPlaying(): boolean;
  }

  export type CallbackListener<T = Record<string, unknown>> = (event: T) => void;

  export const Player: React.ForwardRefExoticComponent<{
    component: React.ComponentType<any>;
    durationInFrames: number;
    compositionWidth: number;
    compositionHeight: number;
    fps: number;
    style?: React.CSSProperties;
    controls?: boolean;
    loop?: boolean;
    autoPlay?: boolean;
    inputProps?: Record<string, unknown>;
  } & React.RefAttributes<PlayerRef>>;
}
`;

const REACT_JSX_RUNTIME_MODULE_DTS = `
declare module "react/jsx-runtime" {
  export const Fragment: symbol;
  export function jsx(type: string | React.ComponentType, props: Record<string, unknown>, key?: string): React.ReactElement;
  export function jsxs(type: string | React.ComponentType, props: Record<string, unknown>, key?: string): React.ReactElement;
}
`;

const JSX_GLOBAL_DTS = `
declare global {
  namespace JSX {
    interface IntrinsicElements {
      [elemName: string]: React.DetailedHTMLProps<React.HTMLAttributes<HTMLElement>, HTMLElement>;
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
      <div className="flex h-8 shrink-0 items-center gap-2 border-b border-(--border-subtle) px-3">
        <span className="truncate text-xs text-(--text-secondary)">
          {file.path}
        </span>
        <span className="shrink-0 rounded-sm bg-(--surface-3)/60 px-1.5 py-0.5 text-xs text-(--text-muted)">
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

function ApplyToTimelineButton() {
  const onApplyToTimeline = useWorkspaceStore(s => s.onApplyToTimeline);
  if (!onApplyToTimeline)
    return null;
  return (
    <button
      type="button"
      onClick={onApplyToTimeline}
      className="flex items-center gap-1 rounded-sm px-2 py-0.5 text-xs text-(--text-secondary) transition-colors hover:bg-white/10 hover:text-(--text-primary)"
      title="コードの変更をプレビューに反映"
    >
      <Play className="size-3" />
      反映
    </button>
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
      <div className="flex h-8 shrink-0 items-center gap-2 border-b border-(--border-subtle) px-3">
        <span className="truncate text-xs text-(--text-secondary)">
          {file.path}
        </span>
        {isReadOnly && (
          <span className="flex shrink-0 items-center gap-1 rounded-sm bg-(--surface-3)/60 px-1.5 py-0.5 text-xs text-(--text-muted)">
            <Lock className="size-3" />
            読み取り専用
          </span>
        )}
        <div className="ml-auto">
          <ApplyToTimelineButton />
        </div>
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
