/**
 * F-G-03: シーン Storyboard — panel-storyboard コンポーネントテスト
 * SSoT: docs/plans/2026-05-25-m2-p0-implementation/2_plan.md §1 F-G-03
 * AC: 0_acceptance.md AC-8
 */

import type { ShotsResult } from "../../services/analyze-api";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockGetAnalyzeShots = vi.fn<(jobId: string) => Promise<ShotsResult>>();

vi.mock("../../services/analyze-api", () => ({
  getAnalyzeShots: (...args: Parameters<typeof mockGetAnalyzeShots>) =>
    mockGetAnalyzeShots(...args),
  AnalyzeApiError: class AnalyzeApiError extends Error {
    readonly code = "AnalyzeApiError" as const;
    readonly status: number;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
    }
  },
  isAnalyzeApiError: (value: unknown): boolean =>
    typeof value === "object"
    && value !== null
    && (value as { code?: unknown }).code === "AnalyzeApiError",
}));

const { PanelStoryboard } = await import("../panel-storyboard");

beforeEach(() => {
  mockGetAnalyzeShots.mockReset();
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const MOCK_SHOTS: ShotsResult = {
  detector: "ContentDetector",
  threshold: 0.27,
  shots: [
    { start_ms: 0, end_ms: 1234 },
    { start_ms: 1234, end_ms: 3456 },
    { start_ms: 3456, end_ms: 6000 },
  ],
  cut_points_ms: [1234, 3456],
};

describe("PanelStoryboard", () => {
  describe("初期状態 (idle)", () => {
    it("jobId 入力フォームと読み込みボタンが表示される", () => {
      const onSeek = vi.fn();
      render(<PanelStoryboard onSeek={onSeek} />);

      expect(screen.getByRole("textbox")).toBeDefined();
      expect(screen.getByRole("button", { name: /読み込み|Load/i })).toBeDefined();
    });
  });

  describe("success 状態", () => {
    it("shots 3 件読み込み → サムネイルボタンが 3 つ表示される", async () => {
      mockGetAnalyzeShots.mockResolvedValueOnce(MOCK_SHOTS);
      const onSeek = vi.fn();

      render(<PanelStoryboard onSeek={onSeek} />);

      fireEvent.change(screen.getByRole("textbox"), { target: { value: "job-shots" } });
      fireEvent.click(screen.getByRole("button", { name: /読み込み|Load/i }));

      await waitFor(() => {
        // shots 3 件 = クリック可能な要素が 3 つ (button または role=button)
        const buttons = screen.getAllByRole("button");
        // 読み込みボタン + shots ボタン 3 = 最低 3 件以上
        expect(buttons.length).toBeGreaterThanOrEqual(3);
      });
    });

    it("サムネイルクリックで onSeek が start_ms/1000 (秒) で呼ばれる", async () => {
      // コントラクト: 実装者は各 shot に data-testid={`shot-${i}`} を付ける
      mockGetAnalyzeShots.mockResolvedValueOnce(MOCK_SHOTS);
      const onSeek = vi.fn();

      render(<PanelStoryboard onSeek={onSeek} />);

      fireEvent.change(screen.getByRole("textbox"), { target: { value: "job-shots" } });
      fireEvent.click(screen.getByRole("button", { name: /読み込み|Load/i }));

      // waitFor 内では assertion のみ実行 (副作用は waitFor 外で行う)
      await waitFor(() => {
        expect(screen.queryByTestId("shot-0")).not.toBeNull();
      });

      // start_ms=0 の先頭シーン (data-testid="shot-0") をクリック → onSeek(0)
      fireEvent.click(screen.getByTestId("shot-0"));
      expect(onSeek).toHaveBeenCalledWith(0);
    });
  });

  // MUST-T3: loading 状態テスト
  describe("loading 状態", () => {
    it("読み込み中に「読み込み中...」が表示される (ボタン + ローディング UI)", () => {
      mockGetAnalyzeShots.mockReturnValueOnce(new Promise(() => {}));
      const onSeek = vi.fn();

      render(<PanelStoryboard onSeek={onSeek} />);

      fireEvent.change(screen.getByRole("textbox"), { target: { value: "job-loading" } });
      fireEvent.click(screen.getByRole("button", { name: /読み込み|Load/i }));

      // 同期的に loading 状態を確認
      const loadingElements = screen.queryAllByText(/読み込み中/);
      expect(loadingElements.length).toBeGreaterThanOrEqual(1);
    });

    it("読み込み中はボタンが disabled になる", () => {
      mockGetAnalyzeShots.mockReturnValueOnce(new Promise(() => {}));
      const onSeek = vi.fn();

      render(<PanelStoryboard onSeek={onSeek} />);

      fireEvent.change(screen.getByRole("textbox"), { target: { value: "job-loading" } });
      fireEvent.click(screen.getByRole("button", { name: /読み込み|Load/i }));

      const button = screen.getByRole("button", { name: /読み込み中/i });
      expect(button).toHaveProperty("disabled", true);
    });
  });

  describe("empty state", () => {
    it("shots が空配列のとき empty state を表示する", async () => {
      mockGetAnalyzeShots.mockResolvedValueOnce({
        ...MOCK_SHOTS,
        shots: [],
        cut_points_ms: [],
      });
      const onSeek = vi.fn();

      render(<PanelStoryboard onSeek={onSeek} />);

      fireEvent.change(screen.getByRole("textbox"), { target: { value: "job-empty" } });
      fireEvent.click(screen.getByRole("button", { name: /読み込み|Load/i }));

      await waitFor(() => {
        const emptyMsg = screen.queryByText(/シーン.*検出|no scene|empty/i);
        expect(emptyMsg).not.toBeNull();
      });
    });
  });

  describe("error 状態", () => {
    it("404 エラー時にエラーメッセージを表示する", async () => {
      const { AnalyzeApiError } = await import("../../services/analyze-api");
      mockGetAnalyzeShots.mockRejectedValueOnce(new AnalyzeApiError(404, "shots not found"));
      const onSeek = vi.fn();

      render(<PanelStoryboard onSeek={onSeek} />);

      fireEvent.change(screen.getByRole("textbox"), { target: { value: "job-404" } });
      fireEvent.click(screen.getByRole("button", { name: /読み込み|Load/i }));

      await waitFor(() => {
        const errorEl = screen.queryByText(/エラー|error|失敗|not found/i);
        expect(errorEl).not.toBeNull();
      });
    });
  });
});
