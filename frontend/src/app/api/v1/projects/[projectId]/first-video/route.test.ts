import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET } from "./route";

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
  logger: { error: vi.fn() },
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

vi.mock("../workspace/data/workspaceRepo", () => ({
  getWorkspaceArtifact: mocks.getWorkspaceArtifact,
}));

const PROJECT_ID = "550e8400-e29b-41d4-a716-446655440000";
const ARTIFACT_ID = "660e8400-e29b-41d4-a716-446655440001";
const USER_ID = "770e8400-e29b-41d4-a716-446655440002";

const MANIFEST_KEY = `artifacts/${USER_ID}/${PROJECT_ID}/${ARTIFACT_ID}/manifest.json`;
const VIDEO_KEY = `artifacts/${USER_ID}/${PROJECT_ID}/${ARTIFACT_ID}/files/public/media/first.mp4`;
const VIDEO_KEY_2 = `artifacts/${USER_ID}/${PROJECT_ID}/${ARTIFACT_ID}/files/public/media/second.mp4`;

const ARTIFACT = {
  id: ARTIFACT_ID,
  object_key_prefix: `artifacts/${USER_ID}/${PROJECT_ID}/${ARTIFACT_ID}/files/`,
  object_key_manifest: MANIFEST_KEY,
};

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

