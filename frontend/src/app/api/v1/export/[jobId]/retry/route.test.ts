import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeParams, makeReq } from "@/__test-utils__/api-helpers";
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
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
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
vi.mock("@v1/(lib)/go-bridge", () => ({ goFetch: mocks.goFetch }));

const USER_ID = "user-aaa";
const JOB_ID = "550e8400-e29b-41d4-a716-446655440000";

afterEach(() => {
  vi.clearAllMocks();
});

describe("POST /export/[jobId]/retry", () => {
  it("トークンなし → 401", async () => {
    const res = await POST(makeReq({ auth: null }), makeParams("jobId", JOB_ID));
    expect(res.status).toBe(401);
  });

  describe("認証済み", () => {
    beforeEach(() => {
      mocks.verifyBearer.mockResolvedValue({ user: { id: USER_ID } });
    });

    it("ジョブ不在 → 404", async () => {
      mocks.goFetch.mockResolvedValueOnce({ ok: false, status: 404 });
      const res = await POST(makeReq(), makeParams("jobId", JOB_ID));
      expect(res.status).toBe(404);
    });

    it("Go backend エラー → 502", async () => {
      mocks.goFetch.mockResolvedValueOnce({ ok: false, status: 500 });
      const res = await POST(makeReq(), makeParams("jobId", JOB_ID));
      expect(res.status).toBe(502);
    });

    it("業務エラー (400) → error_code を素通しして 400", async () => {
      mocks.goFetch.mockResolvedValueOnce({
        ok: false,
        status: 400,
        json: () => Promise.resolve({
          error: "retry limit exceeded",
          error_code: "ERR_JOB_RETRY_LIMIT_EXCEEDED",
        }),
      });
      const res = await POST(makeReq(), makeParams("jobId", JOB_ID));
      expect(res.status).toBe(400);
      const body = await res.json() as { code: number, message: string, error_code?: string };
      expect(body.error_code).toBe("ERR_JOB_RETRY_LIMIT_EXCEEDED");
      expect(body.message).toBe("retry limit exceeded");
    });

    it("リトライ成功 → 200 + status=queued", async () => {
      mocks.goFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ job: { id: JOB_ID, status: "queued" } }),
      });
      const res = await POST(makeReq(), makeParams("jobId", JOB_ID));
      expect(res.status).toBe(200);
      const body = await res.json() as { job_id: string, status: string };
      expect(body.job_id).toBe(JOB_ID);
      expect(body.status).toBe("queued");
    });

    it("goFetch に正しいパスが渡される", async () => {
      mocks.goFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ job: { id: JOB_ID } }),
      });
      await POST(makeReq(), makeParams("jobId", JOB_ID));
      expect(mocks.goFetch).toHaveBeenCalledWith(
        `/jobs/${JOB_ID}/retry`,
        { method: "POST", userId: USER_ID },
      );
    });
  });
});
