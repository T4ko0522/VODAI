"use client";

import type { TimelineClip, Track } from "../../../types";
import {
  ChevronRight,
  Download,
  FileCode2,
  FilePlus2,
  Folder,
  FolderOpen,
  FolderPlus,
  Image,
  Loader2,
  Lock,
  Music,
  Pencil,
  Trash2,
  Type,
  Upload,
  Video,
} from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { PanelHeader } from "../../panels/primitives/panel-primitives";
import { useWorkspaceStore } from "../state/workspace-store";

type PanelFilesProps = {
  tracks: Track[]
  clips: TimelineClip[]
  media: unknown[]
  mediaMap: Record<string, unknown>
  selectedClipIds: string[]
  onClose: () => void
  onSelectClips: (ids: string[]) => void
  onInstall: () => void
  isInstalling: boolean
};

type ExplorerRowProps = {
  id: string
  label: string
  secondary?: string
  icon: React.ComponentType<{ className?: string }>
  isFolder: boolean
  isOpen?: boolean
  depth: number
  isSelected: boolean
  readOnly?: boolean
  onToggle?: () => void
  onSelect?: () => void
  draggable?: boolean
  isDropTarget?: boolean
  onDragStart?: (e: React.DragEvent) => void
  onDragEnd?: () => void
  onDragOver?: (e: React.DragEvent) => void
  onDrop?: (e: React.DragEvent) => void
  /** ファイル名の右隣に表示するアクション */
  actionSlot?: React.ReactNode
};

type WorkspaceNode = {
  kind: "dir" | "file"
  path: string
  name: string
  language?: string
  readOnly?: boolean
  mimeType?: string
  children?: WorkspaceNode[]
};

function normalizePath(path: string): string {
  return path
    .replace(/\\/g, "/")
    .replace(/^\.?\//, "")
    .replace(/\/+/g, "/")
    .replace(/\/$/, "")
    .trim();
}

const FONT_EXTENSIONS = new Set(["ttf", "otf", "woff", "woff2", "eot"]);

/**
 * ファイルの MIME タイプと拡張子からアセットタイプを判定する。
 * null の場合はテキストファイルとして従来通り処理する。
 */
function classifyAssetType(file: File): "media" | "audio" | "fonts" | null {
  if (file.type.startsWith("image/") || file.type.startsWith("video/"))
    return "media";
  if (file.type.startsWith("audio/"))
    return "audio";
  const ext = file.name.split(".").pop()?.toLowerCase();
  if (ext && FONT_EXTENSIONS.has(ext))
    return "fonts";
  return null;
}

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

function binaryFileIcon(mimeType?: string, filePath?: string): React.ComponentType<{ className?: string }> {
  const mime = mimeType || (filePath ? EXTENSION_MIME_MAP[filePath.split(".").pop()?.toLowerCase() ?? ""] : undefined);
  if (!mime)
    return FileCode2;
  if (mime.startsWith("image/"))
    return Image;
  if (mime.startsWith("video/"))
    return Video;
  if (mime.startsWith("audio/"))
    return Music;
  if (mime.startsWith("font/") || mime === "application/font-woff" || mime === "application/font-woff2" || mime === "application/vnd.ms-fontobject")
    return Type;
  return FileCode2;
}

function basename(path: string): string {
  const normalized = normalizePath(path);
  const idx = normalized.lastIndexOf("/");
  return idx >= 0 ? normalized.slice(idx + 1) : normalized;
}

function dirname(path: string): string {
  const normalized = normalizePath(path);
  const idx = normalized.lastIndexOf("/");
  return idx > 0 ? normalized.slice(0, idx) : "";
}

type EntryFile = {
  file: (cb: (file: File) => void, err?: (error: unknown) => void) => void
};

type EntryDirectory = {
  createReader: () => {
    readEntries: (cb: (entries: FileSystemEntry[]) => void, err?: (error: unknown) => void) => void
  }
};

type WebkitEntry = FileSystemEntry & Partial<EntryFile> & Partial<EntryDirectory>;

type InputDialogMode = "move";

type InlineCreateState = { type: "file" | "dir", parentPath: string };

type InlineRenameState = { path: string, type: "file" | "dir" };

const ExplorerRow = memo(({
  id: _id,
  label,
  secondary,
  icon: Icon,
  isFolder,
  isOpen,
  depth,
  isSelected,
  readOnly = false,
  onToggle,
  onSelect,
  draggable = false,
  isDropTarget = false,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDrop,
  actionSlot,
}: ExplorerRowProps) => {
  const hasChildren = isFolder && onToggle != null;
  const handleClick = useCallback(() => {
    onSelect?.();
    if (hasChildren) {
      onToggle?.();
    }
  }, [hasChildren, onSelect, onToggle]);

  const FolderIcon
    = isOpen
      ? FolderOpen
      : Folder;

  return (
    <div
      role="treeitem"
      aria-expanded={isFolder ? isOpen : undefined}
      aria-selected={isSelected}
      className={cn(
        "group flex cursor-pointer items-center gap-2 rounded-sm py-1.5 pr-2 text-left transition-colors",
        "hover:bg-(--hover-overlay)",
        isSelected && "bg-(--active-overlay) text-(--text-primary)",
        !isSelected && "text-(--text-secondary)",
        isDropTarget && "bg-(--accent-primary)/15 ring-1 ring-(--accent-primary)",
        readOnly && !isSelected && "opacity-75",
      )}
      style={{ paddingLeft: 8 + depth * 14 }}
      onClick={handleClick}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      <span className="flex size-4 shrink-0 items-center justify-center">
        {hasChildren
          ? (
              <button
                type="button"
                className="flex size-4 items-center justify-center rounded-sm hover:bg-(--surface-2)"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggle?.();
                }}
                aria-label={isOpen ? "閉じる" : "開く"}
              >
                <ChevronRight
                  className={cn(
                    "size-3.5 text-(--text-muted) transition-transform",
                    isOpen && "rotate-90",
                  )}
                />
              </button>
            )
          : (
              <span className="flex size-4 items-center justify-center" aria-hidden />
            )}
      </span>
      <span className="flex shrink-0 items-center text-(--text-muted)">
        {isFolder
          ? (
              <FolderIcon className="size-4" />
            )
          : (
              <Icon className="size-4" />
            )}
      </span>
      <span className="min-w-0 flex-1 truncate text-[12px] font-medium" title={label}>
        {label}
      </span>
      {actionSlot}
      {readOnly && (
        <Lock className="size-3 shrink-0 text-(--text-muted)" />
      )}
      {secondary != null && (
        <span className="shrink-0 truncate text-[10px] text-(--text-muted)" title={secondary}>
          {secondary}
        </span>
      )}
    </div>
  );
});

