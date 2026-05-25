/**
 * F-I-01: エクスポート UI 整備 (4K プリセット追加)
 * SSoT: docs/plans/2026-05-25-m2-p0-implementation/2_plan.md §1 F-I-01
 * AC: 0_acceptance.md AC-10
 */

import type { Resolution } from "../state/export-store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EXPORT_CONSTANTS } from "../../../constants";
import { useExportStore } from "../state/export-store";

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

describe("F-I-01: 4K プリセット追加", () => {
  describe("EXPORT_CONSTANTS.RESOLUTIONS に 4K が含まれる", () => {
    it("RESOLUTIONS に '4k' キーが存在する", () => {
      expect("4k" in EXPORT_CONSTANTS.RESOLUTIONS).toBe(true);
    });

    it("4K の width が 3840", () => {
      const resolutions = EXPORT_CONSTANTS.RESOLUTIONS as Record<string, { width: number, height: number }>;
      expect(resolutions["4k"]?.width).toBe(3840);
    });

    it("4K の height が 2160", () => {
      const resolutions = EXPORT_CONSTANTS.RESOLUTIONS as Record<string, { width: number, height: number }>;
      expect(resolutions["4k"]?.height).toBe(2160);
    });
  });

  describe("Resolution 型に '4k' が含まれる", () => {
    it("'4k' を Resolution 型として代入できる (コンパイル通過で証明、実行時は型チェック代替)", () => {
      // TypeScript 型が "4k" を受け入れることを実行時レベルで確認:
      // setSettings が "4k" を弾かずに store に反映されること
      useExportStore.getState().setSettings({ resolution: "4k" as Resolution });
      const { settings } = useExportStore.getState();
      expect(settings.resolution).toBe("4k");
    });
  });

  describe("4K + H.265 の組み合わせで正しい API ペイロードが生成される", () => {
    it("resolution='4k', codec='h265' で startExport を呼ぶと fetch body に正しい値が含まれる", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ job_id: "job-4k" }),
      });

      useExportStore.getState().setSettings({ resolution: "4k" as Resolution, codec: "h265" });
      await useExportStore.getState().startExport("proj-4k");

      expect(mockFetch).toHaveBeenCalledWith(
        "/api/v1/export/render",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({
            project_id: "proj-4k",
            resolution: "4k",
            fps: 30,
            codec: "h265",
          }),
        }),
      );
    });

    it("4K エクスポート成功後に jobId が設定される", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ job_id: "job-4k-success" }),
      });

      useExportStore.getState().setSettings({ resolution: "4k" as Resolution, codec: "h265" });
      await useExportStore.getState().startExport("proj-4k");

      const state = useExportStore.getState();
      expect(state.jobId).toBe("job-4k-success");
      expect(state.status).toBe("queued");
    });
  });
});
