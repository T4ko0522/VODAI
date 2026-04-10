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
  goFetch: vi.fn(),
  getRenderOutput: vi.fn(),
  getMinioSignedUrl: vi.fn(),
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

vi.mock("@v1/(schema)/ErrorResponseSchema", () => ({
  ErrResp: {
    parse: ({ code, message }: { code: number, message: string }) => [
      { code, status: code, message },
      { status: code },
    ],
  },
}));

vi.mock("../../(lib)/go-bridge", () => ({
  goFetch: mocks.goFetch,
}));

vi.mock("../../(lib)/output-repo", () => ({
  getRenderOutput: mocks.getRenderOutput,
}));

const USER_ID = "user-aaa";
const JOB_ID = "job-123";

function makeReq(auth?: string | null): NextRequest {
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
  } as unknown as NextRequest;
}

function makeParams(jobId = JOB_ID) {
  return { params: Promise.resolve({ jobId }) };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("GET /export/[jobId]/status", () => {
  describe("認証エラー", () => {
    it("トークンなし → 401", async () => {
      const res = await GET(makeReq(null), makeParams());
      expect(res.status).toBe(401);
    });

    it("トークン検証失敗 → 401", async () => {
      mocks.verifyBearer.mockRejectedValueOnce(new Error("Invalid"));
      const res = await GET(makeReq(), makeParams());
      expect(res.status).toBe(401);
    });
  });

  describe("Go backend エラー", () => {
    beforeEach(() => {
      mocks.verifyBearer.mockResolvedValue({ user: { id: USER_ID } });
    });

    it("ジョブが存在しない (404) → 404", async () => {
      mocks.goFetch.mockResolvedValueOnce({ ok: false, status: 404 });
      const res = await GET(makeReq(), makeParams());
      expect(res.status).toBe(404);
    });

    it("Go backend 内部エラー → 502", async () => {
      mocks.goFetch.mockResolvedValueOnce({ ok: false, status: 500 });
      const res = await GET(makeReq(), makeParams());
      expect(res.status).toBe(502);
    });

    it("レスポンスに job が含まれない → 502", async () => {
      mocks.goFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({}),
      });
      const res = await GET(makeReq(), makeParams());
      expect(res.status).toBe(502);
    });
  });

  describe("所有権チェック", () => {
    beforeEach(() => {
      mocks.verifyBearer.mockResolvedValue({ user: { id: USER_ID } });
    });

    it("他ユーザーのジョブ → 404", async () => {
      mocks.goFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ job: { id: JOB_ID, status: "running", user_id: "other-user" } }),
      });
      const res = await GET(makeReq(), makeParams());
      expect(res.status).toBe(404);
    });
  });

  describe("正常系", () => {
    beforeEach(() => {
      mocks.verifyBearer.mockResolvedValue({ user: { id: USER_ID } });
    });

    it("running 状態のジョブ → 200 + status=running", async () => {
      mocks.goFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ job: { id: JOB_ID, status: "running", user_id: USER_ID } }),
      });
      const res = await GET(makeReq(), makeParams());
      expect(res.status).toBe(200);
      const body = await res.json() as { status: string, output_url: string | null };
      expect(body.status).toBe("running");
      expect(body.output_url).toBeNull();
    });

    it("done 状態 + render_output あり → output_url 付き", async () => {
      mocks.goFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ job: { id: JOB_ID, status: "done", user_id: USER_ID } }),
      });
      mocks.getRenderOutput.mockResolvedValueOnce({ object_key: "renders/user-aaa/proj/job-123/output.mp4" });
      mocks.getMinioSignedUrl.mockResolvedValueOnce("https://cdn.example.com/signed-output.mp4");

      const res = await GET(makeReq(), makeParams());
      expect(res.status).toBe(200);
      const body = await res.json() as { status: string, output_url: string | null };
      expect(body.status).toBe("done");
      expect(body.output_url).toBe("https://cdn.example.com/signed-output.mp4");
    });

    it("done 状態 + render_output なし → output_url=null", async () => {
      mocks.goFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ job: { id: JOB_ID, status: "done", user_id: USER_ID } }),
      });
      mocks.getRenderOutput.mockResolvedValueOnce(null);

      const res = await GET(makeReq(), makeParams());
      expect(res.status).toBe(200);
      const body = await res.json() as { output_url: string | null };
      expect(body.output_url).toBeNull();
    });

    it("failed 状態 → error フィールド付き", async () => {
      mocks.goFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({
          job: { id: JOB_ID, status: "failed", user_id: USER_ID, error: "render timeout", error_code: "TIMEOUT" },
        }),
      });
      const res = await GET(makeReq(), makeParams());
      expect(res.status).toBe(200);
      const body = await res.json() as { status: string, error: string, error_code: string };
      expect(body.error).toBe("render timeout");
      expect(body.error_code).toBe("TIMEOUT");
    });
  });
});
