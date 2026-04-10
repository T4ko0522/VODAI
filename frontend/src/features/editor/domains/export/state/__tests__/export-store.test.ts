import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useExportStore } from "../export-store";

const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

function resetStore() {
  useExportStore.getState().reset();
}

beforeEach(() => {
  resetStore();
  mockFetch.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("useExportStore", () => {
  describe("初期状態", () => {
    it("status が idle、jobId が null", () => {
      const state = useExportStore.getState();
      expect(state.status).toBe("idle");
      expect(state.jobId).toBeNull();
      expect(state.error).toBeNull();
      expect(state.downloadUrl).toBeNull();
    });

    it("デフォルト設定は 1080p / 30fps / h264", () => {
      const { settings } = useExportStore.getState();
      expect(settings).toEqual({ resolution: "1080p", fps: 30, codec: "h264" });
    });
  });

  describe("setSettings", () => {
    it("部分的な設定更新ができる", () => {
      useExportStore.getState().setSettings({ resolution: "720p" });
      const { settings } = useExportStore.getState();
      expect(settings.resolution).toBe("720p");
      expect(settings.fps).toBe(30); // 変更なし
      expect(settings.codec).toBe("h264"); // 変更なし
    });
  });

  describe("startExport", () => {
    it("成功時に jobId と status=queued を設定する", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ job_id: "job-1" }),
      });

      await useExportStore.getState().startExport("proj-1");

      const state = useExportStore.getState();
      expect(state.jobId).toBe("job-1");
      expect(state.status).toBe("queued");
      expect(state.error).toBeNull();
    });

    it("リクエストボディに設定が含まれる", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ job_id: "job-1" }),
      });

      useExportStore.getState().setSettings({ fps: 60, codec: "h265" });
      await useExportStore.getState().startExport("proj-1");

      expect(mockFetch).toHaveBeenCalledWith("/api/v1/export/render", expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          project_id: "proj-1",
          resolution: "1080p",
          fps: 60,
          codec: "h265",
        }),
      }));
    });

    it("APIエラー時に status=failed とエラーメッセージを設定する", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        json: () => Promise.resolve({ message: "Workspace not saved" }),
      });

      await useExportStore.getState().startExport("proj-1");

      const state = useExportStore.getState();
      expect(state.status).toBe("failed");
      expect(state.error).toBe("Workspace not saved");
    });

    it("ネットワークエラー時に status=failed を設定する", async () => {
      mockFetch.mockRejectedValueOnce(new Error("Network error"));

      await useExportStore.getState().startExport("proj-1");

      const state = useExportStore.getState();
      expect(state.status).toBe("failed");
      expect(state.error).toBe("ネットワークエラー");
    });
  });

  describe("pollStatus", () => {
    it("jobId がない場合は何もしない", async () => {
      await useExportStore.getState().pollStatus();
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it("成功時にステータスを更新する", async () => {
      // startExport で jobId を設定
      useExportStore.setState({ jobId: "job-1", status: "queued" });

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ status: "running", error: null, output_url: null }),
      });

      await useExportStore.getState().pollStatus();

      expect(useExportStore.getState().status).toBe("running");
    });

    it("完了時に downloadUrl を設定する", async () => {
      useExportStore.setState({ jobId: "job-1", status: "running" });

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({
          status: "done",
          error: null,
          output_url: "https://cdn.example.com/output.mp4",
        }),
      });

      await useExportStore.getState().pollStatus();

      const state = useExportStore.getState();
      expect(state.status).toBe("done");
      expect(state.downloadUrl).toBe("https://cdn.example.com/output.mp4");
    });

    it("レスポンスが ok でない場合は状態を変更しない", async () => {
      useExportStore.setState({ jobId: "job-1", status: "queued" });

      mockFetch.mockResolvedValueOnce({ ok: false });

      await useExportStore.getState().pollStatus();

      expect(useExportStore.getState().status).toBe("queued"); // 変更なし
    });
  });

  describe("cancelExport", () => {
    it("jobId がない場合は何もしない", async () => {
      await useExportStore.getState().cancelExport();
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it("キャンセルリクエストを送信し status=cancel_requested を設定する", async () => {
      useExportStore.setState({ jobId: "job-1", status: "running" });

      mockFetch.mockResolvedValueOnce({ ok: true });

      await useExportStore.getState().cancelExport();

      expect(mockFetch).toHaveBeenCalledWith("/api/v1/export/job-1/cancel", expect.objectContaining({
        method: "POST",
      }));
      expect(useExportStore.getState().status).toBe("cancel_requested");
    });
  });

  describe("retryExport", () => {
    it("jobId がない場合は何もしない", async () => {
      await useExportStore.getState().retryExport();
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it("成功時に status=queued にリセットする", async () => {
      useExportStore.setState({ jobId: "job-1", status: "failed", error: "something" });

      mockFetch.mockResolvedValueOnce({ ok: true });

      await useExportStore.getState().retryExport();

      const state = useExportStore.getState();
      expect(state.status).toBe("queued");
      expect(state.error).toBeNull();
      expect(state.downloadUrl).toBeNull();
    });

    it("失敗時は状態を変更しない", async () => {
      useExportStore.setState({ jobId: "job-1", status: "failed", error: "original" });

      mockFetch.mockResolvedValueOnce({ ok: false });

      await useExportStore.getState().retryExport();

      expect(useExportStore.getState().status).toBe("failed");
      expect(useExportStore.getState().error).toBe("original");
    });
  });

  describe("reset", () => {
    it("全状態を初期値にリセットする", () => {
      useExportStore.setState({
        jobId: "job-1",
        status: "done",
        error: "err",
        downloadUrl: "url",
        settings: { resolution: "720p", fps: 60, codec: "h265" },
      });

      useExportStore.getState().reset();

      const state = useExportStore.getState();
      expect(state.jobId).toBeNull();
      expect(state.status).toBe("idle");
      expect(state.error).toBeNull();
      expect(state.downloadUrl).toBeNull();
      expect(state.settings).toEqual({ resolution: "1080p", fps: 30, codec: "h264" });
    });
  });
});
