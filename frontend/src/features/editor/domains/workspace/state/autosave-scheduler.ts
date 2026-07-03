/**
 * 自動保存スケジューラ。
 *
 * - workspace-store の files 変更を購読し、clean-snapshot と比較して dirty を判定する。
 * - dirty 中は debounce で 1500ms 後に saveWorkspaceToServer を呼ぶ。
 * - 失敗時は指数バックオフで再試行し、上限に到達したら停止する。
 * - メディアアップロード中など、外部から保存を抑止したい条件は handlers 経由で渡す。
 *
 * モジュールスコープでスケジューラ状態を保持しているのは、エディタの単一インスタンスを
 * 前提としているため。複数 Editor が同時にマウントされる場合は startAutosave の
 * 多重呼び出しでガード (前のスケジューラを stop) する。
 */
import type { SaveTrigger } from "../services/workspace-api";
import type { WorkspaceFile } from "./workspace-store";
import { AUTOSAVE_CONSTANTS } from "../../../constants";
import { logEditorEvent, toErrorMessage } from "../../../shared/utils/editor-logger";
import { isScratchProjectId } from "../../project/utils/project-id";
import { getCleanSnapshot } from "./clean-snapshot";
import { useWorkspaceStore } from "./workspace-store";

export type AutosaveHandlers = {
  /**
   * 保存リクエストの直前に呼ばれるフック。
   * timeline → code 同期など、保存対象 files を最新化したい処理を入れる。
   * 例外は呼び出し側でキャッチし、保存処理自体は継続する。
   */
  beforeFlush?: () => void
  /** メディアアップロード中などで保存を抑止したい場合に true を返す */
  isMediaUploading?: () => boolean
  /** リトライ上限到達時のコールバック (UI トースト表示などに使用) */
  onGiveUp?: (error: string) => void
  /** give-up 後に保存成功で復旧したときのコールバック (UI トースト解除などに使用) */
  onRecover?: () => void
  /** give-up 後、保存を経ずに差分が解消された場合のコールバック。UI のエラートースト解除などに使用 */
  onClearGiveUp?: () => void
};

type SchedulerInternal = {
  storeUnsub: (() => void) | null
  debounceTimer: ReturnType<typeof setTimeout> | null
  retryTimer: ReturnType<typeof setTimeout> | null
  retryCount: number
  hasGivenUp: boolean
  handlers: AutosaveHandlers
  running: boolean
};

const internal: SchedulerInternal = {
  storeUnsub: null,
  debounceTimer: null,
  retryTimer: null,
  retryCount: 0,
  hasGivenUp: false,
  handlers: {},
  running: false,
};

function clearDebounceTimer(): void {
  if (internal.debounceTimer !== null) {
    clearTimeout(internal.debounceTimer);
    internal.debounceTimer = null;
  }
}

function clearRetryTimer(): void {
  if (internal.retryTimer !== null) {
    clearTimeout(internal.retryTimer);
    internal.retryTimer = null;
  }
}

function clearAllTimers(): void {
  clearDebounceTimer();
  clearRetryTimer();
}

/**
 * files が clean-snapshot と等価かどうかを判定する。
 * snapshot 未設定 (hydrate 失敗等) の場合は「全て dirty」扱い。
 */
function isFilesCleanAgainstSnapshot(files: Map<string, WorkspaceFile>): boolean {
  const snap = getCleanSnapshot();
  if (!snap)
    return files.size === 0;
  if (snap.size !== files.size)
    return false;
  for (const [path, file] of files) {
    const clean = snap.get(path);
    if (!clean)
      return false;
    if (file.content !== clean.content)
      return false;
    if (file.dataUrl !== clean.dataUrl)
      return false;
    if (file.mimeType !== clean.mimeType)
      return false;
    if (file.storageObjectKey !== clean.storageObjectKey)
      return false;
  }
  return true;
}

function canAutoSaveNow(state: ReturnType<typeof useWorkspaceStore.getState>): boolean {
  if (!state.projectId || isScratchProjectId(state.projectId))
    return false;
  if (state.hydrationState !== "ready")
    return false;
  if (state.remoteSaveState === "saving")
    return false;
  if (state.remoteSaveState === "conflict")
    return false;
  return true;
}

function scheduleDebouncedSave(): void {
  clearDebounceTimer();
  internal.debounceTimer = setTimeout(() => {
    internal.debounceTimer = null;
    void runFlush({ trigger: "auto-debounce" });
  }, AUTOSAVE_CONSTANTS.DEBOUNCE_MS);
}