ExplorerRow.displayName = "ExplorerRow";

type InlineCreateRowProps = {
  type: "file" | "dir"
  depth: number
  defaultName: string
  onCommit: (name: string) => void
  onCancel: () => void
};

const InlineCreateRow = memo(({ type, depth, defaultName, onCommit, onCancel }: InlineCreateRowProps) => {
  const [value, setValue] = useState(defaultName);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter") {
        e.preventDefault();
        const normalized = normalizePath(value);
        if (normalized)
          onCommit(normalized);
      }
      else if (e.key === "Escape") {
        e.preventDefault();
        onCancel();
      }
    },
    [onCancel, onCommit, value],
  );

  const handleBlur = useCallback(() => {
    const normalized = normalizePath(value);
    if (normalized)
      onCommit(normalized);
    else onCancel();
  }, [onCancel, onCommit, value]);

  const Icon = type === "dir" ? Folder : FileCode2;
  return (
    <div
      className="flex items-center gap-2 rounded-sm py-1 pr-2 text-[12px]"
      style={{ paddingLeft: 8 + depth * 14 }}
    >
      <span className="flex size-4 shrink-0" aria-hidden />
      <span className="flex shrink-0 items-center text-(--text-muted)">
        <Icon className="size-4" />
      </span>
      <input
        ref={inputRef}
        type="text"
        value={value}
        onChange={e => setValue(e.target.value)}
        onKeyDown={handleKeyDown}
        onBlur={handleBlur}
        className="min-w-0 flex-1 rounded-sm border border-(--accent-primary) bg-(--surface-2) px-1.5 py-0.5 text-[12px] font-medium outline-none"
        placeholder={type === "dir" ? "フォルダ名" : "ファイル名"}
      />
    </div>
  );
});
InlineCreateRow.displayName = "InlineCreateRow";

type InlineRenameRowProps = {
  type: "file" | "dir"
  depth: number
  initialName: string
  onCommit: (newName: string) => void
  onCancel: () => void
};

const InlineRenameRow = memo(({ type, depth, initialName, onCommit, onCancel }: InlineRenameRowProps) => {
  const [value, setValue] = useState(initialName);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter") {
        e.preventDefault();
        const normalized = normalizePath(value);
        if (normalized) {
          onCommit(normalized);
        }
      }
      else if (e.key === "Escape") {
        e.preventDefault();
        onCancel();
      }
    },
    [onCancel, onCommit, value],
  );

  const handleBlur = useCallback(() => {
    const normalized = normalizePath(value);
    if (normalized) {
      onCommit(normalized);
    }
    else {
      onCancel();
    }
  }, [onCancel, onCommit, value]);

  const Icon = type === "dir" ? Folder : FileCode2;
  return (
    <div
      className="flex items-center gap-2 rounded-sm py-1 pr-2 text-[12px]"
      style={{ paddingLeft: 8 + depth * 14 }}
    >
      <span className="flex size-4 shrink-0" aria-hidden />
      <span className="flex shrink-0 items-center text-(--text-muted)">
        <Icon className="size-4" />
      </span>
      <input
        ref={inputRef}
        type="text"
        value={value}
        onChange={e => setValue(e.target.value)}
        onKeyDown={handleKeyDown}
        onBlur={handleBlur}
        className="min-w-0 flex-1 rounded-sm border border-(--accent-primary) bg-(--surface-2) px-1.5 py-0.5 text-[12px] font-medium outline-none"
        placeholder={type === "dir" ? "フォルダ名" : "ファイル名"}
      />
    </div>
  );
});
InlineRenameRow.displayName = "InlineRenameRow";

