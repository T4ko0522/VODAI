import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  appResponse: vi.fn((body: unknown, init?: { status?: number } | null) => {
    const status = (init as { status?: number } | null)?.status ?? 200;
    return new Response(JSON.stringify(body), { status });
  }),
  verifyBearer: vi.fn(),
  getProjectById: vi.fn(),
  getWorkspaceArtifact: vi.fn(),
  goFetch: vi.fn(),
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

vi.mock("@v1/projects/[projectId]/workspace/data/workspaceRepo", () => ({
  getWorkspaceArtifact: mocks.getWorkspaceArtifact,
}));

vi.mock("../(lib)/go-bridge", () => ({
  goFetch: mocks.goFetch,
}));

const USER_ID = "user-aaa";
const PROJECT_ID = "550e8400-e29b-41d4-a716-446655440000";
const ARTIFACT = {
  id: "artifact-1",
  object_key_manifest: "artifacts/user-aaa/proj/artifact-1/manifest.json",
};

function makeReq(auth?: string | null, body?: unknown): NextRequest {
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

describe("POST /export/render", () => {
  describe("認証エラー", () => {
    it("トークンなし → 401", async () => {
      const res = await POST(makeReq(null));
      expect(res.status).toBe(401);
    });

    it("トークン検証失敗 → 401", async () => {
      mocks.verifyBearer.mockRejectedValueOnce(new Error("Invalid JWT"));
      const res = await POST(makeReq());
      expect(res.status).toBe(401);
    });
  });

  describe("入力検証エラー", () => {
    beforeEach(() => {
      mocks.verifyBearer.mockResolvedValue({ user: { id: USER_ID } });
    });

    it("JSON パース失敗 → 400", async () => {
      const req = {
        ...makeReq(),
        json: () => Promise.reject(new Error("parse error")),
      } as unknown as NextRequest;
      const res = await POST(req);
      expect(res.status).toBe(400);
    });

    it("project_id が UUID でない → 400", async () => {
      const res = await POST(makeReq(undefined, {
        project_id: "not-uuid",
        resolution: "1080p",
        fps: 30,
        codec: "h264",
      }));
      expect(res.status).toBe(400);
    });

    it("resolution が不正 → 400", async () => {
      const res = await POST(makeReq(undefined, {
        project_id: PROJECT_ID,
        resolution: "4k",
        fps: 30,
        codec: "h264",
      }));
      expect(res.status).toBe(400);
    });

    it("fps が不正 → 400", async () => {
      const res = await POST(makeReq(undefined, {
        project_id: PROJECT_ID,
        resolution: "1080p",
        fps: 120,
        codec: "h264",
      }));
      expect(res.status).toBe(400);
    });
  });

  describe("プロジェクト・ワークスペースエラー", () => {
    beforeEach(() => {
      mocks.verifyBearer.mockResolvedValue({ user: { id: USER_ID } });
    });

    it("プロジェクトが存在しない → 404", async () => {
      mocks.getProjectById.mockResolvedValueOnce(null);
      const res = await POST(makeReq(undefined, {
        project_id: PROJECT_ID,
        resolution: "1080p",
        fps: 30,
        codec: "h264",
      }));
      expect(res.status).toBe(404);
    });

    it("ワークスペースが未保存 → 400", async () => {
      mocks.getProjectById.mockResolvedValueOnce({ id: PROJECT_ID });
      mocks.getWorkspaceArtifact.mockResolvedValueOnce(null);
      const res = await POST(makeReq(undefined, {
        project_id: PROJECT_ID,
        resolution: "1080p",
        fps: 30,
        codec: "h264",
      }));
      expect(res.status).toBe(400);
    });
  });

  describe("Go backend エラー", () => {
    beforeEach(() => {
      mocks.verifyBearer.mockResolvedValue({ user: { id: USER_ID } });
      mocks.getProjectById.mockResolvedValue({ id: PROJECT_ID });
      mocks.getWorkspaceArtifact.mockResolvedValue(ARTIFACT);
    });

    it("Go backend が失敗 → 502", async () => {
      mocks.goFetch.mockResolvedValueOnce({ ok: false, status: 500 });
      const res = await POST(makeReq(undefined, {
        project_id: PROJECT_ID,
        resolution: "1080p",
        fps: 30,
        codec: "h264",
      }));
      expect(res.status).toBe(502);
    });
  });

  describe("正常系", () => {
    beforeEach(() => {
      mocks.verifyBearer.mockResolvedValue({ user: { id: USER_ID } });
      mocks.getProjectById.mockResolvedValue({ id: PROJECT_ID });
      mocks.getWorkspaceArtifact.mockResolvedValue(ARTIFACT);
    });

    it("ジョブ作成成功 → 200 + job_id + status=queued", async () => {
      mocks.goFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ job: { id: "go-job-1" } }),
      });
      const res = await POST(makeReq(undefined, {
        project_id: PROJECT_ID,
        resolution: "1080p",
        fps: 30,
        codec: "h264",
      }));
      expect(res.status).toBe(200);
      const body = await res.json() as { job_id: string, status: string };
      expect(body.job_id).toBe("go-job-1");
      expect(body.status).toBe("queued");
    });

    it("goFetch に正しいパラメータが渡される", async () => {
      mocks.goFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ job: { id: "go-job-2" } }),
      });
      await POST(makeReq(undefined, {
        project_id: PROJECT_ID,
        resolution: "720p",
        fps: 60,
        codec: "h265",
      }));

      const [path, opts] = mocks.goFetch.mock.calls[0] as [string, { method: string, body: Record<string, unknown> }];
      expect(path).toBe("/jobs/render");
      expect(opts.method).toBe("POST");
      const input = opts.body.input as Record<string, unknown>;
      expect(input.fps).toBe(60);
      expect(input.width).toBe(1280);
      expect(input.height).toBe(720);
      expect(input.codec).toBe("h265");
    });
  });
});
