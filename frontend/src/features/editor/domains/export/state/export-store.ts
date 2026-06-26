import { create } from "zustand";

export type Resolution = "720p" | "1080p" | "4k";
export type Fps = 24 | 30 | 60;
export type Codec = "h264" | "h265";

export type ExportSettings = {
  resolution: Resolution
  fps: Fps
  codec: Codec
};

export type ExportStatus
  = | "idle"
    | "queued"
    | "running"
    | "uploading"
    | "done"
    | "failed"
    | "cancelled"
    | "dlq"
    | "cancel_requested";

type ExportState = {
  jobId: string | null
  status: ExportStatus
  error: string | null
  downloadUrl: string | null
  settings: ExportSettings

  setSettings: (settings: Partial<ExportSettings>) => void
  startExport: (projectId: string) => Promise<void>
  pollStatus: () => Promise<void>
  cancelExport: () => Promise<void>
  retryExport: () => Promise<void>
  reset: () => void
};

const DEFAULT_SETTINGS: ExportSettings = {
  resolution: "1080p",
  fps: 30,
  codec: "h264",
};

export const useExportStore = create<ExportState>((set, get) => ({
  jobId: null,
  status: "idle",
  error: null,
  downloadUrl: null,
  settings: DEFAULT_SETTINGS,

  setSettings: (partial) => {
    set(state => ({ settings: { ...state.settings, ...partial } }));
  },

  startExport: async (projectId: string) => {
    const { settings } = get();
    set({ status: "queued", error: null, downloadUrl: null });

    try {
      const res = await fetch("/api/v1/export/render", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          project_id: projectId,
          resolution: settings.resolution,
          fps: settings.fps,
          codec: settings.codec,
        }),
      });

      if (!res.ok) {
        const body = await res.json().catch(() => null) as { message?: string } | null;
        set({ status: "failed", error: body?.message ?? "エクスポートの開始に失敗しました" });
        return;
      }

      const data = await res.json() as { job_id: string };
      set({ jobId: data.job_id, status: "queued" });
    }
    catch {
      set({ status: "failed", error: "ネットワークエラー" });
    }
  },

  pollStatus: async () => {
    const { jobId } = get();
    if (!jobId)
      return;

    try {
      const res = await fetch(`/api/v1/export/${jobId}/status`, {
        credentials: "include",
      });

      if (!res.ok)
        return;

      const data = await res.json() as {
        status: string
        error?: string | null
        output_url?: string | null
      };

      set({
        status: data.status as ExportStatus,
        error: data.error ?? null,
        downloadUrl: data.output_url ?? null,
      });
    }
    catch {
      // ポーリング失敗は無視（次回再試行）
    }
  },

  cancelExport: async () => {
    const { jobId } = get();
    if (!jobId)
      return;

    try {
      await fetch(`/api/v1/export/${jobId}/cancel`, {
        method: "POST",
        credentials: "include",
      });
      set({ status: "cancel_requested" });
    }
    catch {
      // キャンセル失敗は無視
    }
  },

  retryExport: async () => {
    const { jobId } = get();
    if (!jobId)
      return;

    try {
      const res = await fetch(`/api/v1/export/${jobId}/retry`, {
        method: "POST",
        credentials: "include",
      });

      if (res.ok) {
        set({ status: "queued", error: null, downloadUrl: null });
      }
    }
    catch {
      // リトライ失敗は無視
    }
  },

  reset: () => {
    set({
      jobId: null,
      status: "idle",
      error: null,
      downloadUrl: null,
      settings: DEFAULT_SETTINGS,
    });
  },
}));
