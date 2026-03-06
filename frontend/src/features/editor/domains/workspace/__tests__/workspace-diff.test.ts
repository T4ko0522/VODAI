import type { ApiWorkspaceFile } from "../services/workspace-api";
import type { WorkspaceFile } from "../state/workspace-store";
import { describe, expect, it } from "vitest";
import { computeWorkspaceDiff } from "../services/workspace-diff";

function makeLocal(path: string, content: string, overrides?: Partial<WorkspaceFile>): WorkspaceFile {
  return { path, content, language: "typescript", ...overrides };
}

function makeRemote(path: string, content: string, overrides?: Partial<ApiWorkspaceFile>): ApiWorkspaceFile {
  return { path, content, language: "typescript", ...overrides };
}

describe("computeWorkspaceDiff", () => {
  it("ローカルのみにファイルがある場合は added", () => {
    const local = new Map([["src/a.ts", makeLocal("src/a.ts", "const a = 1;")]]);
    const remote: ApiWorkspaceFile[] = [];

    const result = computeWorkspaceDiff(local, remote);

    expect(result.changes).toHaveLength(1);
    expect(result.changes[0]).toEqual({ path: "src/a.ts", status: "added", isBinary: false });
    expect(result.addedCount).toBe(1);
    expect(result.modifiedCount).toBe(0);
    expect(result.deletedCount).toBe(0);
  });

  it("リモートのみにファイルがある場合は deleted", () => {
    const local = new Map<string, WorkspaceFile>();
    const remote = [makeRemote("src/b.ts", "const b = 2;")];

    const result = computeWorkspaceDiff(local, remote);

    expect(result.changes).toHaveLength(1);
    expect(result.changes[0]).toEqual({ path: "src/b.ts", status: "deleted", isBinary: false });
    expect(result.addedCount).toBe(0);
    expect(result.modifiedCount).toBe(0);
    expect(result.deletedCount).toBe(1);
  });

  it("両方にあり content が異なる場合は modified", () => {
    const local = new Map([["src/c.ts", makeLocal("src/c.ts", "const c = 3;")]]);
    const remote = [makeRemote("src/c.ts", "const c = 999;")];

    const result = computeWorkspaceDiff(local, remote);

    expect(result.changes).toHaveLength(1);
    expect(result.changes[0]).toEqual({ path: "src/c.ts", status: "modified", isBinary: false });
    expect(result.modifiedCount).toBe(1);
  });

  it("両方にあり content が同一の場合はリストに含まれない", () => {
    const local = new Map([["src/d.ts", makeLocal("src/d.ts", "const d = 4;")]]);
    const remote = [makeRemote("src/d.ts", "const d = 4;")];

    const result = computeWorkspaceDiff(local, remote);

    expect(result.changes).toHaveLength(0);
    expect(result.addedCount).toBe(0);
    expect(result.modifiedCount).toBe(0);
    expect(result.deletedCount).toBe(0);
  });

  it("バイナリファイルの dataUrl で比較する", () => {
    const local = new Map([
      ["public/media/img.png", makeLocal("public/media/img.png", "", { language: "binary", dataUrl: "data:image/png;base64,AAA" })],
    ]);
    const remote = [
      makeRemote("public/media/img.png", "", { language: "binary", data_url: "data:image/png;base64,BBB" }),
    ];

    const result = computeWorkspaceDiff(local, remote);

    expect(result.changes).toHaveLength(1);
    expect(result.changes[0]).toEqual({ path: "public/media/img.png", status: "modified", isBinary: true });
  });

  it("バイナリファイルの dataUrl が同一の場合はリストに含まれない", () => {
    const local = new Map([
      ["public/media/img.png", makeLocal("public/media/img.png", "", { language: "binary", dataUrl: "data:image/png;base64,AAA" })],
    ]);
    const remote = [
      makeRemote("public/media/img.png", "", { language: "binary", data_url: "data:image/png;base64,AAA" }),
    ];

    const result = computeWorkspaceDiff(local, remote);

    expect(result.changes).toHaveLength(0);
  });

  it("空 Map / 空配列 → 空結果", () => {
    const result = computeWorkspaceDiff(new Map(), []);

    expect(result.changes).toHaveLength(0);
    expect(result.addedCount).toBe(0);
    expect(result.modifiedCount).toBe(0);
    expect(result.deletedCount).toBe(0);
  });

  it("複合ケース: added / modified / deleted が混在", () => {
    const local = new Map([
      ["src/new.ts", makeLocal("src/new.ts", "new file")],
      ["src/changed.ts", makeLocal("src/changed.ts", "changed content")],
      ["src/same.ts", makeLocal("src/same.ts", "same content")],
    ]);
    const remote = [
      makeRemote("src/changed.ts", "original content"),
      makeRemote("src/same.ts", "same content"),
      makeRemote("src/removed.ts", "removed file"),
    ];

    const result = computeWorkspaceDiff(local, remote);

    expect(result.addedCount).toBe(1);
    expect(result.modifiedCount).toBe(1);
    expect(result.deletedCount).toBe(1);
    expect(result.changes).toHaveLength(3);

    const added = result.changes.find(c => c.status === "added");
    expect(added?.path).toBe("src/new.ts");

    const modified = result.changes.find(c => c.status === "modified");
    expect(modified?.path).toBe("src/changed.ts");

    const deleted = result.changes.find(c => c.status === "deleted");
    expect(deleted?.path).toBe("src/removed.ts");
  });

  it("結果がパスでソートされている", () => {
    const local = new Map([
      ["z.ts", makeLocal("z.ts", "z")],
      ["a.ts", makeLocal("a.ts", "a")],
      ["m.ts", makeLocal("m.ts", "m")],
    ]);
    const remote: ApiWorkspaceFile[] = [];

    const result = computeWorkspaceDiff(local, remote);

    const paths = result.changes.map(c => c.path);
    expect(paths).toEqual(["a.ts", "m.ts", "z.ts"]);
  });
});
