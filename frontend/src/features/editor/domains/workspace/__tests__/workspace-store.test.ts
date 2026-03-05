import { afterEach, describe, expect, it, vi } from "vitest";

import { useWorkspaceStore } from "../state/workspace-store";

vi.mock("../services/workspace-api", () => ({
  loadWorkspaceFromApi: vi.fn(async () => null),
  saveWorkspaceToApi: vi.fn(async () => ({ savedAt: "2026-03-03T00:00:00.000Z" })),
}));

function resetStore() {
  useWorkspaceStore.setState({
    files: new Map(),
    directories: new Set(),
    activeFilePath: null,
    hydrationState: "idle",
    projectId: null,
    hasMultiTabConflict: false,
    remoteSaveState: "idle",
    lastRemoteSavedAt: null,
    remoteSaveError: null,
  });
}

afterEach(() => {
  resetStore();
});

describe("normalizePath — パストラバーサル防止", () => {
  it("../ を含むパスからトラバーサルセグメントを除去する", () => {
    const store = useWorkspaceStore.getState();
    store.createFile("../../secret.json", "bad");

    const files = useWorkspaceStore.getState().files;
    // "../../secret.json" → "secret.json" に正規化される
    expect(files.has("../../secret.json")).toBe(false);
    expect(files.has("secret.json")).toBe(true);
  });

  it("src/../../../etc/passwd のような深いトラバーサルも除去する", () => {
    const store = useWorkspaceStore.getState();
    store.createFile("src/../../../etc/passwd", "bad");

    const files = useWorkspaceStore.getState().files;
    expect(files.has("src/../../../etc/passwd")).toBe(false);
    // "src", "..", "..", "..", "etc", "passwd" → "src", "etc", "passwd"
    expect(files.has("src/etc/passwd")).toBe(true);
  });

  it(". セグメントも除去する", () => {
    const store = useWorkspaceStore.getState();
    store.createFile("./src/./file.ts", "content");

    const files = useWorkspaceStore.getState().files;
    expect(files.has("src/file.ts")).toBe(true);
  });

  it("正常なパスはそのまま保持する", () => {
    const store = useWorkspaceStore.getState();
    store.createFile("src/components/Button.tsx", "export default () => null;");

    const files = useWorkspaceStore.getState().files;
    expect(files.has("src/components/Button.tsx")).toBe(true);
  });

  it("deleteFile もトラバーサルパスを正規化する", () => {
    const store = useWorkspaceStore.getState();
    store.createFile("secret.json", "data");
    store.deleteFile("../../secret.json");

    const files = useWorkspaceStore.getState().files;
    expect(files.has("secret.json")).toBe(false);
  });

  it("renameFile もトラバーサルパスを正規化する", () => {
    const store = useWorkspaceStore.getState();
    store.createFile("old.ts", "content");
    store.renameFile("../old.ts", "../new.ts");

    const files = useWorkspaceStore.getState().files;
    expect(files.has("old.ts")).toBe(false);
    expect(files.has("new.ts")).toBe(true);
  });
});

describe("hydrationState フォールバック", () => {
  it("initFromTemplate 後は files が空でないことを確認", async () => {
    const store = useWorkspaceStore.getState();
    await store.initFromTemplate();

    const files = useWorkspaceStore.getState().files;
    expect(files.size).toBeGreaterThan(0);
  });
});

describe("createBinaryFile", () => {
  it("バイナリファイルを dataUrl/mimeType 付きで作成する", () => {
    const store = useWorkspaceStore.getState();
    const dataUrl = "data:image/png;base64,iVBOR...";
    store.createBinaryFile("public/media/test.png", dataUrl, "image/png");

    const file = useWorkspaceStore.getState().files.get("public/media/test.png");
    expect(file).toBeDefined();
    expect(file!.content).toBe("");
    expect(file!.language).toBe("binary");
    expect(file!.dataUrl).toBe(dataUrl);
    expect(file!.mimeType).toBe("image/png");
  });

  it("readOnly ファイルは上書きしない", () => {
    const store = useWorkspaceStore.getState();
    useWorkspaceStore.setState({
      files: new Map([
        ["public/media/locked.png", { path: "public/media/locked.png", content: "", language: "binary", readOnly: true }],
      ]),
    });

    store.createBinaryFile("public/media/locked.png", "data:new", "image/png");
    const file = useWorkspaceStore.getState().files.get("public/media/locked.png");
    expect(file!.dataUrl).toBeUndefined();
  });

  it("ディレクトリが自動生成される", () => {
    const store = useWorkspaceStore.getState();
    store.createBinaryFile("public/fonts/myfont.woff2", "data:font/woff2;base64,...", "font/woff2");

    const dirs = useWorkspaceStore.getState().directories;
    expect(dirs.has("public")).toBe(true);
    expect(dirs.has("public/fonts")).toBe(true);
  });
});

describe("inferLanguage — バイナリ拡張子判定", () => {
  it("画像拡張子で binary を返す", () => {
    const store = useWorkspaceStore.getState();
    store.createFile("test.png", "");
    expect(useWorkspaceStore.getState().files.get("test.png")!.language).toBe("binary");
  });

  it("動画拡張子で binary を返す", () => {
    const store = useWorkspaceStore.getState();
    store.createFile("video.mp4", "");
    expect(useWorkspaceStore.getState().files.get("video.mp4")!.language).toBe("binary");
  });

  it("音声拡張子で binary を返す", () => {
    const store = useWorkspaceStore.getState();
    store.createFile("audio.mp3", "");
    expect(useWorkspaceStore.getState().files.get("audio.mp3")!.language).toBe("binary");
  });

  it("フォント拡張子で binary を返す", () => {
    const store = useWorkspaceStore.getState();
    store.createFile("font.woff2", "");
    expect(useWorkspaceStore.getState().files.get("font.woff2")!.language).toBe("binary");
  });

  it("TypeScript 拡張子は typescript のまま", () => {
    const store = useWorkspaceStore.getState();
    store.createFile("src/app.tsx", "export default () => null;");
    expect(useWorkspaceStore.getState().files.get("src/app.tsx")!.language).toBe("typescript");
  });
});

describe("initFromTemplate — 初期ディレクトリ", () => {
  it("public/media, public/fonts, public/audio が含まれる", async () => {
    const store = useWorkspaceStore.getState();
    await store.initFromTemplate();

    const dirs = useWorkspaceStore.getState().directories;
    expect(dirs.has("public")).toBe(true);
    expect(dirs.has("public/media")).toBe(true);
    expect(dirs.has("public/fonts")).toBe(true);
    expect(dirs.has("public/audio")).toBe(true);
  });
});
