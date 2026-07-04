// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { usePreviewFullscreen } from "./use-preview-fullscreen";

function setFullscreenElement(value: Element | null): void {
  Object.defineProperty(document, "fullscreenElement", {
    configurable: true,
    value,
  });
}

afterEach(() => {
  setFullscreenElement(null);
  Reflect.deleteProperty(document, "exitFullscreen");
  document.body.replaceChildren();
});

function setup() {
  const { result } = renderHook(() => usePreviewFullscreen());
  const container = document.createElement("div");
  document.body.appendChild(container);
  result.current.containerRef.current = container;
  return { result, container };
}

describe("usePreviewFullscreen", () => {
  it("toggleFullscreen で対象要素の requestFullscreen を呼ぶ", () => {
    const { result, container } = setup();
    const requestFullscreen = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(container, "requestFullscreen", {
      configurable: true,
      value: requestFullscreen,
    });

    act(() => {
      result.current.toggleFullscreen();
    });

    expect(requestFullscreen).toHaveBeenCalledOnce();
  });

  it("フルスクリーン中の toggleFullscreen は exitFullscreen を呼ぶ", () => {
    const { result, container } = setup();
    const exitFullscreen = vi.fn().mockResolvedValue(undefined);
    setFullscreenElement(container);
    Object.defineProperty(document, "exitFullscreen", {
      configurable: true,
      value: exitFullscreen,
    });

    act(() => {
      result.current.toggleFullscreen();
    });

    expect(exitFullscreen).toHaveBeenCalledOnce();
  });

  it("requestFullscreen が reject してもエラーを送出しない", async () => {
    const { result, container } = setup();
    const requestFullscreen = vi.fn().mockRejectedValue(new DOMException("denied"));
    Object.defineProperty(container, "requestFullscreen", {
      configurable: true,
      value: requestFullscreen,
    });

    expect(() => {
      act(() => {
        result.current.toggleFullscreen();
      });
    }).not.toThrow();

    expect(requestFullscreen).toHaveBeenCalledOnce();
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.isFullscreen).toBe(false);
  });

  it("exitFullscreen が reject してもエラーを送出しない", async () => {
    const { result, container } = setup();
    const exitFullscreen = vi.fn().mockRejectedValue(new DOMException("denied"));
    setFullscreenElement(container);
    Object.defineProperty(document, "exitFullscreen", {
      configurable: true,
      value: exitFullscreen,
    });

    expect(() => {
      act(() => {
        result.current.toggleFullscreen();
      });
    }).not.toThrow();

    expect(exitFullscreen).toHaveBeenCalledOnce();
    await act(async () => {
      await Promise.resolve();
    });
  });

  it("fullscreenchange で isFullscreen が切り替わる", () => {
    const { result, container } = setup();
    expect(result.current.isFullscreen).toBe(false);

    setFullscreenElement(container);
    act(() => {
      document.dispatchEvent(new Event("fullscreenchange"));
    });
    expect(result.current.isFullscreen).toBe(true);

    setFullscreenElement(null);
    act(() => {
      document.dispatchEvent(new Event("fullscreenchange"));
    });
    expect(result.current.isFullscreen).toBe(false);
  });

  it("containerRef 未設定なら toggleFullscreen は何もしない", () => {
    const { result } = renderHook(() => usePreviewFullscreen());

    expect(() => {
      act(() => {
        result.current.toggleFullscreen();
      });
    }).not.toThrow();
    expect(result.current.isFullscreen).toBe(false);
  });
});
