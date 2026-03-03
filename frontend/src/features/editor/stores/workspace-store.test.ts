import { afterEach, describe, expect, it, vi } from "vitest";

import { useWorkspaceStore } from "./workspace-store";

vi.mock("../utils/workspace-api", () => ({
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
  it("initFromTemplate 後は files が空でないことを確認", () => {
    const store = useWorkspaceStore.getState();
    store.initFromTemplate();

    const files = useWorkspaceStore.getState().files;
    expect(files.size).toBeGreaterThan(0);
  });
});
