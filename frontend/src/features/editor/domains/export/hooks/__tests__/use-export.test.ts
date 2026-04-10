// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useExportStore } from "../../state/export-store";
import { useExportActions, useExportPolling } from "../use-export";

const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

beforeEach(() => {
  vi.useFakeTimers();
  useExportStore.getState().reset();
  mockFetch.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("useExportPolling", () => {
  it("status が idle のときはポーリングしない", () => {
    const { unmount } = renderHook(() => useExportPolling());
    vi.advanceTimersByTime(10_000);
    expect(mockFetch).not.toHaveBeenCalled();
    unmount();
  });

  it("status が queued のとき 3秒間隔でポーリングする", async () => {
    useExportStore.setState({ jobId: "job-1", status: "queued" });
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ status: "queued" }),
    });

    const { unmount } = renderHook(() => useExportPolling());

    await act(async () => {
      vi.advanceTimersByTime(3100);
    });
    // 3秒で1回ポーリング
    expect(mockFetch).toHaveBeenCalled();
    const firstCount = mockFetch.mock.calls.length;

    await act(async () => {
      vi.advanceTimersByTime(3000);
    });
    // さらに3秒でもう1回
    expect(mockFetch.mock.calls.length).toBeGreaterThan(firstCount);
    unmount();
  });

  it("status が done に変わるとポーリングが停止する", async () => {
    useExportStore.setState({ jobId: "job-1", status: "queued" });
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ status: "queued" }),
    });

    const { unmount } = renderHook(() => useExportPolling());

    await act(async () => {
      vi.advanceTimersByTime(3100);
    });
    const callsBeforeDone = mockFetch.mock.calls.length;

    // status を done に変更
    act(() => {
      useExportStore.setState({ status: "done" });
    });

    await act(async () => {
      vi.advanceTimersByTime(10_000);
    });
    // done 以降は追加の呼び出しなし
    expect(mockFetch.mock.calls.length).toBe(callsBeforeDone);
    unmount();
  });

  it("アンマウント時にインターバルがクリアされる", () => {
    useExportStore.setState({ jobId: "job-1", status: "running" });
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ status: "running" }),
    });

    const { unmount } = renderHook(() => useExportPolling());
    unmount();

    mockFetch.mockClear();
    vi.advanceTimersByTime(10_000);
    expect(mockFetch).not.toHaveBeenCalled();
  });
});

describe("useExportActions", () => {
  it("projectId が null のとき startExport は何もしない", async () => {
    vi.useRealTimers();
    const { result } = renderHook(() => useExportActions(null));
    await act(async () => {
      await result.current.startExport();
    });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("projectId があるとき startExport がストアの startExport を呼ぶ", async () => {
    vi.useRealTimers();
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ job_id: "new-job" }),
    });

    const { result } = renderHook(() => useExportActions("proj-1"));
    await act(async () => {
      await result.current.startExport();
    });

    expect(mockFetch).toHaveBeenCalledWith(
      "/api/v1/export/render",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("cancelExport / retryExport / reset がストアのアクションを返す", () => {
    const { result } = renderHook(() => useExportActions("proj-1"));
    expect(typeof result.current.cancelExport).toBe("function");
    expect(typeof result.current.retryExport).toBe("function");
    expect(typeof result.current.reset).toBe("function");
  });
});
