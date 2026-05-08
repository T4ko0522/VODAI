import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "./route";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  appResponse: vi.fn((body: unknown, init?: { status?: number } | null) => {
    const status = (init as { status?: number } | null)?.status ?? 200;
    return new Response(JSON.stringify(body), { status });
  }),
  verifyBearer: vi.fn(),
  getMinioSignedUrl: vi.fn(),
  listProjects: vi.fn(),
  createProject: vi.fn(),
  resolveProjectOrder: vi.fn(() => ({ orderBy: "updated_at" as const, direction: "desc" as const })),
}));

vi.mock("@v1/(lib)/apiLogger", () => ({
  apiLogger: () => ({ AppResponse: mocks.appResponse }),
}));
vi.mock("@v1/(lib)/authCookie", () => ({ AUTH_ACCESS_TOKEN_COOKIE: "vodai_at" }));
vi.mock("@v1/(lib)/auth", () => ({ verifyBearer: mocks.verifyBearer }));
vi.mock("@v1/(lib)/minio", () => ({ getMinioSignedUrl: mocks.getMinioSignedUrl }));
vi.mock("@v1/(schema)/ErrorResponseSchema", () => ({
  ErrResp: {
    parse: ({ code, message }: { code: number, message: string }) => [
      { code, status: code, message },
      { status: code },
    ],
  },
}));
vi.mock("@v1/projects/data/projectsRepo", () => ({
  listProjects: mocks.listProjects,
  createProject: mocks.createProject,
  DEFAULT_PROJECT_ORDER: "updated_at:desc",
  resolveProjectOrder: mocks.resolveProjectOrder,
  mapProject: vi.fn(async (row: Record<string, unknown>) => ({ ...row, thumbnail_url: null })),
}));

const USER_ID = "user-aaa";

const PROJECT_ROW = {
  id: "proj-1",
  title: "My Project",
  description: null,
  status: "active" as const,
  thumbnail_object_key: null,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-02T00:00:00Z",
  deleted_at: null,
};

function makeGetReq(auth?: string | null, query: Record<string, string> = {}): NextRequest {
  const authHeader = auth !== undefined ? auth : "Bearer valid-token";
  const params = new URLSearchParams(query);
  return {
    headers: {
      get: (name: string) => {
        if (name.toLowerCase() === "authorization")
          return authHeader;
        if (name.toLowerCase() === "x-request-id")
          return "req-1";
        return null;
      },
    },
    cookies: { get: () => undefined },
    nextUrl: { searchParams: params },
  } as unknown as NextRequest;
}

function makePostReq(auth?: string | null, body?: unknown): NextRequest {
  const authHeader = auth !== undefined ? auth : "Bearer valid-token";
  return {
    headers: {
      get: (name: string) => {
        if (name.toLowerCase() === "authorization")
          return authHeader;
        if (name.toLowerCase() === "x-request-id")
          return "req-1";
        return null;
      },
    },
    cookies: { get: () => undefined },
    json: () => Promise.resolve(body),
  } as unknown as NextRequest;
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("GET /projects", () => {
  it("トークンなし → 401", async () => {
    const res = await GET(makeGetReq(null));
    expect(res.status).toBe(401);
  });

  it("トークン検証失敗 → 401", async () => {
    mocks.verifyBearer.mockRejectedValueOnce(new Error("Invalid"));
    const res = await GET(makeGetReq());
    expect(res.status).toBe(401);
  });

  describe("認証済み", () => {
    beforeEach(() => {
      mocks.verifyBearer.mockResolvedValue({ user: { id: USER_ID } });
      mocks.getMinioSignedUrl.mockResolvedValue(null);
    });

    it("正常系 → 200 + プロジェクト一覧", async () => {
      mocks.listProjects.mockResolvedValueOnce({ items: [PROJECT_ROW] });
      const res = await GET(makeGetReq());
      expect(res.status).toBe(200);
      const body = await res.json() as { items: unknown[], nextCursor: string | null };
      expect(body.items).toHaveLength(1);
    });

    it("cursor が不正な日付形式 → 400", async () => {
      const res = await GET(makeGetReq(undefined, { cursor: "not-a-date" }));
      expect(res.status).toBe(400);
    });

    it("空結果 → nextCursor が null", async () => {
      mocks.listProjects.mockResolvedValueOnce({ items: [] });
      const res = await GET(makeGetReq());
      const body = await res.json() as { nextCursor: string | null };
      expect(body.nextCursor).toBeNull();
    });

    it("listProjects に userId と status が渡される", async () => {
      mocks.listProjects.mockResolvedValueOnce({ items: [] });
      await GET(makeGetReq(undefined, { status: "archived" }));
      expect(mocks.listProjects).toHaveBeenCalledWith(
        expect.objectContaining({ userId: USER_ID, status: "archived" }),
      );
    });
  });
});

describe("POST /projects", () => {
  it("トークンなし → 401", async () => {
    const res = await POST(makePostReq(null));
    expect(res.status).toBe(401);
  });

  describe("認証済み", () => {
    beforeEach(() => {
      mocks.verifyBearer.mockResolvedValue({ user: { id: USER_ID } });
      mocks.getMinioSignedUrl.mockResolvedValue(null);
    });

    it("JSON 不正 → 400", async () => {
      const req = {
        ...makePostReq(),
        json: () => Promise.reject(new Error("parse")),
      } as unknown as NextRequest;
      const res = await POST(req);
      expect(res.status).toBe(400);
    });

    it("title 欠落 → 400", async () => {
      const res = await POST(makePostReq(undefined, {}));
      expect(res.status).toBe(400);
    });

    it("正常系 → 201 + 作成されたプロジェクト", async () => {
      mocks.createProject.mockResolvedValueOnce(PROJECT_ROW);
      const res = await POST(makePostReq(undefined, { title: "New Project" }));
      expect(res.status).toBe(201);
      expect(mocks.createProject).toHaveBeenCalledWith(USER_ID, {
        title: "New Project",
        description: null,
      });
    });

    it("description 付きで作成", async () => {
      mocks.createProject.mockResolvedValueOnce(PROJECT_ROW);
      await POST(makePostReq(undefined, { title: "P", description: "Desc" }));
      expect(mocks.createProject).toHaveBeenCalledWith(USER_ID, {
        title: "P",
        description: "Desc",
      });
    });
  });
});
