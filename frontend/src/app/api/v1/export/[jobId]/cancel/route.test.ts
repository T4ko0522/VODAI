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
  goFetch: vi.fn(),
}));

vi.mock("@v1/(lib)/apiLogger", () => ({
  apiLogger: () => ({ AppResponse: mocks.appResponse }),
}));
vi.mock("@v1/(lib)/authCookie", () => ({ AUTH_ACCESS_TOKEN_COOKIE: "vodai_at" }));
vi.mock("@v1/(lib)/auth", () => ({ verifyBearer: mocks.verifyBearer }));
vi.mock("@v1/(schema)/ErrorResponseSchema", () => ({
  ErrResp: {
    parse: ({ code, message }: { code: number, message: string }) => [
      { code, status: code, message },
      { status: code },
    ],
  },
}));
vi.mock("../../(lib)/go-bridge", () => ({ goFetch: mocks.goFetch }));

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

describe("POST /export/[jobId]/cancel", () => {
  it("トークンなし → 401", async () => {
    const res = await POST(makeReq(null), makeParams());
    expect(res.status).toBe(401);
  });

  describe("認証済み", () => {
    beforeEach(() => {
      mocks.verifyBearer.mockResolvedValue({ user: { id: USER_ID } });
    });

    it("ジョブ不在 → 404", async () => {
      mocks.goFetch.mockResolvedValueOnce({ ok: false, status: 404 });
      const res = await POST(makeReq(), makeParams());
      expect(res.status).toBe(404);
    });

    it("Go backend エラー → 502", async () => {
      mocks.goFetch.mockResolvedValueOnce({ ok: false, status: 500 });
      const res = await POST(makeReq(), makeParams());
      expect(res.status).toBe(502);
    });

    it("キャンセル成功 → 200 + status", async () => {
      mocks.goFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ job: { id: JOB_ID, status: "cancel_requested" } }),
      });
      const res = await POST(makeReq(), makeParams());
      expect(res.status).toBe(200);
      const body = await res.json() as { job_id: string, status: string };
      expect(body.job_id).toBe(JOB_ID);
      expect(body.status).toBe("cancel_requested");
    });

    it("goFetch に正しいパスが渡される", async () => {
      mocks.goFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ job: { id: JOB_ID } }),
      });
      await POST(makeReq(), makeParams());
      expect(mocks.goFetch).toHaveBeenCalledWith(`/jobs/${JOB_ID}/cancel`, { method: "POST" });
    });
  });
});