function scheduleRetry(): void {
  clearRetryTimer();
  const attemptIndex = internal.retryCount; // 1 回目失敗 → retryCount=1 → backoff 2^0
  const delay = Math.min(
    AUTOSAVE_CONSTANTS.BACKOFF_BASE_MS * 2 ** Math.max(0, attemptIndex - 1),
    AUTOSAVE_CONSTANTS.BACKOFF_CAP_MS,
  );
  useWorkspaceStore.setState({ nextRetryAt: Date.now() + delay });
  internal.retryTimer = setTimeout(() => {
    internal.retryTimer = null;
    useWorkspaceStore.setState({ nextRetryAt: null });
    void runFlush({ trigger: "retry" });
  }, delay);
}

async function runFlush(opts: { trigger: SaveTrigger }): Promise<boolean> {
  if (!internal.running)
    return false;

  const stateBefore = useWorkspaceStore.getState();
  if (!canAutoSaveNow(stateBefore)) {
    logEditorEvent("info", "editor.autosave.skipped", {
      projectId: stateBefore.projectId,
      reason: "guard",
      remoteSaveState: stateBefore.remoteSaveState,
      hydrationState: stateBefore.hydrationState,
    });
    return false;
  }

  if (internal.handlers.isMediaUploading?.()) {
    logEditorEvent("info", "editor.autosave.skipped", {
      projectId: stateBefore.projectId,
      reason: "media-uploading",
    });
    return false;
  }

  // beforeFlush で timeline 等を files に焼き込む。
  // hooks 内部の例外で保存自体を止めない (致命的でなければそのまま試行する)。
  try {
    internal.handlers.beforeFlush?.();
  }
  catch (error) {
    logEditorEvent("warn", "editor.autosave.beforeFlush.error", {
      projectId: stateBefore.projectId,
      error: toErrorMessage(error),
    });
  }

  // beforeFlush 後の state を取り直し、まだ dirty かを再評価する。
  const stateAfterHook = useWorkspaceStore.getState();
  if (isFilesCleanAgainstSnapshot(stateAfterHook.files)) {
    if (internal.hasGivenUp) {
      internal.hasGivenUp = false;
      internal.handlers.onClearGiveUp?.();
    }
    if (stateAfterHook.remoteSaveState === "dirty") {
      useWorkspaceStore.setState({
        remoteSaveState: "idle",
        retryCount: 0,
        nextRetryAt: null,
      });
    }
    return true;
  }

  const ok = await stateAfterHook.saveWorkspaceToServer({ trigger: opts.trigger });
  if (ok) {
    internal.retryCount = 0;
    if (internal.hasGivenUp) {
      internal.hasGivenUp = false;
      internal.handlers.onRecover?.();
    }
    useWorkspaceStore.setState({ retryCount: 0, nextRetryAt: null });
    // 保存成功後、進行中編集で dirty に戻っていればすぐに次の保存をスケジュール。
    const after = useWorkspaceStore.getState();
    if (after.remoteSaveState === "dirty") {
      scheduleDebouncedSave();
    }
    return true;
  }

  // 失敗パスを評価
  const afterFail = useWorkspaceStore.getState();
  if (afterFail.remoteSaveState === "conflict") {
    // conflict は scheduler 側でリトライしない (Phase 2 で UI ハンドリング)。
    clearAllTimers();
    return false;
  }

  internal.retryCount += 1;
  useWorkspaceStore.setState({ retryCount: internal.retryCount });

  if (internal.retryCount >= AUTOSAVE_CONSTANTS.MAX_RETRY) {
    const message = afterFail.remoteSaveError ?? "保存に失敗しました";
    logEditorEvent("error", "editor.autosave.giveup", {
      projectId: afterFail.projectId,
      retryCount: internal.retryCount,
      error: message,
    });
    internal.hasGivenUp = true;
    internal.handlers.onGiveUp?.(message);
    return false;
  }

  scheduleRetry();
  return false;
}