function manifestWith(files: unknown[]) {
  return JSON.stringify({
    version: 1,
    artifact_id: ARTIFACT_ID,
    saved_at: "2026-03-02T00:00:00.000Z",
    files,
  });
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("GET /projects/:projectId/first-video", () => {
  describe("認証と入力検証", () => {
    it("Authorization ヘッダーがない → 401", async () => {
      const res = await GET(makeReq(null), makeParams());
      expect(res.status).toBe(401);
    });

    it("Bearer 検証失敗 → 401", async () => {
      mocks.verifyBearer.mockRejectedValueOnce(new Error("Invalid JWT"));
      const res = await GET(makeReq(), makeParams());
      expect(res.status).toBe(401);
    });

    it("projectId が UUID 形式でない → 400", async () => {
      mocks.verifyBearer.mockResolvedValueOnce({ user: { id: USER_ID } });
      const res = await GET(makeReq(), makeParams("not-a-uuid"));
      expect(res.status).toBe(400);
    });

    it("プロジェクトが存在しない → 404", async () => {
      mocks.verifyBearer.mockResolvedValueOnce({ user: { id: USER_ID } });
      mocks.getProjectById.mockResolvedValueOnce(null);
      const res = await GET(makeReq(), makeParams());
      expect(res.status).toBe(404);
    });
  });

  describe("動画が存在しないケース", () => {
    beforeEach(() => {
      mocks.verifyBearer.mockResolvedValue({ user: { id: USER_ID } });
      mocks.getProjectById.mockResolvedValue({ id: PROJECT_ID });
    });

    it("workspace artifact がない → 404", async () => {
      mocks.getWorkspaceArtifact.mockResolvedValueOnce(null);
      const res = await GET(makeReq(), makeParams());
      expect(res.status).toBe(404);
    });

    it("manifest.json が MinIO にない → 404", async () => {
      mocks.getWorkspaceArtifact.mockResolvedValueOnce(ARTIFACT);
      mocks.readTextFromMinio.mockResolvedValueOnce(null);
      const res = await GET(makeReq(), makeParams());
      expect(res.status).toBe(404);
    });

    it("manifest に video/* のエントリがない → 404", async () => {
      mocks.getWorkspaceArtifact.mockResolvedValueOnce(ARTIFACT);
      mocks.readTextFromMinio.mockResolvedValueOnce(
        manifestWith([
          {
            path: "src/Composition.tsx",
            object_key: `artifacts/${USER_ID}/${PROJECT_ID}/${ARTIFACT_ID}/files/src/Composition.tsx`,
            language: "typescript",
            bytes: 100,
          },
          {
            path: "public/media/thumb.png",
            object_key: `artifacts/${USER_ID}/${PROJECT_ID}/${ARTIFACT_ID}/files/public/media/thumb.png`,
            language: "binary",
            bytes: 8,
            mime_type: "image/png",
            is_raw_binary: true,
          },
        ]),
      );
      const res = await GET(makeReq(), makeParams());
      expect(res.status).toBe(404);
    });

    it("mime_type が video/* でも is_raw_binary/is_storage_ref が無ければ 404", async () => {
      mocks.getWorkspaceArtifact.mockResolvedValueOnce(ARTIFACT);
      mocks.readTextFromMinio.mockResolvedValueOnce(
        manifestWith([
          {
            path: "public/media/legacy.mp4",
            object_key: VIDEO_KEY,
            language: "binary",
            bytes: 8,
            mime_type: "video/mp4",
          },
        ]),
      );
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
      mocks.readTextFromMinio.mockResolvedValueOnce("not-json{");
      const res = await GET(makeReq(), makeParams());
      expect(res.status).toBe(500);
    });

    it("manifest のスキーマ違反 → 500", async () => {
      mocks.readTextFromMinio.mockResolvedValueOnce(
        JSON.stringify({ version: 2, artifact_id: "bad", saved_at: "x", files: [] }),
      );
      const res = await GET(makeReq(), makeParams());
      expect(res.status).toBe(500);
    });

    it("署名付き URL を生成できない → 500", async () => {
      mocks.readTextFromMinio.mockResolvedValueOnce(
        manifestWith([
          {
            path: "public/media/first.mp4",
            object_key: VIDEO_KEY,
            language: "binary",
            bytes: 1024,
            mime_type: "video/mp4",
            is_storage_ref: true,
          },
        ]),
      );
      mocks.getMinioSignedUrl.mockResolvedValueOnce(null);
      const res = await GET(makeReq(), makeParams());
      expect(res.status).toBe(500);
    });
  });

  describe("正常系", () => {
    beforeEach(() => {
      mocks.verifyBearer.mockResolvedValue({ user: { id: USER_ID } });
      mocks.getProjectById.mockResolvedValue({ id: PROJECT_ID });
      mocks.getWorkspaceArtifact.mockResolvedValue(ARTIFACT);
    });

    it("先頭の video/* を採用して署名付き URL を返す", async () => {
      mocks.readTextFromMinio.mockResolvedValueOnce(
        manifestWith([
          {
            path: "src/Composition.tsx",
            object_key: `artifacts/${USER_ID}/${PROJECT_ID}/${ARTIFACT_ID}/files/src/Composition.tsx`,
            language: "typescript",
            bytes: 100,
          },
          {
            path: "public/media/first.mp4",
            object_key: VIDEO_KEY,
            language: "binary",
            bytes: 2048,
            mime_type: "video/mp4",
            is_storage_ref: true,
          },
          {
            path: "public/media/second.mp4",
            object_key: VIDEO_KEY_2,
            language: "binary",
            bytes: 4096,
            mime_type: "video/mp4",
            is_storage_ref: true,
          },
        ]),
      );
      mocks.getMinioSignedUrl.mockResolvedValueOnce("https://signed.example/first.mp4?sig=abc");

      const res = await GET(makeReq(), makeParams());

      expect(res.status).toBe(200);
      const body = await res.json() as {
        data_url: string
        mime_type: string
        object_key: string
      };
      expect(body).toEqual({
        data_url: "https://signed.example/first.mp4?sig=abc",
        mime_type: "video/mp4",
        object_key: VIDEO_KEY,
      });

      const signedCall = mocks.getMinioSignedUrl.mock.calls[0]?.[0] as { objectKey: string };
      expect(signedCall.objectKey).toBe(VIDEO_KEY);
    });

    it("is_raw_binary の video/* も採用対象", async () => {
      mocks.readTextFromMinio.mockResolvedValueOnce(
        manifestWith([
          {
            path: "public/media/first.webm",
            object_key: VIDEO_KEY,
            language: "binary",
            bytes: 2048,
            mime_type: "video/webm",
            is_raw_binary: true,
          },
        ]),
      );
      mocks.getMinioSignedUrl.mockResolvedValueOnce("https://signed.example/first.webm");

      const res = await GET(makeReq(), makeParams());

      expect(res.status).toBe(200);
      const body = await res.json() as { mime_type: string };
      expect(body.mime_type).toBe("video/webm");
    });
  });
});
