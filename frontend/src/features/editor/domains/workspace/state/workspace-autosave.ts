// ---------------------------------------------------------------------------
// Auto-save subscription (debounced) + browser lifecycle events
// ---------------------------------------------------------------------------
import type { WorkspaceFile } from "./workspace-store";
import { isScratchProjectId } from "../../project/utils/project-id";
import { saveWorkspace } from "../services/workspace-persistence";
import {
  getCurrentLockProjectId,
  lockStorageKey,
  MULTITAB_LISTENER_KEY,
  releaseWorkspaceLock,
  stopLockHeartbeat,
  switchWorkspaceLock,
} from "./workspace-lock";
import { useWorkspaceStore } from "./workspace-store";

const DEBOUNCE_MS = 1000;
const REMOTE_SAVE_DEBOUNCE_MS = 2000;

let saveTimer: ReturnType<typeof setTimeout> | null = null;
/** Snapshot for the pending save; used to flush on project switch so we don't lose the previous project's edits. */
let pendingSaveSnapshot: {
  projectId: string
  files: Map<string, WorkspaceFile>
  directories: Set<string>
  activeFilePath: string | null
} | null = null;

function flushPendingSave(): void {
  if (!pendingSaveSnapshot)
    return;

  const snapshot = pendingSaveSnapshot;
  pendingSaveSnapshot = null;

  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }

  void saveWorkspace(
    snapshot.projectId,
    snapshot.files,
    snapshot.directories,
    snapshot.activeFilePath,
  );
}

export function flushPendingWorkspaceSave(): void {
  flushPendingSave();
}

// ---------------------------------------------------------------------------
// Store subscription: schedule debounced saves
// ---------------------------------------------------------------------------

useWorkspaceStore.subscribe((state) => {
  const { projectId, files, directories, activeFilePath, hydrationState, hasMultiTabConflict } = state;

  // Always flush pending save for the previous project when projectId changes,
  // even during loading or when navigating away (projectId === null).
  if (pendingSaveSnapshot && pendingSaveSnapshot.projectId !== projectId) {
    flushPendingSave();
  }

  // Only schedule new saves when hydration is complete and projectId is set.
  if (hydrationState !== "ready" || !projectId || hasMultiTabConflict)
    return;

  // Same project: cancel previous debounce so we reschedule with latest state.
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }

  pendingSaveSnapshot = { projectId, files, directories, activeFilePath };
  saveTimer = setTimeout(() => {
    flushPendingSave();
  }, DEBOUNCE_MS);
});

// ---------------------------------------------------------------------------
// Remote (server) auto-save subscription: debounced
// Triggers when workspace becomes dirty (remoteSaveState === "idle" && lastRemoteSavedAt === null)
// and the project is not scratch.
// ---------------------------------------------------------------------------

let remoteSaveTimer: ReturnType<typeof setTimeout> | null = null;

function flushPendingRemoteSave(): void {
  if (remoteSaveTimer) {
    clearTimeout(remoteSaveTimer);
    remoteSaveTimer = null;
  }
}

export function flushPendingRemoteAutoSave(): void {
  if (remoteSaveTimer) {
    clearTimeout(remoteSaveTimer);
    remoteSaveTimer = null;
    const state = useWorkspaceStore.getState();
    if (state.projectId && !isScratchProjectId(state.projectId) && state.remoteSaveState === "idle") {
      void state.saveWorkspaceToServer();
    }
  }
}

useWorkspaceStore.subscribe((state) => {
  const { projectId, hydrationState, hasMultiTabConflict, remoteSaveState, lastRemoteSavedAt } = state;

  // Skip when not ready, no project, scratch, or conflict
  if (hydrationState !== "ready" || !projectId || isScratchProjectId(projectId) || hasMultiTabConflict) {
    flushPendingRemoteSave();
    return;
  }

  // Detect dirty state: remoteSaveState reset to "idle" with no savedAt (REMOTE_DIRTY_STATE applied)
  const isDirty = remoteSaveState === "idle" && lastRemoteSavedAt === null;

  if (!isDirty) {
    // Not dirty or currently saving — don't schedule
    return;
  }

  // Already a timer pending — reset debounce with latest state
  if (remoteSaveTimer) {
    clearTimeout(remoteSaveTimer);
  }

  remoteSaveTimer = setTimeout(() => {
    remoteSaveTimer = null;
    // Re-check state at execution time
    const currentState = useWorkspaceStore.getState();
    if (
      currentState.projectId === projectId
      && currentState.hydrationState === "ready"
      && !currentState.hasMultiTabConflict
      && currentState.remoteSaveState === "idle"
      && !isScratchProjectId(projectId)
    ) {
      void currentState.saveWorkspaceToServer();
    }
  }, REMOTE_SAVE_DEBOUNCE_MS);
});

// ---------------------------------------------------------------------------
// Browser lifecycle listeners (registered once)
// ---------------------------------------------------------------------------

const LIFECYCLE_LISTENER_KEY = "__vodai_workspace_save_lifecycle_listener_registered__";

if (typeof window !== "undefined" && typeof document !== "undefined") {
  const globalState = globalThis as typeof globalThis & Record<string, boolean | undefined>;
  if (!globalState[LIFECYCLE_LISTENER_KEY]) {
    window.addEventListener("beforeunload", () => {
      flushPendingSave();
      flushPendingRemoteAutoSave();
      const lockProjectId = getCurrentLockProjectId();
      if (lockProjectId) {
        releaseWorkspaceLock(lockProjectId);
      }
      stopLockHeartbeat();
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        flushPendingSave();
        flushPendingRemoteAutoSave();
      }
    });
    globalState[LIFECYCLE_LISTENER_KEY] = true;
  }

  if (!globalState[MULTITAB_LISTENER_KEY]) {
    window.addEventListener("storage", (event) => {
      const projectId = useWorkspaceStore.getState().projectId;
      if (!projectId || event.key !== lockStorageKey(projectId))
        return;
      const acquired = switchWorkspaceLock(projectId);
      useWorkspaceStore.setState({ hasMultiTabConflict: !acquired });
    });
    globalState[MULTITAB_LISTENER_KEY] = true;
  }
}