function onStoreChange(state: ReturnType<typeof useWorkspaceStore.getState>, prev: ReturnType<typeof useWorkspaceStore.getState>): void {
  if (!internal.running)
    return;
  if (state.files === prev.files)
    return;

  const dirty = !isFilesCleanAgainstSnapshot(state.files);

  if (dirty) {
    if (canAutoSaveNow(state)) {
      // ユーザー編集が入った時点で進行中の retry チェーンは確実にリセットする。
      // (buildRemoteDirtyPatch が先に state を "dirty" に書き換えるため、ここで
      //  state.remoteSaveState を見ても "error" には戻れない。前状態に依存させず、
      //  scheduler 側のタイマーとカウンタを常に掃除する)
      if (internal.retryTimer !== null || internal.retryCount > 0) {
        clearRetryTimer();
        internal.retryCount = 0;
      }
      // 直前が "error" だった編集は buildRemoteDirtyPatch が
      // remoteSaveError / retryCount / nextRetryAt をクリアしているが、
      // workspace-store 経由の更新が部分的だった場合に備えて scheduler 側でも
      // remoteSaveState のみ補正する。
      if (state.remoteSaveState !== "dirty" && state.remoteSaveState !== "saving") {
        useWorkspaceStore.setState({ remoteSaveState: "dirty", remoteSaveError: null });
      }
      scheduleDebouncedSave();
    }
    return;
  }

  // dirty が解消した (Undo 等で snapshot と一致) → debounce 取消、状態復帰
  if (internal.hasGivenUp) {
    internal.hasGivenUp = false;
    internal.handlers.onClearGiveUp?.();
  }
  if (state.remoteSaveState === "dirty") {
    useWorkspaceStore.setState({
      remoteSaveState: state.lastRemoteSavedAt ? "success" : "idle",
      retryCount: 0,
      nextRetryAt: null,
    });
    internal.retryCount = 0;
    clearAllTimers();
  }
}

/**
 * 自動保存スケジューラを起動する。
 * 既に起動済みの場合は内部状態を更新して再起動する (二重 subscribe を避ける)。
 */
export function startAutosave(handlers: AutosaveHandlers = {}): void {
  if (internal.running) {
    stopAutosave();
  }
  internal.handlers = { ...handlers };
  internal.retryCount = 0;
  internal.hasGivenUp = false;
  internal.running = true;

  internal.storeUnsub = useWorkspaceStore.subscribe(onStoreChange);

  // 起動時点で既に dirty なら即スケジュール
  const current = useWorkspaceStore.getState();
  if (canAutoSaveNow(current) && !isFilesCleanAgainstSnapshot(current.files)) {
    if (current.remoteSaveState !== "dirty" && current.remoteSaveState !== "saving") {
      useWorkspaceStore.setState({ remoteSaveState: "dirty" });
    }
    scheduleDebouncedSave();
  }
}

/** スケジューラを停止する。タイマーも全てクリアする。 */
export function stopAutosave(): void {
  internal.running = false;
  internal.storeUnsub?.();
  internal.storeUnsub = null;
  clearAllTimers();
  internal.retryCount = 0;
  internal.hasGivenUp = false;
  internal.handlers = {};
  // 表示中の "次回再試行" を消すために store も明示クリア
  if (useWorkspaceStore.getState().nextRetryAt !== null) {
    useWorkspaceStore.setState({ nextRetryAt: null });
  }
}

/**
 * debounce を貫通して即座に保存を試みる。
 * エクスポート前 / エラー時の手動再試行 / その他の明示的 flush から呼ぶ。
 *
 * 進行中 save がある場合は in-flight プロミスを await してから残り dirty を再評価する。
 * (canAutoSaveNow は "saving" を弾くため、これを await しないと
 *  export-prep 経路が保存完了前に次工程へ進んでしまう)
 */
export async function flushNow(opts: { trigger: SaveTrigger }): Promise<boolean> {
  clearAllTimers();
  internal.retryCount = 0;
  if (useWorkspaceStore.getState().retryCount !== 0)
    useWorkspaceStore.setState({ retryCount: 0, nextRetryAt: null });

  const stateBefore = useWorkspaceStore.getState();
  if (stateBefore.remoteSaveState === "saving") {
    // saveWorkspaceToServer は in-flight save がある場合 deduplicate のため
    // 既存プロミスをそのまま返す。ここで await することで進行中保存の完了まで待つ。
    await stateBefore.saveWorkspaceToServer({ trigger: opts.trigger });
  }

  return runFlush(opts);
}

/** テスト用に内部状態を完全リセットする。production ではあまり使わない。 */
export function __resetAutosaveForTest(): void {
  internal.running = false;
  internal.storeUnsub?.();
  internal.storeUnsub = null;
  clearAllTimers();
  internal.retryCount = 0;
  internal.hasGivenUp = false;
  internal.handlers = {};
}
