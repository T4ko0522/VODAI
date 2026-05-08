import type { WorkspaceFile } from "../../state/workspace-store";
import type { ApiWorkspaceFile } from "../workspace-api";
import { describe, expect, it } from "vitest";
import { computeWorkspaceDiff } from "../workspace-diff";

function makeLocal(path: string, content: string, overrides?: Partial<WorkspaceFile>): [string, WorkspaceFile] {
  return [path, { path, content, language: "typescript", ...overrides }];
}

function makeRemote(path: string, content: string, overrides?: Partial<ApiWorkspaceFile>): ApiWorkspaceFile {
  return { path, content, language: "typescript", ...overrides };
}

describe("computeWorkspaceDiff", () => {
  it("同一ファイルは変更なし", () => {
    const local = new Map([makeLocal("a.ts", "hello")]);
    const remote = [makeRemote("a.ts", "hello")];
    const result = computeWorkspaceDiff(local, remote);
    expect(result.changes).toHaveLength(0);
    expect(result.addedCount).toBe(0);
    expect(result.modifiedCount).toBe(0);
    expect(result.deletedCount).toBe(0);
  });

  it("ローカルのみのファイルは added", () => {
    const local = new Map([makeLocal("a.ts", "hello")]);
    const result = computeWorkspaceDiff(local, []);
    expect(result.changes).toHaveLength(1);
    expect(result.changes[0]!.status).toBe("added");
    expect(result.addedCount).toBe(1);
  });

  it("リモートのみのファイルは deleted", () => {
    const local = new Map<string, WorkspaceFile>();
    const remote = [makeRemote("a.ts", "hello")];
    const result = computeWorkspaceDiff(local, remote);
    expect(result.changes).toHaveLength(1);
    expect(result.changes[0]!.status).toBe("deleted");
    expect(result.deletedCount).toBe(1);
  });

  it("内容が異なるファイルは modified", () => {
    const local = new Map([makeLocal("a.ts", "new content")]);
    const remote = [makeRemote("a.ts", "old content")];
    const result = computeWorkspaceDiff(local, remote);
    expect(result.changes).toHaveLength(1);
    expect(result.changes[0]!.status).toBe("modified");
    expect(result.modifiedCount).toBe(1);
  });

  it("複数の変更を正しく分類する", () => {
    const local = new Map([
      makeLocal("added.ts", "new file"),
      makeLocal("same.ts", "unchanged"),
      makeLocal("changed.ts", "modified content"),
    ]);
    const remote = [
      makeRemote("same.ts", "unchanged"),
      makeRemote("changed.ts", "original content"),
      makeRemote("removed.ts", "deleted file"),
    ];
    const result = computeWorkspaceDiff(local, remote);
    expect(result.addedCount).toBe(1);
    expect(result.modifiedCount).toBe(1);
    expect(result.deletedCount).toBe(1);
    expect(result.changes).toHaveLength(3);
  });

  it("バイナリファイルは dataUrl で比較する", () => {
    const local = new Map([makeLocal("img.png", "", { language: "binary", dataUrl: "data:image/png;base64,AAA" })]);
    const remote = [makeRemote("img.png", "", { language: "binary", data_url: "data:image/png;base64,BBB" })];
    const result = computeWorkspaceDiff(local, remote);
    expect(result.changes).toHaveLength(1);
    expect(result.changes[0]!.status).toBe("modified");
    expect(result.changes[0]!.isBinary).toBe(true);
  });

  it("同じ dataUrl のバイナリファイルは変更なし", () => {
    const dataUrl = "data:image/png;base64,AAA";
    const local = new Map([makeLocal("img.png", "", { language: "binary", dataUrl })]);
    const remote = [makeRemote("img.png", "", { language: "binary", data_url: dataUrl })];
    const result = computeWorkspaceDiff(local, remote);
    expect(result.changes).toHaveLength(0);
  });

  it("変更はパスでソートされる", () => {
    const local = new Map([
      makeLocal("c.ts", "c"),
      makeLocal("a.ts", "a"),
      makeLocal("b.ts", "b"),
    ]);
    const result = computeWorkspaceDiff(local, []);
    expect(result.changes.map(c => c.path)).toEqual(["a.ts", "b.ts", "c.ts"]);
  });

  it("空のローカルとリモートで変更なし", () => {
    const result = computeWorkspaceDiff(new Map(), []);
    expect(result.changes).toHaveLength(0);
  });
});
