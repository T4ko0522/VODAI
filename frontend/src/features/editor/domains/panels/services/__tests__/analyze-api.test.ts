/**
 * F-G-01: 文字起こしパネル + F-G-03: シーン Storyboard — analyze-api fetch テスト
 * SSoT: docs/plans/2026-05-25-m2-p0-implementation/2_plan.md §1 F-G-01, F-G-03
 * AC: 0_acceptance.md AC-7, AC-8
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AnalyzeApiError, getAnalyzeShots, getAnalyzeTranscript } from "../analyze-api";

const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

beforeEach(() => {
  mockFetch.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// F-G-01: getAnalyzeTranscript
// ---------------------------------------------------------------------------
describe("getAnalyzeTranscript", () => {
  it("getAnalyzeTranscript が analyze-api.ts からエクスポートされている", async () => {
    expect(typeof getAnalyzeTranscript).toBe("function");
  });

  it("200 → TranscriptResult を返す", async () => {
    const mockTranscript = {
      language: "ja",
      duration_ms: 30000,
      model: "voxtral-mini",
      segments: [
        { start_ms: 0, end_ms: 2000, text: "こんにちは", speaker_id: "SPEAKER_00" },
        { start_ms: 2000, end_ms: 5000, text: "世界", speaker_id: "SPEAKER_01" },
      ],
      words: [],
    };

    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(mockTranscript),
    });

    const result = await getAnalyzeTranscript("job-123");

    expect(result.language).toBe("ja");
    expect(result.duration_ms).toBe(30000);
    expect(result.model).toBe("voxtral-mini");
    expect(result.segments).toHaveLength(2);
    expect(result.segments[0]?.text).toBe("こんにちは");
  });

  it("正しい URL に fetch を呼ぶ", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({
        language: "ja",
        duration_ms: 0,
        model: "test",
        segments: [],
      }),
    });

    await getAnalyzeTranscript("job-abc");

    expect(mockFetch).toHaveBeenCalledWith(
      "/api/v1/analyze/job-abc/result/transcript",
      expect.objectContaining({ credentials: "include" }),
    );
  });

  it("404 → AnalyzeApiError (status=404) をスローする", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 404,
      statusText: "Not Found",
      text: () => Promise.resolve("transcript not found"),
    });

    await expect(getAnalyzeTranscript("job-404")).rejects.toSatisfy(
      (e: unknown) => e instanceof AnalyzeApiError && e.status === 404,
    );
  });

  it("500 → AnalyzeApiError (status=500) をスローする", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      statusText: "Internal Server Error",
      text: () => Promise.resolve("server error"),
    });

    await expect(getAnalyzeTranscript("job-500")).rejects.toSatisfy(
      (e: unknown) => e instanceof AnalyzeApiError && e.status === 500,
    );
  });
});

// ---------------------------------------------------------------------------
// F-G-03: getAnalyzeShots
// ---------------------------------------------------------------------------
describe("getAnalyzeShots", () => {
  it("getAnalyzeShots が analyze-api.ts からエクスポートされている", async () => {
    expect(typeof getAnalyzeShots).toBe("function");
  });

  it("200 → ShotsResult を返す", async () => {
    const mockShots = {
      detector: "ContentDetector",
      threshold: 0.27,
      shots: [
        { start_ms: 0, end_ms: 1234 },
        { start_ms: 1234, end_ms: 3456 },
        { start_ms: 3456, end_ms: 6000 },
      ],
      cut_points_ms: [1234, 3456],
    };

    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(mockShots),
    });

    const result = await getAnalyzeShots("job-shots");

    expect(result.detector).toBe("ContentDetector");
    expect(result.threshold).toBe(0.27);
    expect(result.shots).toHaveLength(3);
    expect(result.shots[0]?.start_ms).toBe(0);
    expect(result.shots[0]?.end_ms).toBe(1234);
    expect(result.cut_points_ms).toEqual([1234, 3456]);
  });

  it("正しい URL に fetch を呼ぶ", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({
        detector: "test",
        threshold: 0.27,
        shots: [],
        cut_points_ms: [],
      }),
    });

    await getAnalyzeShots("job-xyz");

    expect(mockFetch).toHaveBeenCalledWith(
      "/api/v1/analyze/job-xyz/result/shots",
      expect.objectContaining({ credentials: "include" }),
    );
  });

  it("404 → AnalyzeApiError (status=404) をスローする", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 404,
      statusText: "Not Found",
      text: () => Promise.resolve("shots not found"),
    });

    await expect(getAnalyzeShots("job-404")).rejects.toSatisfy(
      (e: unknown) => e instanceof AnalyzeApiError && e.status === 404,
    );
  });

  it("500 → AnalyzeApiError (status=500) をスローする", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      statusText: "Internal Server Error",
      text: () => Promise.resolve("error"),
    });

    await expect(getAnalyzeShots("job-500")).rejects.toSatisfy(
      (e: unknown) => e instanceof AnalyzeApiError && e.status === 500,
    );
  });
});
