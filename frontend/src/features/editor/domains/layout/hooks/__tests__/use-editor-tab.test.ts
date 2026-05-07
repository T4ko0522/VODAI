import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useEditorTab } from "../use-editor-tab";

describe("useEditorTab", () => {
  it("ファイルパスが null の場合は preview を返す", () => {
    const { result } = renderHook(() => useEditorTab(null));
    expect(result.current.editorTab).toBe("preview");
  });

  it("ファイルパスがある場合はデフォルトで code を返す", () => {
    const { result } = renderHook(() => useEditorTab("src/index.ts"));
    expect(result.current.editorTab).toBe("code");
  });

  it("setEditorTab でタブを変更できる", () => {
    const { result } = renderHook(() => useEditorTab("src/index.ts"));
    act(() => {
      result.current.setEditorTab("preview");
    });
    expect(result.current.editorTab).toBe("preview");
  });

  it("setEditorTab に関数を渡して現在値に基づいて変更できる", () => {
    const { result } = renderHook(() => useEditorTab("src/index.ts"));
    act(() => {
      result.current.setEditorTab(current => current === "code" ? "preview" : "code");
    });
    expect(result.current.editorTab).toBe("preview");
  });

  it("ファイルパスが null のとき setEditorTab は何もしない", () => {
    const { result } = renderHook(() => useEditorTab(null));
    act(() => {
      result.current.setEditorTab("code");
    });
    expect(result.current.editorTab).toBe("preview");
  });

  it("ファイルパスごとにタブ状態を保持する", () => {
    const { result, rerender } = renderHook(
      ({ path }: { path: string | null }) => useEditorTab(path),
      { initialProps: { path: "a.ts" } },
    );
    act(() => {
      result.current.setEditorTab("preview");
    });
    expect(result.current.editorTab).toBe("preview");

    rerender({ path: "b.ts" });
    expect(result.current.editorTab).toBe("code");

    rerender({ path: "a.ts" });
    expect(result.current.editorTab).toBe("preview");
  });
});