function PanelFilesInner({
  tracks: _tracks,
  clips: _clips,
  media: _media,
  mediaMap: _mediaMap,
  selectedClipIds: _selectedClipIds,
  onClose,
  onSelectClips: _onSelectClips,
  onInstall,
  isInstalling,
}: PanelFilesProps) {
  const {
    files,
    directories,
    activeFilePath,
    hydrationState,
    setActiveFile,
    createFile,
    createBinaryFile,
    deleteFile,
    renameFile,
    createDirectory,
    deleteDirectory,
    renameDirectory,
    movePath,
  } = useWorkspaceStore();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [selectedWorkspacePath, setSelectedWorkspacePath] = useState<string | null>(null);
  const [selectedWorkspaceType, setSelectedWorkspaceType] = useState<"file" | "dir" | null>(null);
  const [draggingWorkspacePath, setDraggingWorkspacePath] = useState<string | null>(null);
  const [draggingWorkspaceType, setDraggingWorkspaceType] = useState<"file" | "dir" | null>(null);
  const [dropTargetDir, setDropTargetDir] = useState<string | null>(null);
  const [inlineCreate, setInlineCreate] = useState<InlineCreateState | null>(null);
  const [inlineRename, setInlineRename] = useState<InlineRenameState | null>(null);
  const [inputDialogMode, setInputDialogMode] = useState<InputDialogMode | null>(null);
  const [inputDialogTitle, setInputDialogTitle] = useState("");
  const [inputDialogValue, setInputDialogValue] = useState("");
  const [inputDialogSourcePath, setInputDialogSourcePath] = useState<string | null>(null);
  const [inputDialogSourceType, setInputDialogSourceType] = useState<"file" | "dir" | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ path: string, type: "file" | "dir" } | null>(null);

  const effectiveSelectedPath = activeFilePath ?? selectedWorkspacePath;
  const effectiveSelectedType = activeFilePath ? "file" as const : selectedWorkspaceType;

  const selectedFileIsReadOnly = useMemo(() => {
    if (!effectiveSelectedPath || effectiveSelectedType !== "file")
      return false;
    const file = files.get(effectiveSelectedPath);
    return file?.readOnly ?? false;
  }, [files, effectiveSelectedPath, effectiveSelectedType]);

  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    const el = folderInputRef.current as (HTMLInputElement & { webkitdirectory?: boolean, directory?: boolean }) | null;
    if (!el)
      return;
    el.webkitdirectory = true;
    el.directory = true;
  }, []);

  const toggle = useCallback((id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      }
      else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const expandPathAncestors = useCallback((path: string) => {
    const normalized = normalizePath(path);
    const parts = normalized.split("/");
    setExpanded((prev) => {
      const next = new Set(prev);
      let current = "";
      for (let i = 0; i < parts.length; i++) {
        current = current ? `${current}/${parts[i]}` : parts[i];
        next.add(`dir:${current}`);
      }
      return next;
    });
  }, []);

  const getBaseDirectory = useCallback(() => {
    if (activeFilePath)
      return dirname(activeFilePath);
    if (!selectedWorkspacePath || !selectedWorkspaceType)
      return "";
    if (selectedWorkspaceType === "dir")
      return selectedWorkspacePath;
    return dirname(selectedWorkspacePath);
  }, [activeFilePath, selectedWorkspacePath, selectedWorkspaceType]);

  const importFileEntries = useCallback(
    (entries: Array<{ file: File, relativePath?: string }>, targetDir?: string) => {
      if (entries.length === 0)
        return;
      const baseDir = normalizePath(targetDir ?? getBaseDirectory());

      for (const { file, relativePath } of entries) {
        const assetType = classifyAssetType(file);

        if (assetType) {
          // バイナリファイル → public/{type}/{filename} に自動配置
          const reader = new FileReader();
          reader.onload = () => {
            const dataUrl = reader.result as string;
            const path = normalizePath(`public/${assetType}/${file.name}`);
            if (!path)
              return;
            createBinaryFile(path, dataUrl, file.type);
            setActiveFile(path);
            setSelectedWorkspacePath(path);
            setSelectedWorkspaceType("file");
            expandPathAncestors(path);
          };
          reader.onerror = () => {
            console.error(`ファイルの読み込みに失敗しました: ${file.name}`, reader.error);
          };
          reader.readAsDataURL(file);
        }
        else {
          // テキストファイル → 従来通り
          const reader = new FileReader();
          reader.onload = () => {
            const content = reader.result as string;
            const sourcePath = relativePath && relativePath.length > 0
              ? normalizePath(relativePath)
              : file.name;
            const rawPath = baseDir ? `${baseDir}/${sourcePath}` : sourcePath;
            const path = normalizePath(rawPath);
            if (!path)
              return;
            createFile(path, content);
            setActiveFile(path);
            setSelectedWorkspacePath(path);
            setSelectedWorkspaceType("file");
            expandPathAncestors(path);
          };
          reader.onerror = () => {
            console.error(`ファイルの読み込みに失敗しました: ${file.name}`, reader.error);
          };
          reader.readAsText(file);
        }
      }
    },
    [createBinaryFile, createFile, expandPathAncestors, getBaseDirectory, setActiveFile],
  );

  const readDirectoryEntries = useCallback((entry: WebkitEntry): Promise<WebkitEntry[]> => {
    return new Promise((resolve) => {
      if (!entry.isDirectory || !entry.createReader) {
        resolve([]);
        return;
      }
      const reader = entry.createReader();
      const entries: WebkitEntry[] = [];

      const readChunk = () => {
        reader.readEntries(
          (chunk) => {
            if (!chunk || chunk.length === 0) {
              resolve(entries);
              return;
            }
            entries.push(...chunk);
            readChunk();
          },
          () => resolve(entries),
        );
      };
      readChunk();
    });
  }, []);

  const collectEntryFiles = useCallback(async (entry: WebkitEntry, parent = ""): Promise<Array<{ file: File, relativePath: string }>> => {
    const entryPath = parent ? `${parent}/${entry.name}` : entry.name;

    if (entry.isFile) {
      const fileEntry = entry as WebkitEntry & EntryFile;
      if (!fileEntry.file)
        return [];
      const file = await new Promise<File | null>((resolve) => {
        fileEntry.file(
          f => resolve(f),
          () => resolve(null),
        );
      });
      if (!file)
        return [];
      return [{ file, relativePath: normalizePath(entryPath) }];
    }

    if (entry.isDirectory) {
      const children = await readDirectoryEntries(entry as WebkitEntry & EntryDirectory);
      const nested = await Promise.all(children.map(child => collectEntryFiles(child, entryPath)));
      return nested.flat();
    }

    return [];
  }, [readDirectoryEntries]);

  const importFromDataTransfer = useCallback(async (dt: DataTransfer, targetDir?: string) => {
    const items = Array.from(dt.items || []);
    if (items.length === 0) {
      importFileEntries(
        Array.from(dt.files).map(file => ({ file, relativePath: (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name })),
        targetDir,
      );
      return;
    }

    const webkitEntries = items
      .map(item => item.webkitGetAsEntry?.())
      .filter((entry): entry is WebkitEntry => entry != null);

    if (webkitEntries.length === 0) {
      importFileEntries(
        Array.from(dt.files).map(file => ({ file, relativePath: (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name })),
        targetDir,
      );
      return;
    }

    const nested = await Promise.all(webkitEntries.map(entry => collectEntryFiles(entry)));
    importFileEntries(nested.flat(), targetDir);
  }, [collectEntryFiles, importFileEntries]);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    if (e.currentTarget.contains(e.relatedTarget as Node))
      return;
    setIsDragOver(false);
  }, []);

  const handleFileInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      if (e.target.files && e.target.files.length > 0) {
        const entries = Array.from(e.target.files).map((file) => {
          const withRel = file as File & { webkitRelativePath?: string };
          return {
            file,
            relativePath: withRel.webkitRelativePath && withRel.webkitRelativePath.length > 0
              ? withRel.webkitRelativePath
              : file.name,
          };
        });
        importFileEntries(entries);
      }
      e.target.value = "";
    },
    [importFileEntries],
  );

  const handleFolderInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      if (e.target.files && e.target.files.length > 0) {
        const entries = Array.from(e.target.files).map((file) => {
          const withRel = file as File & { webkitRelativePath?: string };
          return {
            file,
            relativePath: withRel.webkitRelativePath && withRel.webkitRelativePath.length > 0
              ? withRel.webkitRelativePath
              : file.name,
          };
        });
        importFileEntries(entries);
      }
      e.target.value = "";
    },
    [importFileEntries],
  );

  const moveIntoDirectory = useCallback((sourcePath: string, sourceType: "file" | "dir", targetDir: string) => {
    const sourceName = basename(sourcePath);
    const targetPath = targetDir ? `${targetDir}/${sourceName}` : sourceName;
    const normalizedTarget = normalizePath(targetPath);
    if (!normalizedTarget || normalizedTarget === sourcePath)
      return;
    if (sourceType === "dir" && normalizedTarget.startsWith(`${sourcePath}/`))
      return;

    movePath(sourcePath, normalizedTarget);
    setSelectedWorkspacePath(normalizedTarget);
    setSelectedWorkspaceType(sourceType);
    if (sourceType === "file") {
      setActiveFile(normalizedTarget);
    }
    expandPathAncestors(normalizedTarget);
  }, [expandPathAncestors, movePath, setActiveFile]);

  const handleWorkspaceDragStart = useCallback((e: React.DragEvent, path: string, type: "file" | "dir") => {
    e.stopPropagation();
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("application/x-vodai-workspace-path", path);
    e.dataTransfer.setData("application/x-vodai-workspace-type", type);
    setDraggingWorkspacePath(path);
    setDraggingWorkspaceType(type);
  }, []);

  const clearWorkspaceDragState = useCallback(() => {
    setDraggingWorkspacePath(null);
    setDraggingWorkspaceType(null);
    setDropTargetDir(null);
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setIsDragOver(false);
      setDropTargetDir(null);
      if (e.dataTransfer.types.includes("application/x-vodai-workspace-path")) {
        const sourcePath = e.dataTransfer.getData("application/x-vodai-workspace-path") || draggingWorkspacePath;
        const sourceType = (e.dataTransfer.getData("application/x-vodai-workspace-type") as "file" | "dir") || draggingWorkspaceType;
        if (sourcePath && sourceType) {
          if (sourceType === "file") {
            const sourceFile = files.get(sourcePath);
            if (!sourceFile?.readOnly) {
              moveIntoDirectory(sourcePath, sourceType, "");
            }
          }
          else {
            moveIntoDirectory(sourcePath, sourceType, "");
          }
        }
        clearWorkspaceDragState();
        return;
      }
      if (e.dataTransfer.files.length > 0) {
        void importFromDataTransfer(e.dataTransfer, "");
      }
    },
    [clearWorkspaceDragState, draggingWorkspacePath, draggingWorkspaceType, files, importFromDataTransfer, moveIntoDirectory],
  );

  const handleDragOver = useCallback((e: React.DragEvent) => {
    if (e.dataTransfer.types.includes("application/x-vodai-workspace-path")) {
      e.preventDefault();
      setDropTargetDir("");
      return;
    }
    e.preventDefault();
    setIsDragOver(true);
  }, []);

  const handleWorkspaceDragOverDir = useCallback((e: React.DragEvent, dirPath: string) => {
    const isInternal = e.dataTransfer.types.includes("application/x-vodai-workspace-path");
    const hasExternalFiles = e.dataTransfer.types.includes("Files") || (e.dataTransfer.files && e.dataTransfer.files.length > 0);
    if (!isInternal && !hasExternalFiles)
      return;
    e.preventDefault();
    e.stopPropagation();
    setDropTargetDir(dirPath);
  }, []);

  const handleWorkspaceDropOnDir = useCallback((e: React.DragEvent, dirPath: string) => {
    e.preventDefault();
    e.stopPropagation();

    if (!e.dataTransfer.types.includes("application/x-vodai-workspace-path")) {
      setIsDragOver(false);
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        void importFromDataTransfer(e.dataTransfer, dirPath);
      }
      clearWorkspaceDragState();
      return;
    }

    const sourcePath = e.dataTransfer.getData("application/x-vodai-workspace-path") || draggingWorkspacePath;
    const sourceType = (e.dataTransfer.getData("application/x-vodai-workspace-type") as "file" | "dir") || draggingWorkspaceType;
    if (!sourcePath || !sourceType) {
      clearWorkspaceDragState();
      return;
    }
    if (sourceType === "file") {
      const sourceFile = files.get(sourcePath);
      if (sourceFile?.readOnly) {
        clearWorkspaceDragState();
        return;
      }
    }
    moveIntoDirectory(sourcePath, sourceType, dirPath);
    clearWorkspaceDragState();
  }, [clearWorkspaceDragState, draggingWorkspacePath, draggingWorkspaceType, files, importFromDataTransfer, moveIntoDirectory]);

  const workspaceTree = useMemo(() => {
    const dirSet = new Set<string>(directories);
    for (const filePath of files.keys()) {
      const normalized = normalizePath(filePath);
      const parts = normalized.split("/");
      for (let i = 1; i < parts.length; i++) {
        dirSet.add(parts.slice(0, i).join("/"));
      }
    }

    const root: WorkspaceNode = {
      kind: "dir",
      path: "",
      name: "root",
      children: [],
    };
    const dirMap = new Map<string, WorkspaceNode>([["", root]]);

    const ensureDir = (path: string) => {
      const normalized = normalizePath(path);
      if (!normalized)
        return root;
      const found = dirMap.get(normalized);
      if (found)
        return found;
      const parentPath = dirname(normalized);
      const parent = ensureDir(parentPath);
      const node: WorkspaceNode = {
        kind: "dir",
        path: normalized,
        name: basename(normalized),
        children: [],
      };
      parent.children!.push(node);
      dirMap.set(normalized, node);
      return node;
    };

    for (const dirPath of dirSet) {
      ensureDir(dirPath);
    }
    for (const [filePath, file] of files.entries()) {
      const normalized = normalizePath(filePath);
      const parent = ensureDir(dirname(normalized));
      const node: WorkspaceNode = {
        kind: "file",
        path: normalized,
        name: basename(normalized),
        language: file.language,
      };
      if (file.readOnly) {
        node.readOnly = true;
      }
      if (file.mimeType) {
        node.mimeType = file.mimeType;
      }
      parent.children!.push(node);
    }

    const sortNodes = (nodes: WorkspaceNode[]) => {
      nodes.sort((a, b) => {
        if (a.kind !== b.kind) {
          return a.kind === "dir" ? -1 : 1;
        }
        return a.name.localeCompare(b.name);
      });
      for (const node of nodes) {
        if (node.children) {
          sortNodes(node.children);
        }
      }
    };

    sortNodes(root.children!);
    return root.children || [];
  }, [directories, files]);

  const closeInputDialog = useCallback(() => {
    setInputDialogMode(null);
    setInputDialogTitle("");
    setInputDialogValue("");
    setInputDialogSourcePath(null);
    setInputDialogSourceType(null);
  }, []);

  const submitInputDialog = useCallback(() => {
    if (!inputDialogMode)
      return;
    const normalizedInput = normalizePath(inputDialogValue);
    if (!normalizedInput) {
      closeInputDialog();
      return;
    }

    if (!inputDialogSourcePath || !inputDialogSourceType) {
      closeInputDialog();
      return;
    }

    if (normalizedInput === inputDialogSourcePath) {
      closeInputDialog();
      return;
    }
    movePath(inputDialogSourcePath, normalizedInput);
    if (inputDialogSourceType === "file") {
      setActiveFile(normalizedInput);
    }
    setSelectedWorkspacePath(normalizedInput);
    expandPathAncestors(normalizedInput);
    closeInputDialog();
  }, [
    closeInputDialog,
    expandPathAncestors,
    inputDialogMode,
    inputDialogSourcePath,
    inputDialogSourceType,
    inputDialogValue,
    movePath,
    setActiveFile,
  ]);

  const handleCreateDirectory = useCallback(() => {
    const parentPath = getBaseDirectory();
    setInlineCreate({ type: "dir", parentPath });
    if (parentPath)
      expandPathAncestors(parentPath);
  }, [expandPathAncestors, getBaseDirectory]);

  const handleCreateFile = useCallback(() => {
    const parentPath = getBaseDirectory();
    setInlineCreate({ type: "file", parentPath });
    if (parentPath)
      expandPathAncestors(parentPath);
  }, [expandPathAncestors, getBaseDirectory]);

  const handleInlineCreateCommit = useCallback(
    (name: string) => {
      if (!inlineCreate)
        return;
      const path = inlineCreate.parentPath ? `${inlineCreate.parentPath}/${name}` : name;
      const normalized = normalizePath(path);
      if (!normalized) {
        setInlineCreate(null);
        return;
      }
      if (inlineCreate.type === "dir") {
        createDirectory(normalized);
        setSelectedWorkspacePath(normalized);
        setSelectedWorkspaceType("dir");
      }
      else {
        createFile(normalized, "");
        setActiveFile(normalized);
        setSelectedWorkspacePath(normalized);
        setSelectedWorkspaceType("file");
      }
      expandPathAncestors(normalized);
      setInlineCreate(null);
    },
    [createDirectory, createFile, expandPathAncestors, inlineCreate, setActiveFile],
  );

  const handleInlineCreateCancel = useCallback(() => {
    setInlineCreate(null);
  }, []);

  const handleRename = useCallback(() => {
    if (!effectiveSelectedPath || !effectiveSelectedType)
      return;
    setInlineRename({ path: effectiveSelectedPath, type: effectiveSelectedType });
  }, [effectiveSelectedPath, effectiveSelectedType]);

  const handleInlineRenameCommit = useCallback(
    (newName: string) => {
      if (!inlineRename) {
        return;
      }
      const parent = dirname(inlineRename.path);
      const target = parent ? `${parent}/${newName}` : newName;
      const normalizedTarget = normalizePath(target);
      if (!normalizedTarget || normalizedTarget === inlineRename.path) {
        setInlineRename(null);
        return;
      }
      if (inlineRename.type === "file") {
        renameFile(inlineRename.path, normalizedTarget);
        setActiveFile(normalizedTarget);
        setSelectedWorkspaceType("file");
      }
      else {
        renameDirectory(inlineRename.path, normalizedTarget);
        setSelectedWorkspaceType("dir");
      }
      setSelectedWorkspacePath(normalizedTarget);
      expandPathAncestors(normalizedTarget);
      setInlineRename(null);
    },
    [expandPathAncestors, inlineRename, renameDirectory, renameFile, setActiveFile],
  );

  const handleInlineRenameCancel = useCallback(() => {
    setInlineRename(null);
  }, []);

  const handleDelete = useCallback(() => {
    if (!effectiveSelectedPath || !effectiveSelectedType)
      return;
    setDeleteTarget({ path: effectiveSelectedPath, type: effectiveSelectedType });
  }, [effectiveSelectedPath, effectiveSelectedType]);

  const confirmDelete = useCallback(() => {
    if (!deleteTarget)
      return;
    if (deleteTarget.type === "file") {
      deleteFile(deleteTarget.path);
      if (activeFilePath === deleteTarget.path) {
        setActiveFile(null);
      }
    }
    else {
      deleteDirectory(deleteTarget.path);
      if (activeFilePath && activeFilePath.startsWith(`${deleteTarget.path}/`)) {
        setActiveFile(null);
      }
    }
    setSelectedWorkspacePath(null);
    setSelectedWorkspaceType(null);
    setDeleteTarget(null);
  }, [activeFilePath, deleteDirectory, deleteFile, deleteTarget, setActiveFile]);

  const renderWorkspaceNodes = useCallback((nodes: WorkspaceNode[], depth: number): React.ReactNode => {
    return nodes.map((node) => {
      if (node.kind === "dir") {
        const expandId = `dir:${node.path}`;
        const isOpen = expanded.has(expandId);
        const isSelected = effectiveSelectedType === "dir" && effectiveSelectedPath === node.path;
        const isDropTarget = dropTargetDir === node.path;
        const isRenaming = inlineRename?.path === node.path;
        return (
          <div key={`dir:${node.path}`}>
            {isRenaming
              ? (
                  <InlineRenameRow
                    type="dir"
                    depth={depth}
                    initialName={node.name}
                    onCommit={handleInlineRenameCommit}
                    onCancel={handleInlineRenameCancel}
                  />
                )
              : (
                  <ExplorerRow
                    id={`dir:${node.path}`}
                    label={node.name}
                    secondary={node.children ? `${node.children.length}` : "0"}
                    icon={Folder}
                    isFolder={true}
                    isOpen={isOpen}
                    depth={depth}
                    isSelected={isSelected}
                    isDropTarget={isDropTarget}
                    onToggle={() => toggle(expandId)}
                    onSelect={() => {
                      setSelectedWorkspacePath(node.path);
                      setSelectedWorkspaceType("dir");
                    }}
                    draggable={true}
                    onDragStart={e => handleWorkspaceDragStart(e, node.path, "dir")}
                    onDragEnd={clearWorkspaceDragState}
                    onDragOver={e => handleWorkspaceDragOverDir(e, node.path)}
                    onDrop={e => handleWorkspaceDropOnDir(e, node.path)}
                  />
                )}
            {isOpen && node.children && (
              <>
                {renderWorkspaceNodes(node.children, depth + 1)}
                {inlineCreate?.parentPath === node.path && (
                  <InlineCreateRow
                    type={inlineCreate.type}
                    depth={depth + 1}
                    defaultName={inlineCreate.type === "dir" ? "new-folder" : "new-file.tsx"}
                    onCommit={handleInlineCreateCommit}
                    onCancel={handleInlineCreateCancel}
                  />
                )}
              </>
            )}
          </div>
        );
      }

      const isSelected = effectiveSelectedType === "file" && effectiveSelectedPath === node.path;
      const fileDropDir = dirname(node.path);
      const isFileDropTarget = dropTargetDir === fileDropDir;
      const isNodeReadOnly = node.readOnly === true;
      const isRenaming = inlineRename?.path === node.path;
      if (isRenaming) {
        return (
          <InlineRenameRow
            key={`file:${node.path}`}
            type="file"
            depth={depth}
            initialName={node.name}
            onCommit={handleInlineRenameCommit}
            onCancel={handleInlineRenameCancel}
          />
        );
      }
      const isPackageJson = node.path === "package.json";
      const isBinary = node.language === "binary";
      const fileIcon = isBinary ? binaryFileIcon(node.mimeType, node.path) : FileCode2;
      const fileSecondary = isBinary
        ? (node.name.split(".").pop()?.toUpperCase() ?? "BIN")
        : node.language?.toUpperCase();
      return (
        <ExplorerRow
          key={`file:${node.path}`}
          id={`file:${node.path}`}
          label={node.name}
          secondary={fileSecondary}
          icon={fileIcon}
          isFolder={false}
          depth={depth}
          isSelected={isSelected || activeFilePath === node.path}
          readOnly={isNodeReadOnly}
          isDropTarget={isFileDropTarget}
          draggable={!isNodeReadOnly}
          onSelect={() => {
            setActiveFile(node.path);
            setSelectedWorkspacePath(node.path);
            setSelectedWorkspaceType("file");
          }}
          onDragStart={isNodeReadOnly ? undefined : e => handleWorkspaceDragStart(e, node.path, "file")}
          onDragEnd={clearWorkspaceDragState}
          onDragOver={e => handleWorkspaceDragOverDir(e, fileDropDir)}
          onDrop={e => handleWorkspaceDropOnDir(e, fileDropDir)}
          actionSlot={isPackageJson
            ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onInstall();
                  }}
                  disabled={isInstalling}
                  className="flex shrink-0 items-center gap-1 rounded-sm px-1.5 py-0.5 text-[10px] font-medium text-(--text-secondary) opacity-0 transition-all group-hover:opacity-100 hover:bg-(--hover-overlay) hover:text-(--text-primary) disabled:opacity-40"
                  aria-label="依存パッケージをインストール"
                >
                  {isInstalling
                    ? <Loader2 className="size-3 animate-spin" />
                    : <Download className="size-3" />}
                  {isInstalling ? "..." : "Install"}
                </button>
              )
            : undefined}
        />
      );
    });
  }, [activeFilePath, clearWorkspaceDragState, dropTargetDir, effectiveSelectedPath, effectiveSelectedType, expanded, handleInlineCreateCancel, handleInlineCreateCommit, handleInlineRenameCancel, handleInlineRenameCommit, handleWorkspaceDragOverDir, handleWorkspaceDragStart, handleWorkspaceDropOnDir, inlineCreate, inlineRename, isInstalling, onInstall, setActiveFile, toggle]);

  if (hydrationState === "idle" || hydrationState === "loading") {
    return (
      <div className="flex h-full flex-col bg-(--surface-0)">
        <PanelHeader title="ファイル" onClose={onClose} />
        <div className="flex flex-1 items-center justify-center">
          <Loader2 className="size-5 animate-spin text-(--text-muted)" />
        </div>
      </div>
    );
  }

  return (
    <div
      className="relative flex h-full flex-col bg-(--surface-0)"
      onDrop={handleDrop}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
    >
      <PanelHeader title="ファイル" onClose={onClose}>
        <button
          type="button"
          className="cursor-pointer rounded-sm p-1.5 text-(--text-secondary) transition-colors hover:bg-(--hover-overlay) hover:text-(--text-primary)"
          onClick={() => folderInputRef.current?.click()}
          aria-label="フォルダを追加"
          title="フォルダを追加"
        >
          <FolderPlus className="size-4" />
        </button>
        <button
          type="button"
          className="cursor-pointer rounded-sm p-1.5 text-(--text-secondary) transition-colors hover:bg-(--hover-overlay) hover:text-(--text-primary)"
          onClick={() => fileInputRef.current?.click()}
          aria-label="ファイルを追加"
        >
          <Upload className="size-4" />
        </button>
      </PanelHeader>

      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={handleFileInputChange}
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={handleFolderInputChange}
      />

      {isDragOver && (
        <div className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center rounded-lg border-2 border-dashed border-(--accent-primary) bg-(--accent-primary)/10">
          <div className="flex flex-col items-center gap-2 text-(--accent-text)">
            <Upload className="size-8" />
            <span className="text-xs font-medium">ファイルをドロップ</span>
          </div>
        </div>
      )}

      <div className="flex items-center gap-1 border-b border-(--border-default) px-2 py-1.5">
        <button
          type="button"
          className="rounded-sm p-1 text-(--text-secondary) hover:bg-(--hover-overlay) hover:text-(--text-primary)"
          onClick={handleCreateDirectory}
          title="ディレクトリ作成"
        >
          <FolderPlus className="size-4" />
        </button>
        <button
          type="button"
          className="rounded-sm p-1 text-(--text-secondary) hover:bg-(--hover-overlay) hover:text-(--text-primary)"
          onClick={handleCreateFile}
          title="ファイル作成"
        >
          <FilePlus2 className="size-4" />
        </button>
        <button
          type="button"
          className="rounded-sm p-1 text-(--text-secondary) hover:bg-(--hover-overlay) hover:text-(--text-primary) disabled:cursor-not-allowed disabled:opacity-50"
          onClick={handleRename}
          disabled={!effectiveSelectedPath || selectedFileIsReadOnly}
          title={selectedFileIsReadOnly ? "読み取り専用ファイルはリネームできません" : "リネーム"}
        >
          <Pencil className="size-4" />
        </button>
        <button
          type="button"
          className="rounded-sm p-1 text-(--text-secondary) hover:bg-(--hover-overlay) hover:text-red-400 disabled:cursor-not-allowed disabled:opacity-50"
          onClick={handleDelete}
          disabled={!effectiveSelectedPath || selectedFileIsReadOnly}
          title={selectedFileIsReadOnly ? "読み取り専用ファイルは削除できません" : "削除"}
        >
          <Trash2 className="size-4" />
        </button>
      </div>

      <div className="flex flex-1 flex-col overflow-y-auto p-1">
        {renderWorkspaceNodes(workspaceTree, 0)}
        {inlineCreate?.parentPath === "" && (
          <InlineCreateRow
            type={inlineCreate.type}
            depth={0}
            defaultName={inlineCreate.type === "dir" ? "new-folder" : "new-file.tsx"}
            onCommit={handleInlineCreateCommit}
            onCancel={handleInlineCreateCancel}
          />
        )}
      </div>

      <Dialog open={inputDialogMode != null} onOpenChange={open => !open && closeInputDialog()}>
        <DialogContent className="border-(--border-default) bg-(--surface-1) sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle>{inputDialogTitle}</DialogTitle>
          </DialogHeader>
          <div className="py-2">
            <Input
              value={inputDialogValue}
              onChange={e => setInputDialogValue(e.target.value)}
              className="border-(--border-default) bg-(--surface-2)"
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  submitInputDialog();
                }
              }}
            />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={closeInputDialog}>
              キャンセル
            </Button>
            <Button onClick={submitInputDialog}>
              実行
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteTarget != null} onOpenChange={open => !open && setDeleteTarget(null)}>
        <DialogContent className="border-(--border-default) bg-(--surface-1) sm:max-w-[460px]">
          <DialogHeader>
            <DialogTitle>削除の確認</DialogTitle>
          </DialogHeader>
          <p className="py-2 text-sm text-(--text-secondary)">
            {deleteTarget ? `削除しますか: ${deleteTarget.path}` : ""}
          </p>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>
              キャンセル
            </Button>
            <Button variant="destructive" onClick={confirmDelete}>
              削除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export const PanelFiles = memo(PanelFilesInner);
