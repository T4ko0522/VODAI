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

export { useTimelineDrag } from "../domains/timeline/hooks/use-timeline-drag";
export { useTimelineKeyboard } from "../domains/timeline/hooks/use-timeline-keyboard";
export { useTimelineSelection } from "../domains/timeline/hooks/use-timeline-selection";
export { useTimelineSnap } from "../domains/timeline/hooks/use-timeline-snap";
export type { SnapConfig } from "../domains/timeline/hooks/use-timeline-snap";
export {
  applyRedoTimelineClipsDiff,
  applyUndoTimelineClipsDiff,
  buildTimelineClipsDiff,
} from "../domains/timeline/state/timeline-history";
export type { TimelineClipsDiff } from "../domains/timeline/state/timeline-history";
export { countBlobObjectUrls, useBlobUrlLifecycle } from "../domains/timeline/hooks/use-blob-url-lifecycle";
export { useTimelineState } from "../domains/timeline/hooks/use-timeline-state";
export type { UseTimelineStateOptions, UseTimelineStateResult } from "../domains/timeline/hooks/use-timeline-state";
export { useScrollPosition, useVirtualizedClips } from "../domains/timeline/hooks/use-virtualized-clips";
export { useWorkspaceRemotionSync } from "./use-workspace-remotion-sync";
