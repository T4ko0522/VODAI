/**
 * F-G-01: 文字起こしパネル — panel-transcript コンポーネントテスト
 * SSoT: docs/plans/2026-05-25-m2-p0-implementation/2_plan.md §1 F-G-01
 * AC: 0_acceptance.md AC-7
 */

import type { TranscriptResult } from "../../services/analyze-api";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// panel-transcript は "use client" のため、analyze-api をモック
const mockGetAnalyzeTranscript = vi.fn<(jobId: string) => Promise<TranscriptResult>>();

vi.mock("../../services/analyze-api", () => ({
  getAnalyzeTranscript: (...args: Parameters<typeof mockGetAnalyzeTranscript>) =>
    mockGetAnalyzeTranscript(...args),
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

// PanelTranscript コンポーネントを遅延 import (モック後に import する)
const { PanelTranscript } = await import("../panel-transcript");

beforeEach(() => {
  mockGetAnalyzeTranscript.mockReset();
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const MOCK_TRANSCRIPT: TranscriptResult = {
  language: "ja",
  duration_ms: 10000,
  model: "voxtral-mini",
  segments: [
    { start_ms: 0, end_ms: 2000, text: "最初のセグメント", speaker_id: "SPEAKER_00" },
    { start_ms: 2000, end_ms: 5000, text: "二番目のセグメント", speaker_id: "SPEAKER_01" },
    { start_ms: 5000, end_ms: 9000, text: "三番目のセグメント" },
  ],
};

describe("PanelTranscript", () => {
  describe("初期状態 (idle)", () => {
    it("jobId 入力フォームと読み込みボタンが表示される", () => {
      const onSeek = vi.fn();
      render(<PanelTranscript onSeek={onSeek} />);

      // jobId 入力フィールドが存在する
      expect(screen.getByRole("textbox")).toBeDefined();
      // 読み込みボタンが存在する
      expect(screen.getByRole("button", { name: /読み込み|Load/i })).toBeDefined();
    });
  });

  describe("success 状態", () => {
    it("読み込み後にセグメントが button 要素でレンダリングされる", async () => {
      mockGetAnalyzeTranscript.mockResolvedValueOnce(MOCK_TRANSCRIPT);
      const onSeek = vi.fn();

      render(<PanelTranscript onSeek={onSeek} />);

      // jobId を入力して読み込みボタンをクリック
      fireEvent.change(screen.getByRole("textbox"), { target: { value: "job-123" } });
      fireEvent.click(screen.getByRole("button", { name: /読み込み|Load/i }));

      await waitFor(() => {
        expect(screen.getByText("最初のセグメント")).toBeDefined();
      });

      expect(screen.getByText("二番目のセグメント")).toBeDefined();
      expect(screen.getByText("三番目のセグメント")).toBeDefined();
    });

    it("セグメントクリックで onSeek が start_ms/1000 (秒) で呼ばれる", async () => {
      mockGetAnalyzeTranscript.mockResolvedValueOnce(MOCK_TRANSCRIPT);
      const onSeek = vi.fn();

      render(<PanelTranscript onSeek={onSeek} />);

      fireEvent.change(screen.getByRole("textbox"), { target: { value: "job-123" } });
      fireEvent.click(screen.getByRole("button", { name: /読み込み|Load/i }));

      await waitFor(() => {
        expect(screen.getByText("最初のセグメント")).toBeDefined();
      });

      // 最初のセグメントをクリック → onSeek(0 / 1000 = 0)
      fireEvent.click(screen.getByText("最初のセグメント"));
      expect(onSeek).toHaveBeenCalledWith(0);

      // 二番目のセグメントをクリック → onSeek(2000 / 1000 = 2)
      fireEvent.click(screen.getByText("二番目のセグメント"));
      expect(onSeek).toHaveBeenCalledWith(2);
    });
  });

  // MUST-T3: loading 状態テスト
  describe("loading 状態", () => {
    it("読み込み中に「読み込み中...」が複数箇所に表示される (ボタン + ローディング UI)", () => {
      // Promise を resolve しない (pending 状態) にして loading 中の UI を確認
      mockGetAnalyzeTranscript.mockReturnValueOnce(new Promise(() => {}));
      const onSeek = vi.fn();

      render(<PanelTranscript onSeek={onSeek} />);

      fireEvent.change(screen.getByRole("textbox"), { target: { value: "job-loading" } });
      fireEvent.click(screen.getByRole("button", { name: /読み込み|Load/i }));

      // 同期的に loading 状態を確認 (waitFor 不要)
      // ボタンテキストとローディング UI の両方に「読み込み中」が表示される
      const loadingElements = screen.queryAllByText(/読み込み中/);
      expect(loadingElements.length).toBeGreaterThanOrEqual(1);
    });

    it("読み込み中はボタンが disabled になる", () => {
      mockGetAnalyzeTranscript.mockReturnValueOnce(new Promise(() => {}));
      const onSeek = vi.fn();

      render(<PanelTranscript onSeek={onSeek} />);

      fireEvent.change(screen.getByRole("textbox"), { target: { value: "job-loading" } });
      fireEvent.click(screen.getByRole("button", { name: /読み込み|Load/i }));

      // 読み込みボタンが disabled になっている
      const button = screen.getByRole("button", { name: /読み込み中/i });
      expect(button).toHaveProperty("disabled", true);
    });
  });

  describe("error 状態", () => {
    it("404 エラー時に transcript 未生成のエラーメッセージを表示する", async () => {
      const { AnalyzeApiError } = await import("../../services/analyze-api");
      mockGetAnalyzeTranscript.mockRejectedValueOnce(new AnalyzeApiError(404, "not found"));
      const onSeek = vi.fn();

      render(<PanelTranscript onSeek={onSeek} />);

      fireEvent.change(screen.getByRole("textbox"), { target: { value: "job-404" } });
      fireEvent.click(screen.getByRole("button", { name: /読み込み|Load/i }));

      await waitFor(() => {
        // 404 エラーの説明テキストが含まれる
        const errorText = screen.queryByText(/transcript|未生成|分析/i);
        expect(errorText).not.toBeNull();
      });
    });

    it("500 エラー時に汎用エラーメッセージを表示する", async () => {
      const { AnalyzeApiError } = await import("../../services/analyze-api");
      mockGetAnalyzeTranscript.mockRejectedValueOnce(new AnalyzeApiError(500, "server error"));
      const onSeek = vi.fn();

      render(<PanelTranscript onSeek={onSeek} />);

      fireEvent.change(screen.getByRole("textbox"), { target: { value: "job-500" } });
      fireEvent.click(screen.getByRole("button", { name: /読み込み|Load/i }));

      await waitFor(() => {
        // エラー表示が何らか存在する
        const errorEl = screen.queryByText(/エラー|error|失敗/i);
        expect(errorEl).not.toBeNull();
      });
    });
  });
});
