import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// ---------------------------------------------------------------------------
// Target (import after mocks)
// ---------------------------------------------------------------------------

import { POST } from "./route";

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  appResponse: vi.fn((body: unknown, init?: { status?: number } | null) => {
    const status = (init as { status?: number } | null)?.status ?? 200;
    return new Response(JSON.stringify(body), { status });
  }),
  getToken: vi.fn(),
  authenticateRequest: vi.fn(),
  isAllowedObjectKey: vi.fn(),
  getMinioSignedUrl: vi.fn(),
}));

vi.mock("@v1/(lib)/apiLogger", () => ({
  apiLogger: () => ({ AppResponse: mocks.appResponse }),
}));

vi.mock("@v1/(lib)/storage", () => ({
  getToken: mocks.getToken,
  authenticateRequest: mocks.authenticateRequest,
  isAllowedObjectKey: mocks.isAllowedObjectKey,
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

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const USER_ID = "770e8400-e29b-41d4-a716-446655440002";
const OBJECT_KEY = `raw/${USER_ID}/some-file.mp4`;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeReq(body?: unknown): NextRequest {
  return {
    headers: {
      get: (name: string) => {
        if (name.toLowerCase() === "x-request-id")
          return "test-req-id";
        return null;
      },
    },
    cookies: { get: () => undefined },
    json: body !== undefined
      ? () => Promise.resolve(body)
      : () => Promise.reject(new Error("no body")),
  } as unknown as NextRequest;
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

afterEach(() => {
  vi.clearAllMocks();
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("POST /storage/signed-url", () => {
  describe("認証エラー", () => {
    it("トークンなし → 401", async () => {
      mocks.getToken.mockReturnValue(null);
      const res = await POST(makeReq());
      expect(res.status).toBe(401);
    });

    it("authenticateRequest 失敗 → 401", async () => {
      mocks.getToken.mockReturnValue("some-token");
      mocks.authenticateRequest.mockRejectedValueOnce(new Error("Invalid"));
      const res = await POST(makeReq());
      expect(res.status).toBe(401);
    });
  });

  describe("入力検証エラー", () => {
    beforeEach(() => {
      mocks.getToken.mockReturnValue("valid-token");
      mocks.authenticateRequest.mockResolvedValue(USER_ID);
    });

    it("JSON パース失敗 → 400", async () => {
      const req = {
        headers: {
          get: (name: string) => {
            if (name.toLowerCase() === "x-request-id")
              return "test-req-id";
            return null;
          },
        },
        cookies: { get: () => undefined },
        json: () => Promise.reject(new Error("invalid json")),
      } as unknown as NextRequest;

      const res = await POST(req);
      expect(res.status).toBe(400);
    });

    it("object_key が欠落 → 400", async () => {
      const res = await POST(makeReq({ method: "GET" }));
      expect(res.status).toBe(400);
    });

    it("method が欠落 → 400", async () => {
      const res = await POST(makeReq({ object_key: OBJECT_KEY }));
      expect(res.status).toBe(400);
    });
  });

  describe("認可エラー", () => {
    beforeEach(() => {
      mocks.getToken.mockReturnValue("valid-token");
      mocks.authenticateRequest.mockResolvedValue(USER_ID);
    });

    it("isAllowedObjectKey が false → 400", async () => {
      mocks.isAllowedObjectKey.mockReturnValue(false);
      const res = await POST(makeReq({ object_key: OBJECT_KEY, method: "GET" }));
      expect(res.status).toBe(400);
    });
  });

  describe("署名URL生成エラー", () => {
    beforeEach(() => {
      mocks.getToken.mockReturnValue("valid-token");
      mocks.authenticateRequest.mockResolvedValue(USER_ID);
      mocks.isAllowedObjectKey.mockReturnValue(true);
    });

    it("getMinioSignedUrl が null → 500", async () => {
      mocks.getMinioSignedUrl.mockResolvedValueOnce(null);
      const res = await POST(makeReq({ object_key: OBJECT_KEY, method: "GET" }));
      expect(res.status).toBe(500);
    });
  });

  describe("正常系", () => {
    beforeEach(() => {
      mocks.getToken.mockReturnValue("valid-token");
      mocks.authenticateRequest.mockResolvedValue(USER_ID);
      mocks.isAllowedObjectKey.mockReturnValue(true);
    });

    it("署名URL を含む 200 レスポンスを返す", async () => {
      const signedUrl = "https://minio.example.com/signed-url";
      mocks.getMinioSignedUrl.mockResolvedValueOnce(signedUrl);

      const res = await POST(makeReq({ object_key: OBJECT_KEY, method: "GET" }));

      expect(res.status).toBe(200);
      const body = await res.json() as {
        object_key: string
        method: string
        expires_in: number
        url: string
      };
      expect(body.object_key).toBe(OBJECT_KEY);
      expect(body.method).toBe("GET");
      expect(body.expires_in).toBe(900);
      expect(body.url).toBe(signedUrl);
    });

    it("expires_in を指定した場合その値が使われる", async () => {
      const signedUrl = "https://minio.example.com/signed-url";
      mocks.getMinioSignedUrl.mockResolvedValueOnce(signedUrl);

      const res = await POST(makeReq({
        object_key: OBJECT_KEY,
        method: "PUT",
        expires_in: 300,
        content_type: "video/mp4",
      }));

      expect(res.status).toBe(200);
      const body = await res.json() as {
        object_key: string
        method: string
        expires_in: number
        url: string
      };
      expect(body.expires_in).toBe(300);
      expect(body.method).toBe("PUT");
    });
  });
});
