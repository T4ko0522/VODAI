import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// ---------------------------------------------------------------------------
// Target (import after mocks)
// ---------------------------------------------------------------------------

import { DELETE, GET } from "./route";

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
  getProjectById: vi.fn(),
  updateProject: vi.fn(),
  deleteProject: vi.fn(),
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
}));

vi.mock("@v1/projects/data/projectsRepo", () => ({
  getProjectById: mocks.getProjectById,
  updateProject: mocks.updateProject,
  deleteProject: mocks.deleteProject,
}));

vi.mock("@v1/(schema)/ErrorResponseSchema", () => ({
  ErrResp: {
    parse: ({ code, message }: { code: number, message: string }) => [
      { code, status: code, message },
      { status: code },
    ],
  },
}));

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const PROJECT_ID = "550e8400-e29b-41d4-a716-446655440000";
const USER_ID = "770e8400-e29b-41d4-a716-446655440002";

const PROJECT_ROW = {
  id: PROJECT_ID,
  title: "Test Project",
  description: null,
  status: "active" as const,
  thumbnail_object_key: null,
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
  deleted_at: null,
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeReq(auth?: string | null): NextRequest {
  const authHeader = auth !== undefined ? auth : "Bearer valid-token";
  return {
    headers: {
      get: (name: string) => {
        if (name.toLowerCase() === "authorization")
          return authHeader;
        if (name.toLowerCase() === "x-request-id")
          return "test-req-id";
        return null;
      },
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
// Tests: GET
// ---------------------------------------------------------------------------

describe("GET /projects/[projectId]", () => {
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
  });

  describe("リソース不在", () => {
    beforeEach(() => {
      mocks.verifyBearer.mockResolvedValue({ user: { id: USER_ID } });
    });

    it("プロジェクトが存在しない → 404", async () => {
      mocks.getProjectById.mockResolvedValueOnce(null);
      const res = await GET(makeReq(), makeParams());
      expect(res.status).toBe(404);
    });
  });

  describe("正常系", () => {
    beforeEach(() => {
      mocks.verifyBearer.mockResolvedValue({ user: { id: USER_ID } });
    });

    it("プロジェクトを取得して 200 を返す", async () => {
      mocks.getProjectById.mockResolvedValueOnce(PROJECT_ROW);
      mocks.getMinioSignedUrl.mockResolvedValueOnce(null);

      const res = await GET(makeReq(), makeParams());

      expect(res.status).toBe(200);
      const body = await res.json() as {
        project: { id: string, title: string, thumbnail_url: string | null }
      };
      expect(body.project.id).toBe(PROJECT_ID);
      expect(body.project.title).toBe("Test Project");
    });
  });
});

// ---------------------------------------------------------------------------
// Tests: DELETE
// ---------------------------------------------------------------------------

describe("DELETE /projects/[projectId]", () => {
  describe("認証エラー", () => {
    it("Authorization ヘッダーも Cookie もない → 401", async () => {
      const req = makeReq(null);
      const res = await DELETE(req, makeParams());
      expect(res.status).toBe(401);
    });
  });

  describe("リソース不在", () => {
    beforeEach(() => {
      mocks.verifyBearer.mockResolvedValue({ user: { id: USER_ID } });
    });

    it("プロジェクトが存在しない → 404", async () => {
      mocks.getProjectById.mockResolvedValueOnce(null);
      const res = await DELETE(makeReq(), makeParams());
      expect(res.status).toBe(404);
    });
  });

  describe("正常系", () => {
    beforeEach(() => {
      mocks.verifyBearer.mockResolvedValue({ user: { id: USER_ID } });
    });

    it("プロジェクトを削除して 200 を返す", async () => {
      mocks.getProjectById.mockResolvedValueOnce(PROJECT_ROW);
      mocks.deleteProject.mockResolvedValueOnce(PROJECT_ROW);
      mocks.getMinioSignedUrl.mockResolvedValueOnce(null);

      const res = await DELETE(makeReq(), makeParams());

      expect(res.status).toBe(200);
      const body = await res.json() as {
        project: { id: string }
      };
      expect(body.project.id).toBe(PROJECT_ID);
    });
  });
});
