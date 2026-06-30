import type { RemoteWorkspacePayload } from "../services/workspace-api";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useWorkspaceStore } from "../state/workspace-store";

const {
  loadWorkspaceFromApiMock,
  saveWorkspaceToApiMock,
} = vi.hoisted(() => ({
  loadWorkspaceFromApiMock: vi.fn<(projectId: string) => Promise<RemoteWorkspacePayload | null>>(async () => null),
  saveWorkspaceToApiMock: vi.fn(async () => ({ savedAt: "2026-03-03T00:00:00.000Z" })),
}));

vi.mock("../services/workspace-api", () => ({
  loadWorkspaceFromApi: loadWorkspaceFromApiMock,
  saveWorkspaceToApi: saveWorkspaceToApiMock,
}));

function resetStore() {
  useWorkspaceStore.setState({
    files: new Map(),
    directories: new Set(),
    activeFilePath: null,
    hydrationState: "idle",
    projectId: null,
    remoteSaveState: "idle",
    lastRemoteSavedAt: null,
    remoteSaveError: null,
  });
}

afterEach(() => {
  vi.clearAllMocks();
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
  it("public と legacy media/font/audio ディレクトリを初期作成しない", async () => {
    const store = useWorkspaceStore.getState();
    await store.initFromTemplate();

    const files = useWorkspaceStore.getState().files;
    const dirs = useWorkspaceStore.getState().directories;
    expect(files.has("public/remotion.png")).toBe(false);
    expect(files.has("public/vodai.png")).toBe(false);
    expect(dirs.has("public")).toBe(false);
    expect(dirs.has("public/media")).toBe(false);
    expect(dirs.has("public/fonts")).toBe(false);
    expect(dirs.has("public/audio")).toBe(false);
  });
});

describe("hydrateWorkspace — legacy public entries", () => {
  it("旧 workspace の public media/audio/fonts とテンプレート画像を読み込み時に除外する", async () => {
    loadWorkspaceFromApiMock.mockResolvedValueOnce({
      savedAt: "2026-03-03T00:00:00.000Z",
      files: [
        { path: "src/Root.tsx", content: "export const Root = () => null;", language: "typescript" },
        { path: "public/media/old.png", content: "", language: "binary", data_url: "https://example.com/old.png", mime_type: "image/png" },
        { path: "public/audio/old.mp3", content: "", language: "binary", data_url: "https://example.com/old.mp3", mime_type: "audio/mpeg" },
        { path: "public/fonts/old.woff2", content: "", language: "binary", data_url: "https://example.com/old.woff2", mime_type: "font/woff2" },
        { path: "public/remotion.png", content: "", language: "binary", data_url: "https://example.com/remotion.png", mime_type: "image/png" },
        { path: "public/vodai.png", content: "", language: "binary", data_url: "https://example.com/vodai.png", mime_type: "image/png" },
      ],
    });

    await useWorkspaceStore.getState().hydrateWorkspace("72e5f82b-2dd0-4d1e-a5b8-7ce95eb601b6");

    const files = useWorkspaceStore.getState().files;
    expect(files.has("src/Root.tsx")).toBe(true);
    expect(files.has("public/media/old.png")).toBe(false);
    expect(files.has("public/audio/old.mp3")).toBe(false);
    expect(files.has("public/fonts/old.woff2")).toBe(false);
    expect(files.has("public/remotion.png")).toBe(false);
    expect(files.has("public/vodai.png")).toBe(false);
  });
});
