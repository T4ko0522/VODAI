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
vi.mock("../../(lib)/go-bridge", () => ({ goFetch: mocks.goFetch }));
vi.mock("../../(lib)/output-repo", () => ({ getRenderOutput: mocks.getRenderOutput }));

const USER_ID = "user-aaa";
const JOB_ID = "job-123";
const OUTPUT_KEY = "renders/user-aaa/proj/job-123/output.mp4";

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

describe("GET /export/[jobId]/download", () => {
  it("トークンなし → 401", async () => {
    const res = await GET(makeReq(null), makeParams());
    expect(res.status).toBe(401);
  });

  describe("認証済み", () => {
    beforeEach(() => {
      mocks.verifyBearer.mockResolvedValue({ user: { id: USER_ID } });
    });

    it("Go backend でジョブ不在 → 404", async () => {
      mocks.goFetch.mockResolvedValueOnce({ ok: false, status: 404 });
      const res = await GET(makeReq(), makeParams());
      expect(res.status).toBe(404);
    });

    it("他ユーザーのジョブ → 404", async () => {
      mocks.goFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ job: { status: "done", user_id: "other-user" } }),
      });
      const res = await GET(makeReq(), makeParams());
      expect(res.status).toBe(404);
    });

    it("ジョブが done でない → 400", async () => {
      mocks.goFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ job: { status: "running", user_id: USER_ID } }),
      });
      const res = await GET(makeReq(), makeParams());
      expect(res.status).toBe(400);
    });

    it("render_output が存在しない → 404", async () => {
      mocks.goFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ job: { status: "done", user_id: USER_ID } }),
      });
      mocks.getRenderOutput.mockResolvedValueOnce(null);
      const res = await GET(makeReq(), makeParams());
      expect(res.status).toBe(404);
    });

    it("署名URL生成失敗 → 500", async () => {
      mocks.goFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ job: { status: "done", user_id: USER_ID } }),
      });
      mocks.getRenderOutput.mockResolvedValueOnce({ object_key: OUTPUT_KEY });
      mocks.getMinioSignedUrl.mockResolvedValueOnce(null);
      const res = await GET(makeReq(), makeParams());
      expect(res.status).toBe(500);
    });

    it("正常系 → 200 + download_url", async () => {
      mocks.goFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ job: { status: "done", user_id: USER_ID } }),
      });
      mocks.getRenderOutput.mockResolvedValueOnce({ object_key: OUTPUT_KEY });
      mocks.getMinioSignedUrl.mockResolvedValueOnce("https://cdn.example.com/download.mp4");

      const res = await GET(makeReq(), makeParams());
      expect(res.status).toBe(200);
      const body = await res.json() as { download_url: string };
      expect(body.download_url).toBe("https://cdn.example.com/download.mp4");
    });

    it("getMinioSignedUrl に expiresIn: 3600 が渡される", async () => {
      mocks.goFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ job: { status: "done", user_id: USER_ID } }),
      });
      mocks.getRenderOutput.mockResolvedValueOnce({ object_key: OUTPUT_KEY });
      mocks.getMinioSignedUrl.mockResolvedValueOnce("https://cdn.example.com/download.mp4");

      await GET(makeReq(), makeParams());

      expect(mocks.getMinioSignedUrl).toHaveBeenCalledWith({
        objectKey: OUTPUT_KEY,
        method: "GET",
        expiresIn: 3600,
      });
    });
  });
});
