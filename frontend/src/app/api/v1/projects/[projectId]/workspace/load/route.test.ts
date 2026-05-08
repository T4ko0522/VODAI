import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// ---------------------------------------------------------------------------
// Target (import after mocks)
// ---------------------------------------------------------------------------

import { GET } from "./route";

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
  getMinioSignedUrl: vi.fn(),
  readTextFromMinio: vi.fn(),
  getProjectById: vi.fn(),
  getWorkspaceArtifact: vi.fn(),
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
  getMinioSignedUrl: mocks.getMinioSignedUrl,
  readTextFromMinio: mocks.readTextFromMinio,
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
}));

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const PROJECT_ID = "550e8400-e29b-41d4-a716-446655440000";
const ARTIFACT_ID = "660e8400-e29b-41d4-a716-446655440001";
const USER_ID = "770e8400-e29b-41d4-a716-446655440002";

const MANIFEST_KEY = `artifacts/${USER_ID}/${PROJECT_ID}/${ARTIFACT_ID}/manifest.json`;
const FILE_KEY = `artifacts/${USER_ID}/${PROJECT_ID}/${ARTIFACT_ID}/files/src/Composition.tsx`;

const ARTIFACT = {
  id: ARTIFACT_ID,
  object_key_prefix: `artifacts/${USER_ID}/${PROJECT_ID}/${ARTIFACT_ID}/files/`,
  object_key_manifest: MANIFEST_KEY,
};

const VALID_MANIFEST = {
  version: 1,
  artifact_id: ARTIFACT_ID,
  saved_at: "2026-03-02T00:00:00.000Z",
  files: [
    { path: "src/Composition.tsx", object_key: FILE_KEY, language: "typescript", bytes: 100 },
  ],
};

