import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeParams, makeReq } from "@/__test-utils__/api-helpers";
import { POST } from "./route";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  appResponse: vi.fn((body: unknown, init?: { status?: number } | null) => {
    const status = init?.status ?? 200;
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
const MESSAGE_ID = "message-123";

afterEach(() => {
  vi.clearAllMocks();
});

describe("POST /chat/messages/[messageId]/feedback", () => {
  it("トークンなし → 401、goFetch は呼ばれない", async () => {
    const res = await POST(
      makeReq({ auth: null, body: { decision: "accept" } }),
      makeParams("messageId", MESSAGE_ID),
    );

    expect(res.status).toBe(401);
    expect(mocks.goFetch).not.toHaveBeenCalled();
  });

  describe("認証済み", () => {
    beforeEach(() => {
      mocks.verifyBearer.mockResolvedValue({ user: { id: USER_ID } });
    });

    it("decision 不正 → 400、goFetch は呼ばれない", async () => {
      const res = await POST(
        makeReq({ body: { decision: "maybe" } }),
        makeParams("messageId", MESSAGE_ID),
      );

      expect(res.status).toBe(400);
      expect(mocks.goFetch).not.toHaveBeenCalled();
    });

    it("Go backend へ snake_case body で委譲し、成功レスポンスを返す", async () => {
      mocks.goFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: () => Promise.resolve({
          decision: "accept",
          code_artifact_id: "artifact-123",
          updated_keys: ["subtitle.font_family"],
        }),
      });

      const res = await POST(
        makeReq({
          body: {
            decision: "accept",
            appliedPaths: ["src/App.tsx"],
            workspaceManifestKey: "artifacts/user-aaa/workspace.json",
          },
        }),
        makeParams("messageId", MESSAGE_ID),
      );

      expect(res.status).toBe(200);
      const body = await res.json() as {
        decision: string
        code_artifact_id?: string
        updated_keys: string[]
      };
      expect(body).toEqual({
        decision: "accept",
        code_artifact_id: "artifact-123",
        updated_keys: ["subtitle.font_family"],
      });
      expect(mocks.goFetch).toHaveBeenCalledWith(
        `/chat/messages/${encodeURIComponent(MESSAGE_ID)}/feedback`,
        {
          method: "POST",
          body: {
            user_id: USER_ID,
            decision: "accept",
            applied_paths: ["src/App.tsx"],
            workspace_manifest_key: "artifacts/user-aaa/workspace.json",
          },
          timeoutMs: 30_000,
        },
      );
    });

    it("Go backend の 404 を伝播する", async () => {
      mocks.goFetch.mockResolvedValueOnce({ ok: false, status: 404 });

      const res = await POST(
        makeReq({ body: { decision: "reject" } }),
        makeParams("messageId", MESSAGE_ID),
      );

      expect(res.status).toBe(404);
    });

    it("Go backend の !ok は 502 を返す", async () => {
      mocks.goFetch.mockResolvedValueOnce({ ok: false, status: 500 });

      const res = await POST(
        makeReq({ body: { decision: "reject" } }),
        makeParams("messageId", MESSAGE_ID),
      );

      expect(res.status).toBe(502);
    });
  });
});
