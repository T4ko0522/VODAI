import type { WorkspaceFile } from "../state/workspace-store";

import * as idbMock from "idb-keyval";
import { afterEach, describe, expect, it, vi } from "vitest";

import { clearWorkspace, loadWorkspace, saveWorkspace } from "../services/workspace-persistence";

vi.mock("idb-keyval", () => {
  const store = new Map<string, unknown>();
  return {
    get: vi.fn(async (key: string) => store.get(key)),
    set: vi.fn(async (key: string, value: unknown) => { store.set(key, value); }),
    del: vi.fn(async (key: string) => { store.delete(key); }),
    __store: store,
  };
});

const mockStore = (idbMock as unknown as { __store: Map<string, unknown> }).__store;

afterEach(() => {
  mockStore.clear();
  vi.clearAllMocks();
});

describe("loadWorkspace", () => {
  it("データなしの場合 null を返す", async () => {
    const result = await loadWorkspace("test-project");
    expect(result).toBeNull();
  });

  it("正常データを復元する", async () => {
    const data = {
      schemaVersion: 1 as const,
      files: [{ path: "src/index.ts", content: "hello", language: "typescript" }],
      directories: ["src"],
      activeFilePath: "src/index.ts",
      savedAt: Date.now(),
    };
    mockStore.set("workspace:proj-1", data);

    const result = await loadWorkspace("proj-1");
    expect(result).toEqual(data);
  });

  it("未対応のスキーマバージョンの場合 null を返す", async () => {
    const data = {
      schemaVersion: 999,
      files: [],
      directories: [],
      activeFilePath: null,
      savedAt: Date.now(),
    };
    mockStore.set("workspace:proj-2", data);

    const result = await loadWorkspace("proj-2");
    expect(result).toBeNull();
  });

  it("例外発生時に null を返す", async () => {
    vi.mocked(idbMock.get).mockRejectedValueOnce(new Error("IndexedDB error"));
    const result = await loadWorkspace("proj-err");
    expect(result).toBeNull();
  });
});

describe("saveWorkspace", () => {
  it("Map/Set を正しくシリアライズして保存する", async () => {
    const files = new Map<string, WorkspaceFile>([
      ["src/a.ts", { path: "src/a.ts", content: "const a = 1;", language: "typescript" }],
      ["src/b.tsx", { path: "src/b.tsx", content: "<div/>", language: "typescript", readOnly: true }],
    ]);
    const directories = new Set(["src"]);

    await saveWorkspace("proj-save", files, directories, "src/a.ts");

    const saved = mockStore.get("workspace:proj-save") as {
      schemaVersion: number
      files: Array<{ path: string, content: string, language: string, readOnly?: boolean }>
      directories: string[]
      activeFilePath: string | null
      savedAt: number
    };

    expect(saved.schemaVersion).toBe(1);
    expect(saved.files).toHaveLength(2);
    expect(saved.files[0]).toEqual({ path: "src/a.ts", content: "const a = 1;", language: "typescript" });
    expect(saved.files[1]).toEqual({ path: "src/b.tsx", content: "<div/>", language: "typescript", readOnly: true });
    expect(saved.directories).toEqual(["src"]);
    expect(saved.activeFilePath).toBe("src/a.ts");
    expect(saved.savedAt).toBeGreaterThan(0);
  });
});

describe("saveWorkspace — バイナリファイル", () => {
  it("dataUrl/mimeType を含めてシリアライズする", async () => {
    const files = new Map<string, WorkspaceFile>([
      ["public/media/img.png", {
        path: "public/media/img.png",
        content: "",
        language: "binary",
        dataUrl: "data:image/png;base64,abc",
        mimeType: "image/png",
      }],
    ]);
    const directories = new Set(["public", "public/media"]);

    await saveWorkspace("proj-bin", files, directories, null);

    const saved = mockStore.get("workspace:proj-bin") as {
      files: Array<{ path: string, dataUrl?: string, mimeType?: string }>
    };

    expect(saved.files).toHaveLength(1);
    expect(saved.files[0].dataUrl).toBe("data:image/png;base64,abc");
    expect(saved.files[0].mimeType).toBe("image/png");
  });
});

describe("loadWorkspace — バイナリファイル", () => {
  it("dataUrl/mimeType を復元する", async () => {
    const data = {
      schemaVersion: 1 as const,
      files: [{
        path: "public/fonts/font.woff2",
        content: "",
        language: "binary",
        dataUrl: "data:font/woff2;base64,xyz",
        mimeType: "font/woff2",
      }],
      directories: ["public", "public/fonts"],
      activeFilePath: null,
      savedAt: Date.now(),
    };
    mockStore.set("workspace:proj-bin-load", data);

    const result = await loadWorkspace("proj-bin-load");
    expect(result).not.toBeNull();
    expect(result!.files[0].dataUrl).toBe("data:font/woff2;base64,xyz");
    expect(result!.files[0].mimeType).toBe("font/woff2");
  });
});

describe("clearWorkspace", () => {
  it("指定 projectId のデータを削除する", async () => {
    mockStore.set("workspace:proj-del", { schemaVersion: 1 });
    await clearWorkspace("proj-del");
    expect(idbMock.del).toHaveBeenCalledWith("workspace:proj-del");
  });

  it("scratch はスコープ付きキーに保存する", async () => {
    const files = new Map<string, WorkspaceFile>([
      ["src/a.ts", { path: "src/a.ts", content: "const a = 1;", language: "typescript" }],
    ]);
    const directories = new Set(["src"]);

    await saveWorkspace("__scratch__", files, directories, "src/a.ts");

    // jsdom 環境では sessionStorage が利用可能なので __scratch__:<uuid> キーになる
    const scratchKey = [...mockStore.keys()].find(k => k.startsWith("workspace:__scratch__:"));
    expect(scratchKey).toBeTruthy();
  });
});
