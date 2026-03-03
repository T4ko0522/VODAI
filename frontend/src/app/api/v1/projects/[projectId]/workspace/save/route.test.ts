import type { NextRequest } from "next/server";
import { Buffer } from "node:buffer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// ---------------------------------------------------------------------------
// Target (import after mocks)
// ---------------------------------------------------------------------------

import { POST } from "./route";

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  appResponse: vi.fn((body: unknown, init?: { status?: number } | null) => {
    const status = (init as { status?: number } | null)?.status ?? 200;
    return new Response(JSON.stringify(body), { status });
  }),
  verifyBearer: vi.fn(),
  uploadToMinio: vi.fn().mockResolvedValue(undefined),
  getProjectById: vi.fn(),
  getWorkspaceArtifact: vi.fn(),
  createWorkspaceArtifact: vi.fn(),
  updateWorkspaceArtifactBytes: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@v1/(lib)/apiLogger", () => ({
  apiLogger: () => ({ AppResponse: mocks.appResponse }),
}));

vi.mock("@v1/(lib)/authCookie", () => ({
  AUTH_ACCESS_TOKEN_COOKIE: "vodai_at",
}));

vi.mock("@v1/(lib)/auth", () => ({
  verifyBearer: mocks.verifyBearer,
}));

vi.mock("@v1/(lib)/minio", () => ({
  uploadToMinio: mocks.uploadToMinio,
}));

vi.mock("@v1/(schema)/ErrorResponseSchema", () => ({
  ErrResp: {
    parse: ({ code, message }: { code: number, message: string }) => [
      { code, status: code, message },
      { status: code },
    ],
  },
}));

vi.mock("@v1/projects/data/projectsRepo", () => ({
  getProjectById: mocks.getProjectById,
}));

vi.mock("../data/workspaceRepo", () => ({
  getWorkspaceArtifact: mocks.getWorkspaceArtifact,
  createWorkspaceArtifact: mocks.createWorkspaceArtifact,
  updateWorkspaceArtifactBytes: mocks.updateWorkspaceArtifactBytes,
}));

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const PROJECT_ID = "550e8400-e29b-41d4-a716-446655440000";
const ARTIFACT_ID = "660e8400-e29b-41d4-a716-446655440001";
const USER_ID = "770e8400-e29b-41d4-a716-446655440002";

const ARTIFACT = {
  id: ARTIFACT_ID,
  object_key_prefix: `artifacts/${USER_ID}/${PROJECT_ID}/${ARTIFACT_ID}/files/`,
  object_key_manifest: `artifacts/${USER_ID}/${PROJECT_ID}/${ARTIFACT_ID}/manifest.json`,
};