const FILE_CONTENT = "export const App = () => null;";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeReq(auth?: string | null): NextRequest {
  const authHeader = auth !== undefined ? auth : "Bearer valid-token";
  return {
    headers: {
      get: (name: string) => name.toLowerCase() === "authorization" ? authHeader : null,
    },
    cookies: { get: () => undefined },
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
  mocks.getMinioSignedUrl.mockResolvedValue(undefined);
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("GET /workspace/load", () => {
  describe("認証エラー", () => {
    it("Authorization ヘッダーも Cookie もない → 401", async () => {
      const res = await GET(makeReq(null), makeParams());
      expect(res.status).toBe(401);
    });

    it("Bearer トークン検証失敗 → 401", async () => {
      mocks.verifyBearer.mockRejectedValueOnce(new Error("Invalid JWT"));
      const res = await GET(makeReq(), makeParams());
      expect(res.status).toBe(401);
    });
  });

  describe("入力検証エラー", () => {
    beforeEach(() => {
      mocks.verifyBearer.mockResolvedValue({ user: { id: USER_ID } });
    });

    it("projectId が UUID 形式でない → 400", async () => {
      const res = await GET(makeReq(), makeParams("not-a-uuid"));
      expect(res.status).toBe(400);
    });

    it("プロジェクトが存在しない → 404", async () => {
      mocks.getProjectById.mockResolvedValueOnce(null);
      const res = await GET(makeReq(), makeParams());
      expect(res.status).toBe(404);
    });
  });

  describe("ワークスペース不在", () => {
    beforeEach(() => {
      mocks.verifyBearer.mockResolvedValue({ user: { id: USER_ID } });
      mocks.getProjectById.mockResolvedValue({ id: PROJECT_ID });
    });

    it("artifact レコードがない → 404", async () => {
      mocks.getWorkspaceArtifact.mockResolvedValueOnce(null);
      const res = await GET(makeReq(), makeParams());
      expect(res.status).toBe(404);
    });

    it("MinIO に manifest.json がない (null) → 404", async () => {
      mocks.getWorkspaceArtifact.mockResolvedValueOnce(ARTIFACT);
      mocks.readTextFromMinio.mockResolvedValueOnce(null);
      const res = await GET(makeReq(), makeParams());
      expect(res.status).toBe(404);
    });
  });

  describe("データ破損系エラー", () => {
    beforeEach(() => {
      mocks.verifyBearer.mockResolvedValue({ user: { id: USER_ID } });
      mocks.getProjectById.mockResolvedValue({ id: PROJECT_ID });
      mocks.getWorkspaceArtifact.mockResolvedValue(ARTIFACT);
    });

    it("manifest.json が JSON として不正 → 500", async () => {
      mocks.readTextFromMinio.mockResolvedValueOnce("not valid json {{{");
      const res = await GET(makeReq(), makeParams());
      expect(res.status).toBe(500);
    });

    it("manifest の version が 1 以外 → 500", async () => {
      const badManifest = { ...VALID_MANIFEST, version: 2 };
      mocks.readTextFromMinio.mockResolvedValueOnce(JSON.stringify(badManifest));
      const res = await GET(makeReq(), makeParams());
      expect(res.status).toBe(500);
    });

    it("manifest の artifact_id が UUID 形式でない → 500", async () => {
      const badManifest = { ...VALID_MANIFEST, artifact_id: "bad" };
      mocks.readTextFromMinio.mockResolvedValueOnce(JSON.stringify(badManifest));
      const res = await GET(makeReq(), makeParams());
      expect(res.status).toBe(500);
    });

    it("manifest に記載されたファイルが MinIO に存在しない → 500", async () => {
      mocks.readTextFromMinio
        .mockResolvedValueOnce(JSON.stringify(VALID_MANIFEST)) // manifest
        .mockResolvedValueOnce(null); // ファイル not found
      const res = await GET(makeReq(), makeParams());
      expect(res.status).toBe(500);
    });

    it("生バイナリの署名付き URL を生成できない → 500", async () => {
      const binaryManifest = {
        ...VALID_MANIFEST,
        files: [
          {
            path: "public/media/test.png",
            object_key: `artifacts/${USER_ID}/${PROJECT_ID}/${ARTIFACT_ID}/files/public/media/test.png`,
            language: "binary",
            bytes: 8,
            mime_type: "image/png",
            is_raw_binary: true,
          },
        ],
      };
      mocks.readTextFromMinio.mockResolvedValueOnce(JSON.stringify(binaryManifest));
      mocks.getMinioSignedUrl.mockResolvedValueOnce(null);

      const res = await GET(makeReq(), makeParams());
      expect(res.status).toBe(500);
    });
  });

  describe("正常系", () => {
    beforeEach(() => {
      mocks.verifyBearer.mockResolvedValue({ user: { id: USER_ID } });
      mocks.getProjectById.mockResolvedValue({ id: PROJECT_ID });
    });

    it("全ファイルを取得して 200 を返す", async () => {
      mocks.getWorkspaceArtifact.mockResolvedValueOnce(ARTIFACT);
      mocks.readTextFromMinio
        .mockResolvedValueOnce(JSON.stringify(VALID_MANIFEST)) // manifest
        .mockResolvedValueOnce(FILE_CONTENT); // src/Composition.tsx

      const res = await GET(makeReq(), makeParams());

      expect(res.status).toBe(200);
      const body = await res.json() as {
        artifact_id: string
        saved_at: string
        files: Array<{ path: string, content: string, language: string }>
      };
      expect(body.artifact_id).toBe(ARTIFACT_ID);
      expect(body.saved_at).toBe(VALID_MANIFEST.saved_at);
      expect(body.files).toHaveLength(1);
      expect(body.files[0]!.path).toBe("src/Composition.tsx");
      expect(body.files[0]!.content).toBe(FILE_CONTENT);
      expect(body.files[0]!.language).toBe("typescript");
    });

    it("生バイナリは署名付き URL と objectKey を返す", async () => {
      const binaryManifest = {
        ...VALID_MANIFEST,
        files: [
          {
            path: "public/media/test.png",
            object_key: `artifacts/${USER_ID}/${PROJECT_ID}/${ARTIFACT_ID}/files/public/media/test.png`,
            language: "binary",
            bytes: 8,
            mime_type: "image/png",
            is_raw_binary: true,
          },
        ],
      };
      mocks.getWorkspaceArtifact.mockResolvedValueOnce(ARTIFACT);
      mocks.readTextFromMinio.mockResolvedValueOnce(JSON.stringify(binaryManifest));
      mocks.getMinioSignedUrl.mockResolvedValueOnce("https://signed.example/test.png");

      const res = await GET(makeReq(), makeParams());

      expect(res.status).toBe(200);
      const body = await res.json() as {
        files: Array<{ path: string, content: string, language: string, data_url?: string, mime_type?: string, storage_object_key?: string }>
      };
      expect(body.files).toHaveLength(1);
      expect(body.files[0]).toMatchObject({
        path: "public/media/test.png",
        content: "",
        language: "binary",
        data_url: "https://signed.example/test.png",
        mime_type: "image/png",
        storage_object_key: `artifacts/${USER_ID}/${PROJECT_ID}/${ARTIFACT_ID}/files/public/media/test.png`,
      });
    });

    it("readTextFromMinio を manifest キーで最初に呼び出す", async () => {
      mocks.getWorkspaceArtifact.mockResolvedValueOnce(ARTIFACT);
      mocks.readTextFromMinio
        .mockResolvedValueOnce(JSON.stringify(VALID_MANIFEST))
        .mockResolvedValueOnce(FILE_CONTENT);

      await GET(makeReq(), makeParams());

      const firstCall = mocks.readTextFromMinio.mock.calls[0] as [string];
      expect(firstCall[0]).toBe(MANIFEST_KEY);
    });
  });
});
