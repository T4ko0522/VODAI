import { describe, expect, it } from "vitest";

import {
  isSafeFilePath,
  SaveWorkspaceRequestSchema,
  WorkspaceManifestSchema,
} from "./schema";

// ---------------------------------------------------------------------------
// isSafeFilePath
// ---------------------------------------------------------------------------

describe("isSafeFilePath", () => {
  describe("有効なパス", () => {
    it.each([
      "src/Composition.tsx",
      "package.json",
      "tsconfig.json",
      "src/styles/global.css",
      "a",
      "dir/sub/deep/file.ts",
      "file-name.tsx",
      "file_name.ts",
    ])("%s", (p) => {
      expect(isSafeFilePath(p)).toBe(true);
    });
  });

  describe("無効なパス", () => {
    it("空文字は拒否", () => expect(isSafeFilePath("")).toBe(false));
    it("絶対パスは拒否", () => expect(isSafeFilePath("/etc/passwd")).toBe(false));
    it("../ を含むパスは拒否", () => expect(isSafeFilePath("../secret.json")).toBe(false));
    it("深いトラバーサルは拒否", () => expect(isSafeFilePath("../../etc/passwd")).toBe(false));
    it("埋め込みトラバーサルは拒否", () => expect(isSafeFilePath("src/../../etc")).toBe(false));
    it("null バイトは拒否", () => expect(isSafeFilePath("file\0name.ts")).toBe(false));
    it("スペースを含むパスは拒否", () => expect(isSafeFilePath("file name.ts")).toBe(false));
  });
});

// ---------------------------------------------------------------------------
// SaveWorkspaceRequestSchema
// ---------------------------------------------------------------------------

describe("SaveWorkspaceRequestSchema", () => {
  const validFile = {
    path: "src/Composition.tsx",
    content: "export const App = () => null;",
    language: "typescript",
  };

  it("有効なリクエスト（1ファイル）", () => {
    const result = SaveWorkspaceRequestSchema.safeParse({ files: [validFile] });
    expect(result.success).toBe(true);
  });

  it("有効なリクエスト（複数ファイル）", () => {
    const files = [
      validFile,
      { path: "src/styles/global.css", content: "@import tailwindcss;", language: "css" },
      { path: "package.json", content: "{\"name\":\"test\"}", language: "json" },
    ];
    const result = SaveWorkspaceRequestSchema.safeParse({ files });
    expect(result.success).toBe(true);
  });

  it("files が空配列 → 無効", () => {
    expect(SaveWorkspaceRequestSchema.safeParse({ files: [] }).success).toBe(false);
  });

  it("files キーなし → 無効", () => {
    expect(SaveWorkspaceRequestSchema.safeParse({}).success).toBe(false);
  });

  it("1ファイルが 500KB を超える → 無効", () => {
    const bigContent = "x".repeat(500 * 1024 + 1);
    const result = SaveWorkspaceRequestSchema.safeParse({
      files: [{ ...validFile, content: bigContent }],
    });
    expect(result.success).toBe(false);
  });

  it("path が 512 文字超 → 無効", () => {
    const result = SaveWorkspaceRequestSchema.safeParse({
      files: [{ ...validFile, path: "a".repeat(513) }],
    });
    expect(result.success).toBe(false);
  });

  it("path が空文字 → 無効", () => {
    const result = SaveWorkspaceRequestSchema.safeParse({
      files: [{ ...validFile, path: "" }],
    });
    expect(result.success).toBe(false);
  });

  it("language が空文字 → 無効", () => {
    const result = SaveWorkspaceRequestSchema.safeParse({
      files: [{ ...validFile, language: "" }],
    });
    expect(result.success).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// WorkspaceManifestSchema
// ---------------------------------------------------------------------------

describe("WorkspaceManifestSchema", () => {
  const VALID_UUID = "550e8400-e29b-41d4-a716-446655440000";

  const validManifest = {
    version: 1 as const,
    artifact_id: VALID_UUID,
    saved_at: "2026-03-02T00:00:00.000Z",
    files: [
      {
        path: "src/Composition.tsx",
        object_key: "artifacts/uid/pid/aid/files/src/Composition.tsx",
        language: "typescript",
        bytes: 100,
      },
    ],
  };

  it("有効なマニフェスト", () => {
    expect(WorkspaceManifestSchema.safeParse(validManifest).success).toBe(true);
  });

  it("files が空配列でも有効", () => {
    expect(WorkspaceManifestSchema.safeParse({ ...validManifest, files: [] }).success).toBe(true);
  });

  it("version が 1 以外 → 無効", () => {
    expect(WorkspaceManifestSchema.safeParse({ ...validManifest, version: 2 }).success).toBe(false);
  });

  it("artifact_id が UUID 形式でない → 無効", () => {
    expect(
      WorkspaceManifestSchema.safeParse({ ...validManifest, artifact_id: "not-a-uuid" }).success,
    ).toBe(false);
  });

  it("files[].object_key が欠損 → 無効", () => {
    const badFile = { path: "x.ts", language: "typescript", bytes: 0 };
    expect(WorkspaceManifestSchema.safeParse({ ...validManifest, files: [badFile] }).success).toBe(false);
  });

  it("files[].bytes が負数 → 無効", () => {
    const badFile = { ...validManifest.files[0], bytes: -1 };
    expect(WorkspaceManifestSchema.safeParse({ ...validManifest, files: [badFile] }).success).toBe(false);
  });
});
