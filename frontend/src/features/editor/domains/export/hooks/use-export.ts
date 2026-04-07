"use client";

import { useCallback, useEffect, useRef } from "react";
import { useExportStore } from "../state/export-store";

const POLL_INTERVAL_MS = 3000;

const POLLING_STATUSES = new Set(["queued", "running", "uploading", "cancel_requested"]);

/**
 * エクスポート状態のポーリングを管理するフック。
 * status が queued/running/uploading/cancel_requested の間、3 秒間隔でポーリングする。
 */
export function useExportPolling() {
  const status = useExportStore(s => s.status);
  const pollStatus = useExportStore(s => s.pollStatus);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (POLLING_STATUSES.has(status)) {
      intervalRef.current = setInterval(() => {
        void pollStatus();
      }, POLL_INTERVAL_MS);
    }

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, [status, pollStatus]);
}

/**
 * エクスポートアクションを提供するフック。
 */
export function useExportActions(projectId: string | null) {
  const startExport = useExportStore(s => s.startExport);
  const cancelExport = useExportStore(s => s.cancelExport);
  const retryExport = useExportStore(s => s.retryExport);
  const reset = useExportStore(s => s.reset);

  const handleStartExport = useCallback(async () => {
    if (!projectId)
      return;
    await startExport(projectId);
  }, [projectId, startExport]);

  return {
    startExport: handleStartExport,
    cancelExport,
    retryExport,
    reset,
  };
}
