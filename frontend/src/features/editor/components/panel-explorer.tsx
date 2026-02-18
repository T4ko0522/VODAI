"use client";

import type { TimelineClip, Track } from "../types";
import {
  ChevronRight,
  FileCode2,
  FilePlus2,
  Folder,
  FolderOpen,
  FolderPlus,
  MoveHorizontal,
  Pencil,
  Trash2,
  Upload,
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
import { useWorkspaceStore } from "../stores/workspace-store";
import { PanelHeader } from "./panel-primitives";

type ExplorerProps = {
  tracks: Track[]
  clips: TimelineClip[]
  media: unknown[]
  mediaMap: Record<string, unknown>
  selectedClipIds: string[]
  onClose: () => void
  onSelectClips: (ids: string[]) => void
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
  onToggle?: () => void
  onSelect?: () => void
  draggable?: boolean
  isDropTarget?: boolean
  onDragStart?: (e: React.DragEvent) => void
  onDragEnd?: () => void
  onDragOver?: (e: React.DragEvent) => void
  onDrop?: (e: React.DragEvent) => void
};

type WorkspaceNode = {
  kind: "dir" | "file"
  path: string
  name: string
  language?: string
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

type InputDialogMode = "create-dir" | "create-file" | "rename" | "move";

const ExplorerRow = memo(({
  id: _id,
  label,
  secondary,
  icon: Icon,
  isFolder,
  isOpen,
  depth,
  isSelected,
  onToggle,
  onSelect,
  draggable = false,
  isDropTarget = false,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDrop,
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
        "flex cursor-pointer items-center gap-2 rounded-sm py-1.5 pr-2 text-left transition-colors",
        "hover:bg-(--hover-overlay)",
        isSelected && "bg-(--active-overlay) text-(--text-primary)",
        !isSelected && "text-(--text-secondary)",
        isDropTarget && "bg-(--accent-primary)/15 ring-1 ring-(--accent-primary)",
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
      {secondary != null && (
        <span className="shrink-0 truncate text-[10px] text-(--text-muted)" title={secondary}>
          {secondary}
        </span>
      )}
    </div>
  );
});

ExplorerRow.displayName = "ExplorerRow";

function PanelExplorerInner({
  tracks: _tracks,
  clips: _clips,
  media: _media,
  mediaMap: _mediaMap,
  selectedClipIds: _selectedClipIds,
  onClose,
  onSelectClips: _onSelectClips,
}: ExplorerProps) {
  const {
    files,
    directories,
    activeFilePath,
    initFromTemplate,
    setActiveFile,
    createFile,
    deleteFile,
    renameFile,
    createDirectory,
    deleteDirectory,
    renameDirectory,
    movePath,
  } = useWorkspaceStore();

  useEffect(() => {
    if (files.size === 0) {
      initFromTemplate();
    }
  }, [files.size, initFromTemplate]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [selectedWorkspacePath, setSelectedWorkspacePath] = useState<string | null>(null);
  const [selectedWorkspaceType, setSelectedWorkspaceType] = useState<"file" | "dir" | null>(null);
  const [draggingWorkspacePath, setDraggingWorkspacePath] = useState<string | null>(null);
  const [draggingWorkspaceType, setDraggingWorkspaceType] = useState<"file" | "dir" | null>(null);
  const [dropTargetDir, setDropTargetDir] = useState<string | null>(null);
  const [inputDialogMode, setInputDialogMode] = useState<InputDialogMode | null>(null);
  const [inputDialogTitle, setInputDialogTitle] = useState("");
  const [inputDialogValue, setInputDialogValue] = useState("");
  const [inputDialogSourcePath, setInputDialogSourcePath] = useState<string | null>(null);
  const [inputDialogSourceType, setInputDialogSourceType] = useState<"file" | "dir" | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ path: string, type: "file" | "dir" } | null>(null);

  const [expanded, setExpanded] = useState<Set<string>>(
    () => new Set(["root"]),
  );
  const isRootOpen = expanded.has("root");

  useEffect(() => {
    const el = folderInputRef.current as (HTMLInputElement & { webkitdirectory?: boolean, directory?: boolean }) | null;
    if (!el)
      return;
    el.webkitdirectory = true;
    el.directory = true;
  }, []);

  useEffect(() => {
    if (activeFilePath) {
      setSelectedWorkspacePath(activeFilePath);
      setSelectedWorkspaceType("file");
    }
  }, [activeFilePath]);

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
      next.add("root");
      return next;
    });
  }, []);

  const getBaseDirectory = useCallback(() => {
    if (!selectedWorkspacePath || !selectedWorkspaceType)
      return "";
    if (selectedWorkspaceType === "dir")
      return selectedWorkspacePath;
    return dirname(selectedWorkspacePath);
  }, [selectedWorkspacePath, selectedWorkspaceType]);

  const importFileEntries = useCallback(
    (entries: Array<{ file: File, relativePath?: string }>, targetDir?: string) => {
      if (entries.length === 0)
        return;
      const baseDir = normalizePath(targetDir ?? getBaseDirectory());

      for (const { file, relativePath } of entries) {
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
        reader.readAsText(file);
      }
    },
    [createFile, expandPathAncestors, getBaseDirectory, setActiveFile],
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

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setIsDragOver(false);
      setDropTargetDir(null);
      if (e.dataTransfer.types.includes("application/x-vodai-workspace-path")) {
        return;
      }
      if (e.dataTransfer.files.length > 0) {
        void importFromDataTransfer(e.dataTransfer);
      }
    },
    [importFromDataTransfer],
  );

  const handleDragOver = useCallback((e: React.DragEvent) => {
    if (e.dataTransfer.types.includes("application/x-vodai-workspace-path")) {
      return;
    }
    e.preventDefault();
    setIsDragOver(true);
  }, []);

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
    moveIntoDirectory(sourcePath, sourceType, dirPath);
    clearWorkspaceDragState();
  }, [clearWorkspaceDragState, draggingWorkspacePath, draggingWorkspaceType, importFromDataTransfer, moveIntoDirectory]);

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
      parent.children!.push({
        kind: "file",
        path: normalized,
        name: basename(normalized),
        language: file.language,
      });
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

    if (inputDialogMode === "create-dir") {
      createDirectory(normalizedInput);
      setSelectedWorkspacePath(normalizedInput);
      setSelectedWorkspaceType("dir");
      expandPathAncestors(normalizedInput);
      closeInputDialog();
      return;
    }

    if (inputDialogMode === "create-file") {
      createFile(normalizedInput, "");
      setActiveFile(normalizedInput);
      setSelectedWorkspacePath(normalizedInput);
      setSelectedWorkspaceType("file");
      expandPathAncestors(normalizedInput);
      closeInputDialog();
      return;
    }

    if (!inputDialogSourcePath || !inputDialogSourceType) {
      closeInputDialog();
      return;
    }

    if (inputDialogMode === "rename") {
      const target = normalizedInput.includes("/")
        ? normalizedInput
        : `${dirname(inputDialogSourcePath) ? `${dirname(inputDialogSourcePath)}/` : ""}${normalizedInput}`;
      if (target === inputDialogSourcePath) {
        closeInputDialog();
        return;
      }
      if (inputDialogSourceType === "file") {
        renameFile(inputDialogSourcePath, target);
        setActiveFile(target);
        setSelectedWorkspaceType("file");
      }
      else {
        renameDirectory(inputDialogSourcePath, target);
        setSelectedWorkspaceType("dir");
      }
      setSelectedWorkspacePath(target);
      expandPathAncestors(target);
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
    createDirectory,
    createFile,
    expandPathAncestors,
    inputDialogMode,
    inputDialogSourcePath,
    inputDialogSourceType,
    inputDialogValue,
    movePath,
    renameDirectory,
    renameFile,
    setActiveFile,
  ]);

  const handleCreateDirectory = useCallback(() => {
    const baseDir = getBaseDirectory();
    const suggested = baseDir ? `${baseDir}/new-folder` : "src/new-folder";
    setInputDialogMode("create-dir");
    setInputDialogTitle("新しいディレクトリのパス");
    setInputDialogValue(suggested);
    setInputDialogSourcePath(null);
    setInputDialogSourceType(null);
  }, [getBaseDirectory]);

  const handleCreateFile = useCallback(() => {
    const baseDir = getBaseDirectory();
    const suggested = baseDir ? `${baseDir}/new-file.tsx` : "src/new-file.tsx";
    setInputDialogMode("create-file");
    setInputDialogTitle("新しいファイルのパス");
    setInputDialogValue(suggested);
    setInputDialogSourcePath(null);
    setInputDialogSourceType(null);
  }, [getBaseDirectory]);

  const handleRename = useCallback(() => {
    if (!selectedWorkspacePath || !selectedWorkspaceType)
      return;
    const currentName = basename(selectedWorkspacePath);
    setInputDialogMode("rename");
    setInputDialogTitle("新しい名前");
    setInputDialogValue(currentName);
    setInputDialogSourcePath(selectedWorkspacePath);
    setInputDialogSourceType(selectedWorkspaceType);
  }, [selectedWorkspacePath, selectedWorkspaceType]);

  const handleMove = useCallback(() => {
    if (!selectedWorkspacePath || !selectedWorkspaceType)
      return;
    setInputDialogMode("move");
    setInputDialogTitle("移動先のパス");
    setInputDialogValue(selectedWorkspacePath);
    setInputDialogSourcePath(selectedWorkspacePath);
    setInputDialogSourceType(selectedWorkspaceType);
  }, [selectedWorkspacePath, selectedWorkspaceType]);

  const handleDelete = useCallback(() => {
    if (!selectedWorkspacePath || !selectedWorkspaceType)
      return;
    setDeleteTarget({ path: selectedWorkspacePath, type: selectedWorkspaceType });
  }, [selectedWorkspacePath, selectedWorkspaceType]);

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
        const isSelected = selectedWorkspaceType === "dir" && selectedWorkspacePath === node.path;
        const isDropTarget = dropTargetDir === node.path;
        return (
          <div key={`dir:${node.path}`}>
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
            {isOpen && node.children && renderWorkspaceNodes(node.children, depth + 1)}
          </div>
        );
      }

      const isSelected = selectedWorkspaceType === "file" && selectedWorkspacePath === node.path;
      const fileDropDir = dirname(node.path);
      const isFileDropTarget = dropTargetDir === fileDropDir;
      return (
        <ExplorerRow
          key={`file:${node.path}`}
          id={`file:${node.path}`}
          label={node.name}
          secondary={node.language?.toUpperCase()}
          icon={FileCode2}
          isFolder={false}
          depth={depth}
          isSelected={isSelected || activeFilePath === node.path}
          isDropTarget={isFileDropTarget}
          draggable={true}
          onSelect={() => {
            setActiveFile(node.path);
            setSelectedWorkspacePath(node.path);
            setSelectedWorkspaceType("file");
          }}
          onDragStart={e => handleWorkspaceDragStart(e, node.path, "file")}
          onDragEnd={clearWorkspaceDragState}
          onDragOver={e => handleWorkspaceDragOverDir(e, fileDropDir)}
          onDrop={e => handleWorkspaceDropOnDir(e, fileDropDir)}
        />
      );
    });
  }, [activeFilePath, clearWorkspaceDragState, dropTargetDir, expanded, handleWorkspaceDragOverDir, handleWorkspaceDragStart, handleWorkspaceDropOnDir, selectedWorkspacePath, selectedWorkspaceType, setActiveFile, toggle]);

  return (
    <div
      className="relative flex h-full flex-col bg-(--surface-0)"
      onDrop={handleDrop}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
    >
      <PanelHeader title="エクスプローラー" onClose={onClose}>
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
          disabled={!selectedWorkspacePath}
          title="リネーム"
        >
          <Pencil className="size-4" />
        </button>
        <button
          type="button"
          className="rounded-sm p-1 text-(--text-secondary) hover:bg-(--hover-overlay) hover:text-(--text-primary) disabled:cursor-not-allowed disabled:opacity-50"
          onClick={handleMove}
          disabled={!selectedWorkspacePath}
          title="移動"
        >
          <MoveHorizontal className="size-4" />
        </button>
        <button
          type="button"
          className="rounded-sm p-1 text-(--text-secondary) hover:bg-(--hover-overlay) hover:text-red-400 disabled:cursor-not-allowed disabled:opacity-50"
          onClick={handleDelete}
          disabled={!selectedWorkspacePath}
          title="削除"
        >
          <Trash2 className="size-4" />
        </button>
      </div>

      <div className="flex flex-1 flex-col overflow-y-auto p-1">
        <ExplorerRow
          id="root"
          label="プロジェクト"
          icon={Folder}
          isFolder={true}
          isOpen={isRootOpen}
          depth={0}
          isSelected={selectedWorkspaceType === "dir" && selectedWorkspacePath === ""}
          isDropTarget={dropTargetDir === ""}
          onToggle={() => toggle("root")}
          onSelect={() => {
            setSelectedWorkspacePath("");
            setSelectedWorkspaceType("dir");
          }}
          onDragOver={e => handleWorkspaceDragOverDir(e, "")}
          onDrop={e => handleWorkspaceDropOnDir(e, "")}
        />

        {isRootOpen && (
          <>
            {renderWorkspaceNodes(workspaceTree, 1)}
          </>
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

export const PanelExplorer = memo(PanelExplorerInner);
