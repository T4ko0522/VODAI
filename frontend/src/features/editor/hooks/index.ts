export { useDebouncedCallback, useRafCallback } from "../shared/hooks/use-debounced-callback";
export { useEditorPlayback } from "../domains/project/hooks/use-editor-playback";

export {
  EDITOR_PROJECT_TITLE_MAX_LENGTH,
  useEditorProjectId,
  useEditorProjectTitle,
  useRenameEditorProject,
} from "../domains/project/hooks/use-editor-project";
export { useEditorResize } from "./use-editor-resize";
export { useEditorRuntime } from "./use-editor-runtime";
export { useEditorTab } from "./use-editor-tab";

export type { EditorTab } from "./use-editor-tab";
export { useEditorUiState } from "./use-editor-ui-state";

export { useShortcuts } from "./use-shortcuts";

export { useTimelineDrag } from "./use-timeline-drag";
export { useTimelineKeyboard } from "./use-timeline-keyboard";
export { useTimelineSelection } from "./use-timeline-selection";
export { useTimelineSnap } from "./use-timeline-snap";
export type { SnapConfig } from "./use-timeline-snap";
export {
  applyRedoTimelineClipsDiff,
  applyUndoTimelineClipsDiff,
  buildTimelineClipsDiff,
} from "./timeline-history";
export type { TimelineClipsDiff } from "./timeline-history";
export { countBlobObjectUrls, useBlobUrlLifecycle } from "./use-blob-url-lifecycle";
export { useTimelineState } from "./use-timeline-state";
export type { UseTimelineStateOptions, UseTimelineStateResult } from "./use-timeline-state";
export { useScrollPosition, useVirtualizedClips } from "./use-virtualized-clips";
export { useWorkspaceRemotionSync } from "./use-workspace-remotion-sync";
