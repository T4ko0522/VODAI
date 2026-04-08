// ---------------------------------------------------------------------------
// Workspace multi-tab lock (localStorage-based)
// ---------------------------------------------------------------------------

const LOCK_HEARTBEAT_MS = 3000;
// クラッシュ検知ウィンドウは heartbeat の 2.5x 程度に抑え、再ロード時の保存不能時間を短くする
const LOCK_STALE_MS = 8000;
const LOCK_STORAGE_PREFIX = "vodai:workspace:lock:";
const TAB_ID_SESSION_KEY = "vodai:workspace:tabId";
export const MULTITAB_LISTENER_KEY = "__vodai_workspace_multitab_listener_registered__";

type WorkspaceLockPayload = {
  tabId: string
  updatedAt: number
};

function generateTabId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `tab-${Math.random().toString(36).slice(2)}`;
}

// sessionStorage を使うことでページリロード後も同じ tabId を維持し、
// 正常リロード直後に「自分自身のロック」と認識して即座にロックを再取得できる。
function resolveBrowserTabId(): string {
  if (typeof window === "undefined")
    return "server";
  try {
    const existing = window.sessionStorage.getItem(TAB_ID_SESSION_KEY);
    if (existing)
      return existing;
    const fresh = generateTabId();
    window.sessionStorage.setItem(TAB_ID_SESSION_KEY, fresh);
    return fresh;
  }
  catch {
    return generateTabId();
  }
}

const browserTabId = resolveBrowserTabId();

let lockHeartbeatTimer: ReturnType<typeof setInterval> | null = null;
let currentLockProjectId: string | null = null;
let setMultiTabConflictState: ((hasConflict: boolean) => void) | null = null;

export function lockStorageKey(projectId: string): string {
  return `${LOCK_STORAGE_PREFIX}${projectId}`;
}

function parseLock(raw: string | null): WorkspaceLockPayload | null {
  if (!raw)
    return null;
  try {
    const parsed = JSON.parse(raw) as Partial<WorkspaceLockPayload>;
    if (typeof parsed.tabId !== "string" || typeof parsed.updatedAt !== "number")
      return null;
    return { tabId: parsed.tabId, updatedAt: parsed.updatedAt };
  }
  catch {
    return null;
  }
}

function hasValidLock(lock: WorkspaceLockPayload | null, now: number): boolean {
  return !!lock && now - lock.updatedAt < LOCK_STALE_MS;
}

function tryAcquireWorkspaceLock(projectId: string): boolean {
  if (typeof window === "undefined")
    return true;

  const key = lockStorageKey(projectId);
  const now = Date.now();
  const current = parseLock(window.localStorage.getItem(key));
  if (hasValidLock(current, now) && current!.tabId !== browserTabId) {
    return false;
  }

  const next: WorkspaceLockPayload = { tabId: browserTabId, updatedAt: now };
  window.localStorage.setItem(key, JSON.stringify(next));
  const confirmed = parseLock(window.localStorage.getItem(key));
  return confirmed?.tabId === browserTabId;
}

export function releaseWorkspaceLock(projectId: string): void {
  if (typeof window === "undefined")
    return;
  const key = lockStorageKey(projectId);
  const current = parseLock(window.localStorage.getItem(key));
  if (current?.tabId === browserTabId) {
    window.localStorage.removeItem(key);
  }
}

export function stopLockHeartbeat(): void {
  if (!lockHeartbeatTimer)
    return;
  clearInterval(lockHeartbeatTimer);
  lockHeartbeatTimer = null;
}

function ensureLockHeartbeat(projectId: string): void {
  if (typeof window === "undefined")
    return;
  if (currentLockProjectId === projectId && lockHeartbeatTimer)
    return;

  stopLockHeartbeat();
  currentLockProjectId = projectId;
  lockHeartbeatTimer = setInterval(() => {
    if (!currentLockProjectId)
      return;
    const lockHeld = tryAcquireWorkspaceLock(currentLockProjectId);
    setMultiTabConflictState?.(!lockHeld);
  }, LOCK_HEARTBEAT_MS);
}

export function switchWorkspaceLock(projectId: string | null): boolean {
  if (typeof window === "undefined")
    return true;

  if (currentLockProjectId && currentLockProjectId !== projectId) {
    releaseWorkspaceLock(currentLockProjectId);
  }

  if (!projectId) {
    stopLockHeartbeat();
    currentLockProjectId = null;
    return true;
  }

  const acquired = tryAcquireWorkspaceLock(projectId);
  if (acquired) {
    ensureLockHeartbeat(projectId);
  }
  else {
    stopLockHeartbeat();
    currentLockProjectId = projectId;
  }
  return acquired;
}

/** Store 作成後にコールバックを注入する */
export function bindMultiTabConflictSetter(setter: (hasConflict: boolean) => void): void {
  setMultiTabConflictState = setter;
}

/** autosave の beforeunload で参照する */
export function getCurrentLockProjectId(): string | null {
  return currentLockProjectId;
}

export function releaseWorkspaceTabLock(): void {
  if (currentLockProjectId) {
    releaseWorkspaceLock(currentLockProjectId);
  }
  stopLockHeartbeat();
  currentLockProjectId = null;
}