const VALID_FILES = [
  { path: "src/Composition.tsx", content: "export const App = () => null;", language: "typescript" },
  { path: "package.json", content: "{\"name\":\"test\"}", language: "json" },
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeReq(options: { auth?: string | null, body?: unknown } = {}): NextRequest {
  const authHeader = options.auth !== undefined ? options.auth : "Bearer valid-token";
  return {
    headers: {
      get: (name: string) => name.toLowerCase() === "authorization" ? authHeader : null,
    },
    cookies: { get: () => undefined },
    json: () =>
      options.body !== undefined
        ? Promise.resolve(options.body)
        : Promise.reject(new SyntaxError("No body")),
  } as unknown as NextRequest;
}

function makeParams(projectId = PROJECT_ID) {
  return { params: Promise.resolve({ projectId }) };
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

afterEach(() => {
  vi.clearAllMocks();
  mocks.uploadToMinio.mockResolvedValue(undefined);
  mocks.updateWorkspaceArtifactBytes.mockResolvedValue(undefined);
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("POST /workspace/save", () => {
  describe("認証エラー", () => {
    it("Authorization ヘッダーも Cookie もない → 401", async () => {
      const res = await POST(makeReq({ auth: null }), makeParams());
      expect(res.status).toBe(401);
    });

    it("Bearer トークン検証失敗 → 401", async () => {
      mocks.verifyBearer.mockRejectedValueOnce(new Error("Invalid JWT"));
      const res = await POST(makeReq(), makeParams());
      expect(res.status).toBe(401);
    });
  });

  describe("入力検証エラー", () => {
    beforeEach(() => {
      mocks.verifyBearer.mockResolvedValue({ user: { id: USER_ID } });
    });

    it("projectId が UUID 形式でない → 400", async () => {
      const res = await POST(makeReq({ body: { files: VALID_FILES } }), makeParams("not-a-uuid"));
      expect(res.status).toBe(400);
    });

    it("プロジェクトが存在しない → 404", async () => {
      mocks.getProjectById.mockResolvedValueOnce(null);
      const res = await POST(makeReq({ body: { files: VALID_FILES } }), makeParams());
      expect(res.status).toBe(404);
    });

    it("JSON パース失敗 → 400", async () => {
      mocks.getProjectById.mockResolvedValueOnce({ id: PROJECT_ID });
      const res = await POST(makeReq({ body: undefined }), makeParams());
      expect(res.status).toBe(400);
    });

    it("files が空配列 → 400", async () => {
      mocks.getProjectById.mockResolvedValueOnce({ id: PROJECT_ID });
      const res = await POST(makeReq({ body: { files: [] } }), makeParams());
      expect(res.status).toBe(400);
    });

    it("path traversal を含むファイルパス → 400", async () => {
      mocks.getProjectById.mockResolvedValueOnce({ id: PROJECT_ID });
      const files = [{ path: "../secret.json", content: "bad", language: "json" }];
      const res = await POST(makeReq({ body: { files } }), makeParams());
      expect(res.status).toBe(400);
    });

    it("絶対パス → 400", async () => {
      mocks.getProjectById.mockResolvedValueOnce({ id: PROJECT_ID });
      const files = [{ path: "/etc/passwd", content: "bad", language: "text" }];
      const res = await POST(makeReq({ body: { files } }), makeParams());
      expect(res.status).toBe(400);
    });

    it("合計サイズが 10MB 超 → 400", async () => {
      mocks.getProjectById.mockResolvedValueOnce({ id: PROJECT_ID });
      // 500KB × 21 ファイル ≈ 10.5MB > MAX_TOTAL_BYTES(10MB)
      const bigFile = { path: "x.ts", content: "x".repeat(500 * 1024), language: "typescript" };
      const files = Array.from({ length: 21 }, (_, i) => ({ ...bigFile, path: `file${i}.ts` }));
      const res = await POST(makeReq({ body: { files } }), makeParams());
      expect(res.status).toBe(400);
    });
  });

  describe("正常系", () => {
    beforeEach(() => {
      mocks.verifyBearer.mockResolvedValue({ user: { id: USER_ID } });
      mocks.getProjectById.mockResolvedValue({ id: PROJECT_ID });
    });

    it("既存 artifact がない → 新規作成して 200", async () => {
      mocks.getWorkspaceArtifact.mockResolvedValueOnce(null);
      mocks.createWorkspaceArtifact.mockResolvedValueOnce(ARTIFACT);

      const res = await POST(makeReq({ body: { files: VALID_FILES } }), makeParams());

      expect(res.status).toBe(200);
      const body = await res.json() as Record<string, unknown>;
      expect(body.file_count).toBe(VALID_FILES.length);
      expect(typeof body.artifact_id).toBe("string");
      expect(typeof body.saved_at).toBe("string");
      // ファイル数 + manifest.json
      expect(mocks.uploadToMinio).toHaveBeenCalledTimes(VALID_FILES.length + 1);
      expect(mocks.createWorkspaceArtifact).toHaveBeenCalledOnce();
      expect(mocks.updateWorkspaceArtifactBytes).toHaveBeenCalledOnce();
    });

    it("既存 artifact がある → 再利用して 200（createWorkspaceArtifact は呼ばない）", async () => {
      mocks.getWorkspaceArtifact.mockResolvedValueOnce(ARTIFACT);

      const res = await POST(makeReq({ body: { files: VALID_FILES } }), makeParams());

      expect(res.status).toBe(200);
      expect(mocks.createWorkspaceArtifact).not.toHaveBeenCalled();
      expect(mocks.updateWorkspaceArtifactBytes).toHaveBeenCalledOnce();
    });

    it("アップロード先の object_key が prefix + path になっている", async () => {
      mocks.getWorkspaceArtifact.mockResolvedValueOnce(ARTIFACT);

      await POST(makeReq({ body: { files: VALID_FILES } }), makeParams());

      const calls = mocks.uploadToMinio.mock.calls as Array<[{ objectKey: string }]>;
      const uploadedKeys = calls.map(([p]) => p.objectKey);
      expect(uploadedKeys).toContain(`${ARTIFACT.object_key_prefix}src/Composition.tsx`);
      expect(uploadedKeys).toContain(`${ARTIFACT.object_key_prefix}package.json`);
      // manifest.json も含まれる
      expect(uploadedKeys).toContain(ARTIFACT.object_key_manifest);
    });

    it("バイナリファイルは生データとしてアップロードされる", async () => {
      mocks.getWorkspaceArtifact.mockResolvedValueOnce(ARTIFACT);

      // 1x1 赤ピクセル PNG の最小データ
      const pngBytes = new Uint8Array([
        0x89,
        0x50,
        0x4E,
        0x47,
        0x0D,
        0x0A,
        0x1A,
        0x0A,
      ]);
      const base64 = Buffer.from(pngBytes).toString("base64");
      const dataUrl = `data:image/png;base64,${base64}`;

      const binaryFiles = [
        ...VALID_FILES,
        { path: "public/media/test.png", content: "", language: "binary", data_url: dataUrl, mime_type: "image/png" },
      ];

      const res = await POST(makeReq({ body: { files: binaryFiles } }), makeParams());
      expect(res.status).toBe(200);

      const calls = mocks.uploadToMinio.mock.calls as Array<[{ objectKey: string, body: Uint8Array, contentType: string }]>;
      const pngCall = calls.find(([p]) => p.objectKey.endsWith("public/media/test.png"));
      expect(pngCall).toBeDefined();

      // 生バイナリ（data URL テキストではなく）がアップロードされていることを確認
      const uploadedBody = new Uint8Array(pngCall![0].body);
      expect(uploadedBody).toEqual(pngBytes);
      expect(pngCall![0].contentType).toBe("image/png");
    });

    it("バイナリファイルのマニフェストに is_raw_binary: true が含まれる", async () => {
      mocks.getWorkspaceArtifact.mockResolvedValueOnce(ARTIFACT);

      const base64 = Buffer.from(new Uint8Array([0xFF, 0xD8, 0xFF])).toString("base64");
      const dataUrl = `data:image/jpeg;base64,${base64}`;
      const binaryFiles = [
        { path: "public/media/photo.jpg", content: "", language: "binary", data_url: dataUrl, mime_type: "image/jpeg" },
      ];

      await POST(makeReq({ body: { files: binaryFiles } }), makeParams());

      // manifest.json のアップロード内容を検証
      const calls = mocks.uploadToMinio.mock.calls as Array<[{ objectKey: string, body: Uint8Array }]>;
      const manifestCall = calls.find(([p]) => p.objectKey === ARTIFACT.object_key_manifest);
      expect(manifestCall).toBeDefined();

      const manifestJson = new TextDecoder().decode(manifestCall![0].body);
      const manifest = JSON.parse(manifestJson) as { files: Array<{ path: string, is_raw_binary?: boolean, mime_type?: string }> };
      const photoEntry = manifest.files.find(f => f.path === "public/media/photo.jpg");
      expect(photoEntry).toBeDefined();
      expect(photoEntry!.is_raw_binary).toBe(true);
      expect(photoEntry!.mime_type).toBe("image/jpeg");
    });
  });
});
